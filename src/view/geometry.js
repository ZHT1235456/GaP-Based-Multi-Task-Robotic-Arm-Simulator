import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { BASE, BENCH, BIN, BINS, LINK, TYPES } from '../policy/workcell.js'
import { COLORS, outlineOf } from '../policy/catalog.js'
import { BELT, FEED_RACK } from '../policy/conveyor.js'

const steel = (color, metalness = 0.28, roughness = 0.44) =>
  new T.MeshStandardMaterial({ color, metalness, roughness })
const mat = {
  ivory: steel('#eeeede', 0.21), cover: steel('#d0d8d6'), dark: steel('#344653', 0.54),
  graphite: steel('#23343e', 0.31), black: steel('#18252d', 0.12), silver: steel('#a5b4bd', 0.67),
  plate: steel('#b6c3c9', 0.48), edge: steel('#718492', 0.59), bolt: steel('#53636b', 0.55),
  orange: steel('#e78b43', 0.25), teal: steel('#358f95', 0.36), foot: steel('#394750', 0.12),
  binA: steel('#dcaa74', 0.19), binB: steel('#75aaac', 0.19),
  floorA: steel('#e5c8a2', 0.08), floorB: steel('#a0c2bf', 0.08),
}
const axisZ = Math.PI / 2

function addMesh(parent, geometry, material, x = 0, y = 0, z = 0) {
  const mesh = new T.Mesh(geometry, material)
  mesh.position.set(x, y, z)
  mesh.castShadow = true
  mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

function box(parent, w, h, d, material, x, y, z, r = 0.002) {
  const geometry = r ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2))
    : new T.BoxGeometry(w, h, d)
  return addMesh(parent, geometry, material, x, y, z)
}

function cylinder(parent, top, bottom, height, material, x, y, z, axis = 'y', seg = 36) {
  const part = addMesh(parent, new T.CylinderGeometry(top, bottom, height, seg), material, x, y, z)
  if (axis === 'z') part.rotation.x = axisZ
  return part
}

function printLabel(parent, text, width, height, color, background, x, y, z, flat = false) {
  const canvas = document.createElement('canvas')
  canvas.width = text.length === 1 ? 128 : 512
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  if (background) {
    ctx.fillStyle = background
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
  ctx.font = 'bold 84px Arial'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = color
  ctx.fillText(text, canvas.width / 2, 68, canvas.width - 20)
  const texture = new T.CanvasTexture(canvas)
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = 4
  const label = new T.Mesh(new T.PlaneGeometry(width, height),
    new T.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false }))
  label.position.set(x, y, z)
  if (flat) label.rotation.x = -axisZ
  parent.add(label)
  return label
}

function line(parent, points, color, dashed = false) {
  const material = dashed
    ? new T.LineDashedMaterial({ color, dashSize: 0.018, gapSize: 0.010 })
    : new T.LineBasicMaterial({ color })
  const l = new T.Line(new T.BufferGeometry().setFromPoints(points.map(p => new T.Vector3(...p))), material)
  if (dashed) l.computeLineDistances()
  parent.add(l)
}

function tray(parent,id) {
  const { width: w, depth: d, wall: wall, floor: f } = BIN
  const group = new T.Group()
  group.position.set(BINS[id].x, 0, BINS[id].z)
  parent.add(group)
  const color=steel('#77969b',.16), floor=steel('#b4c8c7',.11)
  box(group, w, f, d, floor, 0, f / 2, 0, 0.006)
  for (const side of [-1, 1]) {
    box(group, w, 0.042, wall, color, 0, 0.022, side * (d - wall) / 2, 0.003)
    box(group, wall, 0.042, d - wall, color, side * (w - wall) / 2, 0.022, 0, 0.003)
  }
  printLabel(group,id,.047,.033,'#ffffff','#29454c',0,.023,d/2+.0008)
  box(group,.072,.005,.048,mat.graphite,-w/2+.037,.043,d/2-.018,.003)
  printLabel(group,id,.066,.047,'#ffffff','#29454c',-w/2+.037,.046,d/2-.018,true)
  for (const [dx, dz] of [[-0.068,-0.048],[0.067,-0.047],[-0.002,0.061]]) {
    const r = 0.015, y = f + 0.0002
    line(group, [[dx-r,y,dz],[dx+r,y,dz]], '#798e90')
    line(group, [[dx,y,dz-r],[dx,y,dz+r]], '#798e90')
  }
  return (visible,tint)=>{
    group.visible=visible
    color.color.set(tint??'#76959b').lerp(new T.Color('#e8efec'),.16)
    floor.color.set(tint??'#9bb1b5').lerp(new T.Color('#edf2ee'),.66)
  }
}

