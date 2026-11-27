import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { BASE, BENCH, BIN, BINS, TYPES } from '../policy/workcell.js'
import { COLORS, outlineOf } from '../policy/catalog.js'
import { makeArm, makeBench, makeConveyor, paintPart, partMesh } from './geometry.js'
import { BELT, FEED_RACK, stagedParts } from '../policy/conveyor.js'
import { drawGarmentPlan, makeGarmentStation } from './garment.js'

function ground(scene) {
  const floor = new T.Mesh(new T.PlaneGeometry(20, 20), new T.MeshStandardMaterial({
    color: '#dce5ea', roughness: 1, metalness: 0,
  }))
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -0.223
  floor.receiveShadow = true
  scene.add(floor)
  const grid = new T.GridHelper(12, 120, '#8299a4', '#93a8b1')
  grid.position.y = floor.position.y + 0.0006
  grid.material.transparent = true
  grid.material.opacity = 0.21
  scene.add(grid)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')
  const gradient = ctx.createRadialGradient(64,64,8,64,64,62)
  gradient.addColorStop(0,'rgba(37,55,65,0.42)')
  gradient.addColorStop(.58,'rgba(37,55,65,0.22)')
  gradient.addColorStop(1,'rgba(37,55,65,0)')
  ctx.fillStyle = gradient
  ctx.fillRect(0,0,128,128)
  const shade = new T.Mesh(new T.PlaneGeometry(BENCH.width*1.38,BENCH.depth*1.4), new T.MeshBasicMaterial({
    map: new T.CanvasTexture(canvas), transparent: true, depthWrite: false,
  }))
  shade.rotation.x = -Math.PI/2
  shade.position.set(.03, floor.position.y+.001, .015)
  scene.add(shade)
}

