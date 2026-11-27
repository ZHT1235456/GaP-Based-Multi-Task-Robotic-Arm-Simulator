import workflow from './workflow.json' with { type: 'json' }
import foldWorkflow from './folding-workflow.json' with { type: 'json' }
import { Garment } from './garment.js'
import { DEFAULT_GARMENT, garmentSpec } from './garment-patterns.js'
import { FOLD_HOME, FOLD_NODES, foldSkills } from './folding.js'
import { ConveyorLine, LINE_NODES, conveyorGraph, lineSkills } from './conveyor.js'
import { acceptsPort, planarPose, resolveBindings, toSe3 } from './graph.js'
import { buildArtifact, extraNodes } from '../generation/design.js'
import { draftForGoal } from '../generation/sorting-ops.js'
import { COLORS, binFor, classOf, standardGoal } from './catalog.js'
import { compileScript, scriptPath } from '../generation/python.js'
import {
  HOME, OPEN, TYPES, GRIP_LIMITS, angleDifference, clearance, destination, fitsBin, gripFeedback,
  isReachable, makeLayout, measure,
} from './workcell.js'

export const NODES = {
  observe: { title: '识别工件', info: '读取工件类别与初始位姿', icon: 'scan' },
  plan: { title: '规划接近', info: '检查可达性并对准抓取点', icon: 'route' },
  grasp: { title: '夹持检测', info: '闭合夹爪并测量对位误差', icon: 'grip' },
  transfer: { title: '分类放置', info: '抬升工件并送入指定料盒', icon: 'box' },
  verify: { title: '复核入盒', info: '核对类别、边界与占位', icon: 'checkBox' },
  recover: { title: '重新定位', info: '抬起夹爪，近距测量后重试', icon: 'retry' },
}
export const MODES = { feedback: '反馈恢复', baseline: '单次抓取' }
const transitGap = 0.11
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))