export function makeBench(scene) {
  const group = new T.Group()
  scene.add(group)
  const {width:w,depth:d}=BENCH
  box(group,w,.048,d,mat.plate,0,-.024,0,.012)
  box(group,w-.01,.052,d-.01,mat.edge,0,-.064,0,.006)
  for (const side of [-1, 1]) {
    for (const y of [-0.055, -0.073]) {
      box(group,w-.08,.004,.002,mat.graphite,0,y,side*(d/2-.004),0)
      box(group,.002,.004,d-.08,mat.graphite,side*(w/2-.004),y,0,0)
    }
    for (const z of [-d/2+.095,d/2-.095]) {
      const x=side*(w/2-.09)
      box(group, 0.087, 0.122, 0.084, mat.silver, x, -0.14, z, 0.008)
      box(group, 0.018, 0.113, 0.003, mat.edge, x, -0.14, z + 0.043)
      box(group, 0.101, 0.022, 0.097, mat.foot, x, -0.21, z, 0.005)
    }
  }
  // One draw call for the tapped holes on the fixture plate.
  const positions = []
  for (let ix = -11; ix <= 11; ix++) for (let iz = -7; iz <= 7; iz++) positions.push([ix * 0.084, iz * 0.087])
  const holes = new T.InstancedMesh(new T.CircleGeometry(0.0047, 12).rotateX(-axisZ),
    new T.MeshBasicMaterial({ color: '#617480' }), positions.length)
  const matrix = new T.Matrix4()
  positions.forEach(([x,z], i) => holes.setMatrixAt(i, matrix.makeTranslation(x, 0.0005, z)))
  group.add(holes)
  for (const x of [-w/2+.04,w/2-.04]) for (const z of [-d/2+.04,d/2-.04]) {
    cylinder(group, 0.010, 0.010, 0.0015, mat.bolt, x, 0.0005, z, 'y', 8)
  }
  const fixtures=new T.Group()
  group.add(fixtures)
  line(fixtures, [[.22,.001,-.59],[.22,.001,.55],[-.95,.001,.55]], '#758e99', true)
  printLabel(group,'GaP  /  ARM LAB',.27,.034,'#eaf1f1','#425665',-.67,-.032,d/2+.001)
  const trays=Object.fromEntries(Object.keys(BINS).map(id=>[id,tray(fixtures,id)]))
  fixtures.userData.setGoal=goal=>{
    for(const [id,update] of Object.entries(trays)) {
      const rules=goal.rules.filter(r=>r.bin===id)
      const tint=goal.sortBy==='color'&&rules.length===1?COLORS[rules[0].kind].hex:
        !goal.sortBy?(id==='A'?COLORS.orange.hex:COLORS.green.hex):null
      update(Boolean(goal.sortBy)||id==='A'||id==='B',tint)
    }
  }
  return fixtures
}

