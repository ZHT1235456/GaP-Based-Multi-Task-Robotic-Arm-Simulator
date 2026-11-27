import { HOME, OPEN, isReachable } from './workcell.js'
import { planarPose, toSe3 } from './graph.js'
import { PINCH_TOLERANCE, FOLD_TOLERANCE, LAYER_TOLERANCE } from './garment.js'

export const FOLD_HOME={...HOME,x:-.30,z:-.24}

export const FOLD_NODES = {
  observe:{title:'定位衣片',info:'定位当前折的抓取点和折线',icon:'scan'},
  plan:{title:'接近布边',info:'从上方接近所选布边关键点',icon:'route'},
  grasp:{title:'捏取布边',info:'测量夹爪与布边的对位偏差',icon:'grip'},
  transfer:{title:'翻折铺放',info:'沿折线抬起衣片，翻转后松爪',icon:'fold'},
  verify:{title:'复核折形',info:'测量落台后的轮廓、边缘与层高',icon:'checkBox'},
  recover:{title:'复测布边',info:'张开夹爪，近距重测抓取点',icon:'retry'},
}
const openPinch = .050
const mm = meters => (meters*1000).toFixed(1)+' mm'

export const foldSkills = {
  'fabric.locate_edge'(s) {
    s.target=s.fabric.folds[s.count] ?? null
    s.attempts=0
    if (!s.target) {
      s.move(s.home)
      return ()=>({outcome:'clear',target_pose:toSe3(s.home)})
    }
    const pose=s.fabric.observe(s.target,false)
    s.note('observe','第 '+(s.count+1)+' 折 · '+s.target.title)
    s.wait(.45)
    return ()=>({outcome:'found',target_pose:toSe3(pose)})
  },
  'fabric.approach_edge'(s,{target_pose}) {
    const pose=planarPose(target_pose)
    const high={...pose,y:.15,gap:openPinch}
    if (![high,pose].every(isReachable)) {
      s.problem='布边的抓取点超出可达范围'
      return ()=>({outcome:'unreachable'})
    }
    s.move({y:Math.max(s.tool.y,.15),gap:openPinch})
    s.move(high)
    s.move(pose)
    return ()=>({outcome:'aligned'})
  },
  'fabric.pinch_edge'(s) {
    s.move({gap:.005},.35)
    return () => {
      const edge=s.fabric.pickup(s.target)
      const dx=s.tool.x-edge.x, dz=s.tool.z-edge.z
      const grip_offset={x:dx,y:s.tool.y-edge.y,z:dz}
      const distance=Math.hypot(dx,dz,grip_offset.y)
      const tolerance=s.fabric.spec.pinchTolerance??PINCH_TOLERANCE
      const checks=[{label:'布边偏差',value:distance*1000,max:tolerance*1000,unit:'mm'}]
      if (distance>tolerance) {
        s.problem=s.target.title+'布边偏差 '+mm(distance)+'，超出 '+mm(tolerance)+' 捏取容差'
        s.note('grasp',s.problem,'warning')
        return {outcome:'missed',grip_offset,checks}
      }
      return {outcome:'held',grip_offset,checks}
    }
  },
  'fabric.turn_and_release'(s,{grip_offset}) {
    const {x:dx,z:dz,y:dy}=grip_offset, cloth=s.fabric
    s.pinch={dx,dz}
    const du=(dx*Math.cos(cloth.yaw)-dz*Math.sin(cloth.yaw))/cloth.scale
    const dv=(dx*Math.sin(cloth.yaw)+dz*Math.cos(cloth.yaw))/cloth.scale
    // Stiffer fabric transmits less lateral draw-in from an offset pinch.
    const drawIn=.32*Math.min(1,cloth.material.flex)
    cloth.begin(s.count,drawIn*(s.target.axis==='u'?du:dv))
    const path=t=>{
      const p=cloth.pickup(s.target,t)
      return {...p,x:p.x+dx,y:p.y+dy,z:p.z+dz}
    }
    if (![0,.25,.5,.75,1].every(t=>isReachable(path(t)))) {
      cloth.active=null
      throw Error('翻折轨迹超出可达范围')
    }
    s.move(path(1),2.25,t=>{
      cloth.progress=t
      Object.assign(s.tool,path(t))
    })
    s.move({gap:openPinch},.42,t=>{cloth.settled=t})
    return () => {
      cloth.release()
      s.pinch=null
      return {outcome:'released'}
    }
  },
  'fabric.measure_fold'(s) {
    s.move({y:.14,gap:OPEN})
    return () => {
      const result=s.fabric.verify(s.count)
      const checks=[
        {label:'平面对位误差',value:result.error*1000,max:FOLD_TOLERANCE*1000,unit:'mm'},
        {label:'越过折线',value:result.overhang*1000,max:FOLD_TOLERANCE*1000,unit:'mm'},
        {label:'层高',value:result.highest*1000,max:LAYER_TOLERANCE*1000,unit:'mm'},
      ]
      const detail='最大平面对位误差 '+mm(result.error)+'，越过折线 '+mm(result.overhang)+'，层高 '+mm(result.highest)
      if (!result.ok) {
        s.problem=s.target.title+'未通过复核 · '+detail
        return {outcome:'misaligned',checks}
      }
      s.verifiedFolds++
      s.note('verify',s.target.title+'通过 · '+detail,'success')
      return {outcome:'matched',checks}
    }
  },
  'fabric.refine_keypoint'(s) {
    if (s.attempts>=2) {
      s.problem=s.target.title+'已达到两次重试上限'
      return ()=>({outcome:'exhausted',target_pose:toSe3(s.tool)})
    }
    s.retries++
    s.attempts++
    s.move({gap:openPinch},.22)
    s.move({y:.085})
    s.wait(.40)
    return () => {
      const pose=s.fabric.observe(s.target,true)
      s.problem=''
      s.note('recover',s.target.title+'已按 2 mm 网格重新测量布边')
      return {outcome:'localized',target_pose:toSe3(pose)}
    }
  },
}