// Each adapter prepares a skill's motion, then reports a measured exit to the graph.
const skills = {
  'workcell.observe'(s, {rules,priority:first}={}) {
    const sorted={}
    for(const p of s.parts.filter(p=>p.sorted)) {
      const k=classOf(p,s.goal)
      sorted[k]=(sorted[k]??0)+1
    }
    const pending=s.parts.filter(p=>!p.sorted && (!rules || rules.some(r=>r.kind===classOf(p,s.goal) && (sorted[r.kind]??0)<r.count)))
    pending.sort((a,b)=>Number(classOf(b,s.goal)===first)-Number(classOf(a,s.goal)===first) || s.distanceTo(a)-s.distanceTo(b))
    s.target = pending[0] ?? null
    s.attempts = 0
    if (!s.target) {
      s.move(HOME)
      return () => ({outcome:'clear',target_pose:toSe3(HOME),part_kind:'none',part_color:'none'})
    }
    const pose = measure(s.target, false, s.sensor)
    s.note('observe', '识别到 ' + s.targetLabel)
    s.wait(0.43)
    return () => ({outcome:'found',target_pose:toSe3(pose),part_kind:s.target.type,part_color:s.target.color})
  },
  'workcell.approach'(s, {target_pose}) {
    const pose=planarPose(target_pose)
    const approach = { ...pose, y: clearance, gap: OPEN }
    if (![approach, pose].every(isReachable)) {
      s.problem = '目标位姿超出机械臂可达范围'
      return () => ({outcome:'unreachable'})
    }
    s.move({ y: Math.max(s.tool.y, clearance), gap: OPEN })
    s.move(approach)
    s.move(pose)
    return () => ({outcome:'aligned'})
  },
  'workcell.grip'(s) {
    s.move({ gap: TYPES[s.target.type].depth }, 0.36)
    return () => {
      const { ok, angle, offset, height } = gripFeedback(s.target, s.tool)
      const checks = [
        {label:'平面偏差',value:offset*1000,max:GRIP_LIMITS.offset*1000,unit:'mm'},
        {label:'高度偏差',value:height*1000,max:GRIP_LIMITS.height*1000,unit:'mm'},
      ]
      if (TYPES[s.target.type].directional) checks.push({label:'抓向偏角',value:angle*180/Math.PI,max:GRIP_LIMITS.angle*180/Math.PI,unit:'°'})
      const t = s.tool, part = s.target
      const dx = part.x - t.x, dz = part.z - t.z
      const grip_offset = toSe3({
        x: dx * Math.cos(t.yaw) - dz * Math.sin(t.yaw),
        z: dx * Math.sin(t.yaw) + dz * Math.cos(t.yaw),
        y: part.y - t.y, yaw: part.yaw - t.yaw,
      })
      if (!ok) {
        s.problem = s.target.id + ' 抓取偏差 ' + (offset * 1000).toFixed(1) + ' mm / '
          + (angle * 180 / Math.PI).toFixed(1) + '°'
        s.note('grasp', s.problem, 'warning')
        return {outcome:'missed',grip_offset,checks}
      }
      if(s.line) s.target.lineState='held'
      return {outcome:'held',grip_offset,checks}
    }
  },
  'workcell.place'(s, {grip_offset,bin_id=binFor(s.target,s.goal)}) {
    const to = destination(s.target, s.parts,bin_id)
    const travel = { ...to, y: clearance, yaw: 0 }
    if (![travel, to].every(isReachable)) throw Error('料位超出可达范围')
    s.attachment = planarPose(grip_offset)
    s.move({ y: clearance },undefined,undefined,s.line?()=>{s.target.lineState='carried'}:undefined)
    s.move(travel)
    s.move(to)
    s.move({ gap: OPEN }, 0.32)
    return () => {
      s.attachment = null
      s.target.placedBin=bin_id
      if(s.line) s.target.lineState='placed'
      return {outcome:'released'}
    }
  },
  'workcell.verify'(s) {
    s.move({ y: clearance })
    return () => {
      const expected=binFor(s.target,s.goal)
      if (!fitsBin(s.target, s.parts,expected)) {
        s.problem = s.target.id + ' 目标为 '+expected+' 盒，实际放入 '+s.target.placedBin+' 盒，未通过边界或占位检查'
        return {outcome:'outside'}
      }
      s.target.sorted = true
      s.note('verify', s.target.id + ' 已通过 ' + expected + ' 盒复核', 'success')
      return {outcome:'inside'}
    }
  },
  'workcell.relocalize'(s) {
    if (s.attempts >= 2) {
      s.problem = s.target.id + ' 已达到两次重试上限'
      return () => ({outcome:'exhausted',target_pose:toSe3(s.tool)})
    }
    if(s.trace.at(-1)?.exit==='refine') s.proactiveScans++
    else {s.retries++;s.attempts++}
    s.move({ gap: OPEN }, 0.23)
    s.move({ y: transitGap })
    s.wait(0.46)
    return () => {
      const pose = measure(s.target, true)
      s.note('recover', s.target.id + ' 已完成近距测量，重新规划抓向')
      s.problem = ''
      return {outcome:'localized',target_pose:toSe3(pose)}
    }
  },
}

export function policyFor(mode, task = 'sorting', lineOptions={}) {
  if (!(mode in MODES)) throw Error('未知策略')
  if (!['sorting','folding','conveyor'].includes(task)) throw Error('未知任务')
  const graph = structuredClone(task === 'folding' ? foldWorkflow : workflow)
  if (task === 'folding') {
    const kind=lineOptions.garmentKind ?? DEFAULT_GARMENT
    const spec=garmentSpec(kind)
    graph.meta={...graph.meta,name:kind===DEFAULT_GARMENT?graph.meta.name:'fold_'+kind,
      garment_kind:kind,garment_name:spec.name,fold_steps:spec.folds.map(f=>f.id)}
  }
  if (mode === 'baseline') {
    graph.conditional_edges.grasp.mapping.missed = 'abort'
    delete graph.nodes.recover
    delete graph.conditional_edges.recover
    delete graph.subgraphs.remeasure
  }
  return task==='conveyor'?conveyorGraph(graph,undefined,lineOptions):graph
}