export function makeConveyor(scene) {
  const station=new T.Group()
  scene.add(station)
  const {start,end,z,width,deck,sensor}=BELT
  const length=end-start,center=(start+end)/2
  const rubber=steel('#243941',.10,.76)
  const seams=steel('#527177',.16,.71)
  const light=new T.MeshBasicMaterial({color:'#31b7ac'})
  box(station,length,.035,width,rubber,center,deck-.0175,z,.008)
  for(const sign of [-1,1]) {
    const edgeZ=z+sign*(width/2+.010)
    box(station,length+.032,.043,.018,mat.edge,center,deck-.029,edgeZ,.004)
    box(station,length+.028,.005,.020,mat.silver,center,deck-.006,edgeZ,.002)
    for(const x of [start+.09,end-.09]) {
      box(station,.066,.033,.029,mat.graphite,x,.017,edgeZ,.003)
      box(station,.091,.009,.043,mat.foot,x,.0045,edgeZ,.003)
    }
    const gateZ=edgeZ+sign*.012
    box(station,.027,.12,.015,mat.silver,sensor,.06,gateZ,.003)
    box(station,.040,.040,.027,mat.teal,sensor,deck+.025,gateZ,.005)
    cylinder(station,.006,.006,.004,light,sensor,deck+.025,gateZ-sign*.015,'z',16)
  }
  for(const x of [start,end]) {
    cylinder(station,.018,.018,width,rubber,x,deck-.018,z,'z')
    for(const sign of [-1,1]) cylinder(station,.012,.012,.007,mat.bolt,x,deck-.018,z+sign*(width/2+.02),'z',8)
  }
  const motorZ=z+width/2+.040
  cylinder(station,.027,.027,.056,mat.teal,end-.037,.040,motorZ,'z')
  box(station,.074,.042,.027,mat.graphite,end-.039,.037,motorZ+.023,.007)
  const chute=box(station,.085,.009,width*.91,mat.silver,end+.038,.041,z,.003)
  chute.rotation.z=-.34
  const beam=new T.Mesh(new T.BoxGeometry(.002,.002,width+.016),new T.MeshBasicMaterial({transparent:true,opacity:.63,depthWrite:false,color:'#56cfc0'}))
  beam.position.set(sensor,deck+.025,z)
  station.add(beam)
  const spacing=length/12
  const tread=Array.from({length:12},()=>box(station,.003,.001,width*.96,seams,0,deck+.0002,z,0))
  const rack=new T.Group(),{x:rx,z:rz,capacity,spacing:step}=FEED_RACK
  station.add(rack)
  box(rack,capacity*step,.016,.141,mat.edge,rx,.009,rz,.004)
  for(let i=0;i<capacity;i++) {
    const x=rx+(i-(capacity-1)/2)*step
    box(rack,.109,.003,.113,mat.cover,x,.0165,rz,.005)
  }
  printLabel(rack,'待上料',.123,.033,'#f4f8f7','#475d66',rx,.001,rz+.105,true)
  return sim=>{
    station.visible=Boolean(sim.line)
    if(!sim.line) return
    rack.visible=Boolean(sim.goal.sortBy)
    tread.forEach((seam,i)=>{seam.position.x=start+i*spacing+(sim.line.travel%spacing)})
    const triggered=sim.line.atSensor||sim.line.held
    light.color.set(triggered?'#ffad53':'#31b7ac')
    beam.material.color.set(triggered?'#ffb65f':'#56cfc0')
  }
}

function circularHole(shape, x, y, r) {
  const hole = new T.Path()
  hole.absarc(x, y, r, 0, Math.PI * 2, true)
  shape.holes.push(hole)
}