function webglView(host, canvas, renderer) {
  const scene = new T.Scene()
  scene.background = new T.Color('#e2e9ed')
  scene.fog = new T.FogExp2('#e2e9ed', 0.105)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.94
  const generator = new T.PMREMGenerator(renderer)
  const environment = new RoomEnvironment()
  const environmentMap = generator.fromScene(environment,0.04)
  scene.environment = environmentMap.texture
  scene.environmentIntensity = 0.60
  environment.dispose()
  generator.dispose()
  const sky=new T.HemisphereLight('#ffffff','#a7b6be',1.15)
  scene.add(sky)
  const light = new T.DirectionalLight('#fff6e4',2.32)
  light.position.set(-1.6,3.4,1.5)
  light.castShadow = true
  light.shadow.mapSize.set(2048,2048)
  Object.assign(light.shadow.camera,{ near: .05, far: 7, left: -1.55, right: 1.55, top: 1.45, bottom: -1.45 })
  light.shadow.normalBias = 0.0012
  light.shadow.bias = -0.00018
  scene.add(light)
  ground(scene)
  const sortingFixtures=makeBench(scene)
  const showConveyor=makeConveyor(scene)
  const showGarment=makeGarmentStation(scene)
  const poseArm = makeArm(scene)
  const objects = new Map()
  const ring = new T.Mesh(new T.RingGeometry(.054,.057,48).rotateX(-Math.PI/2),
    new T.MeshBasicMaterial({color:'#247e88',transparent:true,opacity:.8,depthWrite:false}))
  scene.add(ring)
  const camera = new T.OrthographicCamera(-1,1,1,-1,.01,30)
  const controls = new OrbitControls(camera,canvas)
  controls.enableDamping = true
  controls.dampingFactor = 0.13
  controls.enablePan = false
  controls.minPolarAngle = 0.001
  controls.maxPolarAngle = Math.PI * 0.477
  controls.minZoom = 0.68
  controls.maxZoom = 2.8
  let dirty = true, view = 'iso', task = '', frameWidth = 1.9, frameHeight = 1.3, previousGoal
  controls.addEventListener('change', () => { dirty = true })
  canvas.addEventListener('pointermove', e => { if (e.buttons === 1) view = 'free' })

  function setView(kind) {
    // Flush any remaining orbit damping before applying a preset.
    controls.enableDamping = false
    controls.update()
    const top = kind === 'top'
    if (kind==='cloth' || (top && task==='folding')) {
      controls.target.set(.117,top ? 0 : .065,.007)
      const direction=top ? new T.Vector3(0,2.7,.0028) : new T.Vector3(.44,1.60,1.43)
      camera.position.copy(controls.target).add(direction)
      camera.zoom=1
      frameWidth=.88
      frameHeight=top ? .72 : .62
      fit()
      controls.update()
      controls.enableDamping=true
      dirty=true
      view=kind
      return
    }
    controls.target.set(0,0,0)
    camera.position.set(...(top ? [0,2.7,.0028] : [.68,1.83,2.57]))
    camera.zoom = 1
    controls.update()
    camera.updateMatrixWorld()
    // Fit the fixture and the raised elbow in camera space, including portrait windows.
    const points = []
    for (const x of [-BENCH.width/2,BENCH.width/2]) for (const z of [-BENCH.depth/2,BENCH.depth/2]) {
      points.push(new T.Vector3(x,0,z), new T.Vector3(x,-.224,z))
    }
    for (const x of [-.56,-.10]) for (const z of [-.40,-.08]) points.push(new T.Vector3(x,.90,z))
    const bounds = new T.Box3().setFromPoints(points.map(p => p.applyMatrix4(camera.matrixWorldInverse)))
    const center = bounds.getCenter(new T.Vector3())
    const offset = new T.Vector3(center.x,center.y,0).applyQuaternion(camera.quaternion)
    controls.target.add(offset)
    camera.position.add(offset)
    frameWidth = (bounds.max.x-bounds.min.x) * 1.045
    frameHeight = (bounds.max.y-bounds.min.y) * 1.06
    fit()
    controls.update()
    controls.enableDamping = true
    dirty = true
    view = kind
  }

  function fit() {
    const w = host.clientWidth, h = host.clientHeight
    if (!w || !h) return
    renderer.setSize(w,h,false)
    const aspect = w/h
    const height = Math.max(frameHeight,frameWidth/aspect)
    Object.assign(camera,{left:-height*aspect/2,right:height*aspect/2,top:height/2,bottom:-height/2})
    camera.updateProjectionMatrix()
    dirty = true
  }
  const observer = new ResizeObserver(fit)
  observer.observe(host)
  setView('iso')
  fit()
  return {
    is3D: true,
    get view() { return view },
    setView,
    zoom(factor) {
      camera.zoom = T.MathUtils.clamp(camera.zoom * factor, controls.minZoom, controls.maxZoom)
      camera.updateProjectionMatrix()
      dirty = true
    },
    draw(sim, changed) {
      if (task!==sim.task) {
        task=sim.task
        light.position.set(...(sim.fabric ? [2.2,1.55,-1.35] : [-1.6,3.4,1.5]))
        light.shadow.intensity=sim.fabric ? .80 : 1
        light.shadow.normalBias=sim.fabric ? .00055 : .0012
        sky.intensity=sim.fabric ? .66 : 1.15
        scene.environmentIntensity=sim.fabric ? .32 : .60
        setView(sim.fabric ? 'cloth' : 'iso')
      }
      controls.update()
      if (!changed && !dirty) return
      poseArm(sim.tool)
      sortingFixtures.visible=!sim.fabric
      if(previousGoal!==sim.goal) {
        sortingFixtures.userData.setGoal(sim.goal)
        previousGoal=sim.goal
      }
      showGarment(sim)
      showConveyor(sim)
      const staged=stagedParts(sim)
      for(const mesh of objects.values()) mesh.visible=false
      for (const part of sim.parts) {
        if(part.lineState==='waiting'&&!staged.has(part.id)||part.lineState==='rejected') continue
        if (!objects.has(part.id)) {
          const mesh = partMesh(part.type)
          objects.set(part.id,mesh)
          sortingFixtures.add(mesh)
        }
        const mesh = objects.get(part.id)
        const pose=staged.get(part.id)??part
        if(mesh.userData.color!==part.color) {
          paintPart(mesh,part.color)
          mesh.userData.color=part.color
        }
        mesh.visible=true
        mesh.position.set(pose.x,pose.y,pose.z)
        mesh.rotation.y = pose.yaw
      }
      ring.visible = !sim.fabric && Boolean(sim.active && sim.target && !sim.attachment && !sim.target.sorted)
      if (ring.visible) ring.position.set(sim.target.x,sim.target.y-TYPES[sim.target.type].height/2+.0011,sim.target.z)
      renderer.render(scene,camera)
      dirty = false
    },
  }
}