export class Simulation {
  constructor(seed, mode = 'feedback', task = 'sorting', authored = null, sensor = null, lineOptions = {}) {
    this.seed = seed
    this.sensor = sensor
    this.mode = mode
    this.task = task
    if (mode==='generated' && (!authored || task!==(authored.station??'sorting'))) throw Error('请加载与当前工位匹配的分拣图')
    this.authored = mode==='generated' ? authored : null
    this.program=this.authored
    if(!this.program && task!=='folding' && ['color','shape'].includes(lineOptions.sortBy)) {
      if(!Object.hasOwn(MODES,mode)) throw Error('未知策略')
      const goal=standardGoal(lineOptions.sortBy)
      this.program=buildArtifact(draftForGoal(goal,mode==='feedback'),'六类工件分拣',task,lineOptions)
    }
    this.goal=this.program?.goal??standardGoal()
    this.sortBy=this.goal.sortBy??'classic'
    this.graph = this.program?.graph ?? policyFor(mode,task,lineOptions)
    this.nodes = task==='folding'?FOLD_NODES:{...NODES,...(this.program?extraNodes:{}),...(task==='conveyor'?LINE_NODES:{})}
    this.scriptCalls={}
    if (this.program) for(const [role,path] of Object.entries(scriptPath)) {
      if(this.graph.nodes[role]) this.scriptCalls[path]=compileScript(role,this.program.scripts[path])
    }
    this.skills = task === 'folding' ? foldSkills : task==='conveyor'?{...skills,...lineSkills}:skills
    this.line=task==='conveyor'?new ConveyorLine(seed,this.goal,{...this.authored?.lineOptions,...lineOptions}):null
    if(this.line && this.authored) this.graph={...this.graph,meta:{...this.graph.meta,line_settings:this.line.settings}}
    this.parts = this.line?.parts ?? (task === 'sorting' ? makeLayout(seed,this.sortBy) : [])
    this.fabric = task === 'folding' ? new Garment(seed,this.graph.meta.garment_kind) : null
    this.verifiedFolds = 0
    // Keep the T-shirt's recorded start pose. Park beside the mat for the new patterns.
    this.home = this.fabric && this.fabric.kind!==DEFAULT_GARMENT ? FOLD_HOME : HOME
    this.tool = { ...this.home }
    this.status = 'ready'
    this.node = null
    this.elapsed = 0
    this.retries = 0
    this.proactiveScans = 0
    this.events = []
    this.trace = []
    this.traceOffset=0
    this.eventOffset=0
    this.ports = {}
    this.currentInputs = {}
    this.queue = []
    this.target = null
    this.attachment = null
    this.problem = ''
  }

  get total() { return this.fabric ? this.fabric.folds.length : this.goal.rules.reduce((n,r)=>n+r.count,0) }
  get count() { return this.fabric ? this.verifiedFolds : this.parts.filter(p => p.sorted).length }
  get targetLabel() {
    if (!this.target) return ''
    return this.fabric ? this.target.title : this.target.id+' · '+(this.goal.sortBy?COLORS[this.target.color].name:'')+TYPES[this.target.type].name
  }
  get active() { return this.status === 'running' || this.status === 'paused' }
  distanceTo(p) { return Math.hypot(p.x - this.tool.x, p.z - this.tool.z) }
  note(node, message, level = 'info') { this.events.push({ time: this.elapsed, node, message, level }) }

  trimContinuousHistory() {
    if(this.trace.length>320) this.traceOffset+=this.trace.splice(0,this.trace.length-240).length
    if(this.events.length>480) this.eventOffset+=this.events.splice(0,this.events.length-360).length
  }

  start() {
    if (this.status !== 'ready') return
    this.status = 'running'
    const entry = this.graph.edges.find(([from]) => from === 'START')[1]
    this.trace.push({time:0,from:'START',exit:'',to:entry,inputs:{},outputs:{},checks:[],target:''})
    this.enter(entry)
  }
  pause() { if (this.status === 'running') this.status = 'paused' }
  resume() { if (this.status === 'paused') this.status = 'running' }
  step() {
    if (this.status === 'ready') this.start()
    else if (this.status === 'paused') this.resume()
    else return
    const before=this.trace.length
    while (this.status==='running' && this.trace.length===before) {
      const motion=this.queue[0]
      this.tick(motion.duration-motion.time)
    }
    this.pause()
  }
  stop() {
    if (!this.active) return
    this.status = 'stopped'
    this.note(this.node, '试验已手动停止')
  }