const paints=Object.fromEntries(Object.entries(COLORS).map(([id,c])=>[id,steel(c.hex,.22,.38)]))
export function paintPart(group,color) {
  for(const mesh of group.children) if(mesh.userData.painted) mesh.material=paints[color]
}
const prototypes=new Map()
export function partMesh(type) {
  if(prototypes.has(type)) return prototypes.get(type).clone()
  const group = new T.Group()
  const {height:h}=TYPES[type],{outer,holes}=outlineOf(type)
  const shape = new T.Shape()
  const radiusScale=type==='sleeve'?.84:1
  outer.forEach(([x,y],i)=>shape[i?'lineTo':'moveTo'](x*radiusScale,y*radiusScale))
  shape.closePath()
  for(const [x,y,r] of holes) circularHole(shape,x,y,r)
  const geometry = new T.ExtrudeGeometry(shape, {
    depth: h - .003, bevelEnabled: true, bevelSize: .0007, bevelThickness: .0015,
    bevelSegments: 2, curveSegments: 14,
  }).translate(0, 0, -(h - .003) / 2).rotateX(-axisZ)
  addMesh(group,geometry,mat.silver).userData.painted=true
  if(type==='sleeve') {
    const collar=new T.Shape()
    collar.absarc(0,0,.033,0,Math.PI*2,false)
    circularHole(collar,0,0,.014)
    const rim=new T.ExtrudeGeometry(collar,{depth:.012,bevelEnabled:false,curveSegments:24}).rotateX(-axisZ)
    addMesh(group,rim,mat.silver,0,-h/2,0).userData.painted=true
  }
  for(const [x,y,r] of holes.filter((_,i)=>type!=='flange'||i===0)) {
    const ring=new T.RingGeometry(r,r+(type==='sleeve'?.006:.0019),32).rotateX(-axisZ)
    addMesh(group,ring,mat.silver,x,h/2+.0003,-y)
  }
  prototypes.set(type,group)
  return group.clone()
}

function housing(parent, length, root, tip, thick, material) {
  const sh = new T.Shape()
  sh.moveTo(-.012, -root*.76)
  sh.quadraticCurveTo(-root*.48, 0, -.009, root*.84)
  sh.quadraticCurveTo(length*.12, root*1.12, length*.32, root*.80)
  sh.lineTo(length*.80, tip*.91)
  sh.quadraticCurveTo(length+.015, tip*1.12, length+.015, 0)
  sh.quadraticCurveTo(length+.015, -tip*.92, length*.83, -tip)
  sh.lineTo(length*.24, -root*.76)
  sh.quadraticCurveTo(length*.10, -root, -.012, -root*.76)
  const geometry = new T.ExtrudeGeometry(sh, {
    depth: thick, bevelEnabled: true, bevelSegments: 3, bevelSize: .0055, bevelThickness: .0055,
    curveSegments: 10,
  }).translate(0,0,-thick/2)
  addMesh(parent, geometry, material)
}

function cable(parent, points, radius) {
  const path = new T.CatmullRomCurve3(points.map(p => new T.Vector3(...p)))
  addMesh(parent, new T.TubeGeometry(path, 25, radius, 8, false), mat.black)
}

function joint(parent, radius, width) {
  cylinder(parent, radius, radius, width, mat.graphite, 0, 0, 0, 'z')
  for (const sign of [-1,1]) {
    cylinder(parent, radius*.89, radius*.89, .009, mat.orange, 0, 0, sign*(width/2+.001), 'z')
    cylinder(parent, radius*.77, radius*.79, .011, mat.cover, 0, 0, sign*(width/2+.007), 'z')
    cylinder(parent, radius*.38, radius*.38, .014, mat.bolt, 0, 0, sign*(width/2+.011), 'z')
    for (let i=0; i<4; i++) {
      const a=(i+.5)*Math.PI/2
      cylinder(parent, radius*.060, radius*.060, .003, mat.graphite,
        Math.cos(a)*radius*.59, Math.sin(a)*radius*.59, sign*(width/2+.014), 'z', 8)
    }
  }
}