// Keep the same executor and measured outcomes available on systems without WebGL 2.
function planView(host) {
  const canvas = document.createElement('canvas')
  canvas.setAttribute('aria-label','机械臂工位二维俯视图')
  host.prepend(canvas)
  const ctx = canvas.getContext('2d')
  let scale = 1, dirty = true
  new ResizeObserver(() => { dirty = true }).observe(host)
  return {
    is3D: false, view: 'top', setView() { scale = 1; dirty = true },
    zoom(f) { scale = Math.min(1.6,Math.max(.75,scale*f)); dirty = true },
    draw(sim, changed) {
      if (!changed && !dirty) return
      const w=host.clientWidth, h=host.clientHeight
      if (!w || !h) return
      const dpr = Math.min(window.devicePixelRatio,2)
      canvas.width = Math.round(w*dpr)
      canvas.height = Math.round(h*dpr)
      ctx.setTransform(dpr,0,0,dpr,0,0)
      ctx.fillStyle='#e2eaed'
      ctx.fillRect(0,0,w,h)
      ctx.translate(w/2,h/2)
      const px = (sim.fabric?Math.min(w/.96,h/.82):Math.min(w/(BENCH.width+.09),h/(BENCH.depth+.10)))*scale
      ctx.scale(px,px)
      if (sim.fabric) ctx.translate(-.12,0)
      ctx.fillStyle='#b2c0c7'
      ctx.fillRect(-BENCH.width/2,-BENCH.depth/2,BENCH.width,BENCH.depth)
      const staged=stagedParts(sim)
      if (sim.fabric) drawGarmentPlan(ctx,sim)
      if(sim.line) {
        const {start,end,z,width,sensor}=BELT
        const top=z-width/2,span=end-start
        ctx.fillStyle='#788c96';ctx.fillRect(start-.015,top-.011,span+.03,width+.022)
        ctx.fillStyle='#30484e';ctx.fillRect(start,top,span,width)
        ctx.fillStyle='#506970'
        const spacing=span/12
        for(let i=0;i<12;i++) ctx.fillRect(start+i*spacing+sim.line.travel%spacing,top+.003,.003,width-.006)
        ctx.fillStyle=sim.line.atSensor||sim.line.held?'#efa655':'#66cfc5'
        ctx.fillRect(sensor-.0015,top-.015,.003,width+.03)
        for(const side of [-1,1]) ctx.fillRect(sensor-.016,z+side*(width/2+.008)-.012,.032,.024)
        if(sim.goal.sortBy) {
          const {x,z:rz,capacity,spacing}=FEED_RACK
          ctx.fillStyle='#6f8790'
          ctx.fillRect(x-capacity*spacing/2,rz-.070,capacity*spacing,.14)
        }
      }
      for (const [id,bin] of Object.entries(sim.fabric ? {} : BINS)) {
        if(!sim.goal.sortBy&&!['A','B'].includes(id)) continue
        const rules=sim.goal.rules.filter(r=>r.bin===id)
        ctx.fillStyle=sim.sortBy==='color'&&rules.length===1?COLORS[rules[0].kind].hex:'#8aa3aa'
        ctx.fillRect(bin.x-BIN.width/2,bin.z-BIN.depth/2,BIN.width,BIN.depth)
        ctx.fillStyle='#f4f6ef9e'
        ctx.fillRect(bin.x-BIN.width/2+.01,bin.z-BIN.depth/2+.01,BIN.width-.02,BIN.depth-.02)
        ctx.fillStyle='#25454e'
        ctx.fillRect(bin.x-.143,bin.z+.081,.066,.044)
        ctx.fillStyle='#fff'
        ctx.font='bold .037px sans-serif'
        ctx.fillText(id,bin.x-.127,bin.z+.117)
      }
      for (const p of sim.parts) {
        if(p.lineState==='waiting'&&!staged.has(p.id)||p.lineState==='rejected') continue
        const pose=staged.get(p.id)??p,{outer,holes}=outlineOf(p.type)
        ctx.save()
        ctx.translate(pose.x,pose.z); ctx.rotate(-pose.yaw)
        ctx.beginPath()
        outer.forEach(([x,y],i)=>ctx[i?'lineTo':'moveTo'](x,-y))
        ctx.closePath()
        for(const [x,y,r] of holes) {ctx.moveTo(x+r,-y);ctx.arc(x,-y,r,0,Math.PI*2);ctx.closePath()}
        ctx.fillStyle=COLORS[p.color].hex;ctx.fill('evenodd')
        ctx.lineWidth=.0013;ctx.strokeStyle='#30464d';ctx.stroke()
        if(p.type==='sleeve') {ctx.beginPath();ctx.arc(0,0,.027,0,2*Math.PI);ctx.stroke()}
        ctx.restore()
      }
      ctx.lineCap='round'
      ctx.lineWidth=.065
      ctx.strokeStyle='#41545e'
      ctx.beginPath();ctx.moveTo(BASE.x,BASE.z);ctx.lineTo(sim.tool.x,sim.tool.z);ctx.stroke()
      ctx.lineWidth=.043;ctx.strokeStyle='#eeeede';ctx.stroke()
      for (const [x,z,r] of [[BASE.x,BASE.z,.083],[sim.tool.x,sim.tool.z,.037]]) {
        ctx.fillStyle='#354854';ctx.beginPath();ctx.arc(x,z,r,0,Math.PI*2);ctx.fill()
      }
      dirty=false
    },
  }
}

export function createWorkspace(host) {
  const canvas = document.createElement('canvas')
  canvas.setAttribute('aria-label','可旋转和缩放的机械臂三维工位')
  let renderer
  try {
    renderer = new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'})
  } catch {
    return planView(host)
  }
  host.prepend(canvas)
  return webglView(host,canvas,renderer)
}