  move(patch, duration, follow, onComplete) {
    const from = this.queue.at(-1)?.to ?? this.tool
    const to = { ...from, ...patch }
    to.yaw = from.yaw + angleDifference(to.yaw, from.yaw)
    const distance = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z)
    const seconds = duration ?? Math.max(0.18, distance / 0.44, Math.abs(to.yaw - from.yaw) / 2.8)
    this.queue.push({ from: { ...from }, to, duration: seconds, time: 0, follow, onComplete })
  }
  wait(seconds) { this.move({}, seconds) }

  enter(id) {
    this.node = id
    this.currentInputs = {}
    const node = this.graph.nodes[id]
    if (node.type === 'end') {
      this.status = node.status === 'success' ? 'done' : 'failed'
      const success = this.fabric ? this.fabric.spec.name+'的 '+this.count+' 折均已通过复核' : '任务要求的工件均已通过入盒复核'
      this.note(id, this.status === 'done' ? success : this.problem || '策略已终止',
        this.status === 'done' ? 'success' : 'warning')
      return
    }
    const definition = this.graph.subgraphs[node.ref]
    const entry = definition.edges.find(([from]) => from === 'START')[1]
    const call = definition.nodes[entry]
    this.note(id, this.nodes[id].title + (this.target && id !== 'observe' ? ' · ' + this.targetLabel : ''))
    try {
      const values={}
      for (const [name,type] of Object.entries(definition.inputs ?? {})) {
        if (!Object.hasOwn(this.ports,name)) throw Error('尚未收到输入 '+name)
        if (!acceptsPort(type,this.ports[name].value)) throw Error('输入 '+name+' 不符合 '+type)
        this.currentInputs[name]=this.ports[name]
        values[name]=this.ports[name].value
      }
      const args=resolveBindings(call.inputs,{in:values})
      this.finishSkill=call.type==='script' ? ()=>this.scriptCalls[call.script](args) : this.skills[call.tool](this,args)
    } catch (error) {
      this.queue = []
      this.problem = error.message
      this.finishSkill = () => ({ outcome: definition.on_error })
    }
    if (!this.queue.length) this.wait(0.02)
  }

  finishNode() {
    const from=this.node, definition=this.graph.subgraphs[this.graph.nodes[from].ref]
    const entry=definition.edges.find(([source])=>source==='START')[1]
    const mapping=this.graph.conditional_edges[from].mapping
    let exit, outputs={}, checks=[]
    try {
      const result=this.finishSkill()
      exit=result[definition.exit.router_field]
      if (!Object.hasOwn(mapping,exit)) throw Error('策略图缺少出口 '+exit)
      checks=result.checks ?? []
      if (exit!==definition.on_error) outputs=resolveBindings(definition.outputs,{[entry]:result})
    } catch (error) {
      this.problem=error.message
      exit=definition.on_error
    }
    for (const [name,value] of Object.entries(outputs)) this.ports[name]={source:from,value}
    const to=mapping[exit]
    this.trace.push({time:this.elapsed,from,exit,to,inputs:this.currentInputs,outputs,checks,
      target:this.targetLabel, kind:this.target?.type, ...(this.goal.sortBy?{color:this.target?.color}:{}), detail:this.problem})
    this.enter(to)
  }

  tick(seconds) {
    if (this.status !== 'running') return
    while (seconds > 1e-8 && this.status === 'running') {
      const motion = this.queue[0]
      const dt = Math.min(seconds, motion.duration - motion.time)
      this.line?.advance(dt)
      motion.time += dt
      this.elapsed += dt
      seconds -= dt
      const p = clamp(motion.time / motion.duration, 0, 1)
      const ease = p * p * (3 - 2 * p)
      for (const key of Object.keys(this.tool)) {
        this.tool[key] = motion.from[key] + (motion.to[key] - motion.from[key]) * ease
      }
      motion.follow?.(ease)
      if (this.attachment) {
        const t = this.tool, a = this.attachment, c = Math.cos(t.yaw), s = Math.sin(t.yaw)
        Object.assign(this.target, {
          x: t.x + a.x * c + a.z * s, z: t.z - a.x * s + a.z * c,
          y: t.y + a.y, yaw: t.yaw + a.yaw,
        })
      }
      if (motion.time < motion.duration - 1e-8) continue
      motion.onComplete?.()
      this.queue.shift()
      if (this.queue.length) continue
      this.finishNode()
    }
  }
}