export function makeArm(scene) {
  const footing = new T.Group()
  footing.position.set(BASE.x, 0, BASE.z)
  scene.add(footing)
  box(footing, .251,.020,.220, mat.graphite, 0,.010,0,.009)
  for (const x of [-.099,.099]) for (const z of [-.083,.083]) {
    cylinder(footing, .009,.009,.008, mat.silver, x,.022,z,'y',6)
  }
  cylinder(footing,.102,.119,.045,mat.ivory,0,.042,0)
  cylinder(footing,.092,.101,.017,mat.graphite,0,.072,0)
  cylinder(footing,.093,.093,.009,mat.orange,0,.085,0)
  cylinder(footing,.086,.093,.024,mat.cover,0,.098,0)
  const boom = new T.Group()
  footing.add(boom)
  box(boom,.117,.083,.102,mat.ivory,0,.14,0,.020)
  const shoulder = new T.Group(), elbow = new T.Group(), wrist = new T.Group()
  boom.add(shoulder,elbow,wrist)
  shoulder.position.y = BASE.y
  joint(shoulder,.072,.116)
  joint(elbow,.058,.107)
  joint(wrist,.036,.073)
  const upper = new T.Group(), forearm = new T.Group()
  boom.add(upper,forearm)
  upper.position.y = BASE.y
  housing(upper,LINK.upper,.064,.050,.080,mat.ivory)
  box(upper,.244,.023,.008,mat.cover,LINK.upper*.48,-.011,.044,.004)
  printLabel(upper,'GaP',.100,.035,'#384954',null,LINK.upper*.47,.022,.047)
  cable(upper,[[.018,.051,-.044],[LINK.upper*.24,.076,-.047],[LINK.upper*.60,.062,-.046],[LINK.upper*.88,.056,-.044],[LINK.upper-.01,.026,-.05]],.008)
  housing(forearm,LINK.fore,.050,.029,.062,mat.ivory)
  box(forearm,.211,.010,.003,mat.edge,LINK.fore*.56,-.012,.036,.002)
  box(forearm,.054,.033,.074,mat.cover,LINK.fore*.77,0,0,.005)
  cable(forearm,[[.01,.044,-.029],[LINK.fore*.20,.071,-.031],[LINK.fore*.49,.061,-.032],[LINK.fore*.82,.039,-.025],[LINK.fore-.01,.020,-.02]],.006)
  const hand = new T.Group()
  scene.add(hand)
  cylinder(hand,.033,.030,.050,mat.ivory,0,.116,0)
  cylinder(hand,.034,.034,.010,mat.orange,0,.095,0)
  box(hand,.061,.041,.085,mat.graphite,0,.071,0,.009)
  box(hand,.045,.012,.132,mat.silver,0,.046,0,.003)
  const fingers = [new T.Group(),new T.Group()]
  fingers.forEach((finger,i) => {
    hand.add(finger)
    box(finger,.030,.049,.012,mat.dark,0,.017,0,.003)
    box(finger,.026,.019,.003,mat.black,0,.0005,i===0?.006:-.006,.001)
  })
  return (pose) => {
    const dx=pose.x-BASE.x, dz=pose.z-BASE.z
    const reach=Math.hypot(dx,dz), dy=pose.y+LINK.tool-BASE.y
    const dist=Math.hypot(reach,dy)
    const along=(LINK.upper**2-LINK.fore**2+dist**2)/(2*dist)
    const height=Math.sqrt(Math.max(0,LINK.upper**2-along**2))
    const ex=(reach*along-dy*height)/dist, ey=(dy*along+reach*height)/dist
    boom.rotation.y=-Math.atan2(dz,dx)
    upper.rotation.z=Math.atan2(ey,ex)
    elbow.position.set(ex,BASE.y+ey,0)
    forearm.position.copy(elbow.position)
    forearm.rotation.z=Math.atan2(dy-ey,reach-ex)
    wrist.position.set(reach,BASE.y+dy,0)
    hand.position.set(pose.x,pose.y,pose.z)
    hand.rotation.y=pose.yaw
    fingers[0].position.z=-(pose.gap/2+.007)
    fingers[1].position.z=pose.gap/2+.007
  }
}
