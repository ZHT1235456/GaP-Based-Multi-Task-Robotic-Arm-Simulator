import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { MAT_TOP, neckline } from '../policy/garment.js'
import { finishFabricMaps } from './fabric-maps.js'
import { garmentHem } from '../policy/garment-patterns.js'
import { drawClothPlan } from './cloth-plan.js'
import { garmentSewing, SEWING_TINTS } from '../policy/sewing.js'

const mat={x:.129,width:.90,depth:.76}
const textureU=u=>(u+.36)/.72
const textureV=v=>(v+.28)/.59
const faces=new Map()

// Sew the surface details in rest coordinates; UVs keep them attached as the fabric folds.
function fabricMaps(kind,spec,back=false) {
  const key=kind+(back?'/back':'/front')
  if(faces.has(key)) return faces.get(key)
  const canvas=document.createElement('canvas')
  const size=896
  canvas.width=canvas.height=size
  const sewing=document.createElement('canvas')
  sewing.width=sewing.height=size
  const g=canvas.getContext('2d',{willReadFrequently:true}),h=sewing.getContext('2d',{willReadFrequently:true})
  const px=u=>textureU(u)*size,py=v=>textureV(v)*size
  h.fillStyle='#666';h.fillRect(0,0,size,size)
  g.fillStyle=back?spec.reverse:spec.color
  g.fillRect(0,0,size,size)
  const light=kind==='trousers'?'#b49a72':'#bcb9a8'
  const dark=kind==='skirt'?'#76511e':'#203946'
  function path(points,ctx=g) {
    ctx.beginPath()
    points.forEach(([u,v],i)=>i?ctx.lineTo(px(u),py(v)):ctx.moveTo(px(u),py(v)))
  }
  function seam(points,color,width=1.5,dash=[],raised=true) {
    path(points)
    g.strokeStyle=color
    g.lineWidth=width
    g.lineJoin='round'
    g.setLineDash(dash)
    g.stroke()
    if(!raised) return
    path(points,h)
    h.strokeStyle=dash.length?'#868686':'#929292'
    h.lineJoin='round';h.lineWidth=width+.6;h.setLineDash(dash);h.stroke()
  }
  function panel(points,color) {
    path(points)
    g.closePath()
    g.save()
    g.shadowColor='#172c3259';g.shadowBlur=2.5;g.shadowOffsetY=1.4
    g.fillStyle=color
    g.fill()
    g.restore()
    path(points,h);h.closePath()
    h.save()
    h.shadowColor='#999';h.shadowBlur=2;h.fillStyle='#ababab';h.fill()
    h.restore()
  }
  function button(u,v,r) {
    const x=px(u),y=py(v)
    g.fillStyle='#2e4657'
    g.beginPath();g.arc(x,y+1,r+.4,0,2*Math.PI);g.fill()
    g.fillStyle='#e7dac3'
    g.beginPath();g.arc(x,y,r,0,2*Math.PI);g.fill()
    g.fillStyle='#6d6c63'
    g.fillRect(x-1.3,y-.5,.8,1)
    g.fillRect(x+.5,y-.5,.8,1)
    const crown=h.createRadialGradient(x,y,r*.15,x,y,r+1)
    crown.addColorStop(0,'#f2f2f2');crown.addColorStop(.7,'#dadada');crown.addColorStop(1,'#777')
    h.fillStyle=crown;h.beginPath();h.arc(x,y,r+1,0,2*Math.PI);h.fill()
  }
  if(kind==='tshirt') {
    const collar=Array.from({length:55},(_,i)=>{
      const u=-.069+.138*i/54
      return [u,neckline(u)+.004]
    })
    seam(collar,'#224f54',8)
    seam(collar.map(([u,v])=>[u,v+.004]),'#a7cac0',1.2,[3,2])
    for(const s of [-1,1]) {
      seam([[s*.269,-.156],[s*.234,-.077]],'#aacbc3',1.7,[3,2])
      seam([[s*.156,-.221],[s*.145,-.172],[s*.155,-.101]],'#2a6065',1.7)
    }
    for(const v of [.242,.246]) seam([[-.155,v],[.155,v]],light,1.3,[3,2])
  } else if(kind==='shirt') {
    for(let i=-34;i<=34;i++) {
      const u=i*.010
      seam([[u,-.255],[u,.255]],'#ced9e522',1.2,[],false)
    }
    if(back) seam([[-.144,-.172],[0,-.156],[.144,-.172]],dark,2)
    else {
      panel([[-.008,-.223],[.008,-.223],[.008,.247],[-.008,.247]],'#4c7094')
      seam([[-.008,-.219],[-.008,.245]],light,1,[3,2])
      seam([[.008,-.219],[.008,.245]],light,1,[3,2])
      for(let v=-.177;v<.235;v+=.057) button(0,v,3.5)
      const pocket=[[.041,-.125],[.103,-.125],[.103,-.061],[.072,-.046],[.041,-.061],[.041,-.125]]
      panel(pocket,'#52779b')
      seam(pocket,'#bdccda',1.5,[3,2])
      seam([[.042,-.119],[.102,-.119]],light,1.3)
      for(const s of [-1,1]) {
        const collar=[[0,-.214],[s*.048,-.245],[s*.083,-.232],[s*.047,-.175],[s*.012,-.207]]
        panel(collar,'#678baa')
        seam(collar,'#4b6d8b',2)
      }
    }
    for(const s of [-1,1]) {
      const cuff=[[s*.314,-.075],[s*.341,-.053],[s*.326,0],[s*.298,-.014]]
      panel(cuff,back?spec.color:'#829db5')
      seam([cuff[0],cuff[3]],light,1.4,[3,2])
      if(!back) button(s*.316,-.014,2.6)
      seam([[s*.141,-.220],[s*.128,-.168],[s*.138,-.087]],dark,1.6)
    }
    seam([[-.135,.176],[-.122,.214],[-.078,.232],[0,.240],[.078,.232],[.122,.214],[.135,.176]],light,1.4,[3,2])
  } else if(kind==='tank') {
    const binding=points=>{
      seam(points,'#774438',7)
      seam(points,'#d9a58a',1.3,[3,2])
    }
    binding(spec.outline.slice(1,12).map(([u,v])=>[u*.98,v+.004]))
    for(const s of [-1,1]) binding([[s*.104,-.228],[s*.093,-.205],[s*.089,-.177],[s*.091,-.152],[s*.102,-.124],[s*.132,-.098]])
    for(const v of [.222,.227]) seam([[-.149,v],[.149,v]],light,1.3,[3,2])
  } else if(kind==='trousers') {
    panel([[-.124,-.263],[.124,-.263],[.130,-.228],[-.13,-.228]],back?'#6d8095':'#304568')
    for(const v of [-.255,-.232]) seam([[-.13,v],[.13,v]],light,1.5,[3,2])
    for(const u of [-.088,-.049,.049,.088]) {
      panel([[u-.004,-.262],[u+.004,-.262],[u+.005,-.222],[u-.004,-.222]],spec.color)
      seam([[u-.003,-.258],[u-.003,-.225]],light,1.1)
    }
    for(const s of [-1,1]) {
      if(back) seam([[s*.035,-.173],[s*.107,-.18],[s*.104,-.113],[s*.072,-.10],[s*.035,-.123],[s*.035,-.173]],light,1.5,[4,2])
      else seam([[s*.078,-.227],[s*.086,-.203],[s*.104,-.184],[s*.137,-.174]],light,2,[4,2])
      seam([[s*.136,-.086],[s*.116,.283]],light,1.1,[4,2])
      for(const v of [.28,.285]) seam([[s*.051,v],[s*.120,v]],light,1.4,[3,2])
    }
    if(!back) {
      seam([[.016,-.228],[.016,-.172],[.012,-.144],[0,-.132]],light,1.6,[3,2])
      seam([[0,-.232],[0,-.062]],dark,1.8)
      button(0,-.245,3.8)
    }
  } else if(kind==='skirt') {
    for(const n of [-3,-2,-1,1,2,3]) {
      const u=n*.027,v=n*.059
      panel([[u-.002,-.187],[u+.002,-.187],[v+.013,.224],[v-.012,.224]],'#65471524')
      seam([[u,-.186],[v,.224]],'#75532677',2)
      seam([[u+.002,-.18],[v+.005,.221]],'#f2d59977',1.7)
    }
    panel([[-.101,-.219],[.101,-.219],[.106,-.184],[-.106,-.184]],back?'#a67b40':'#92662e')
    for(const v of [-.211,-.188]) seam([[-.106,v],[.106,v]],light,1.4,[4,2])
    const hem=spec.outline.slice(4,13)
    for(const inset of [.005,.010]) seam(hem.map(([u,v])=>[u,v-inset]),light,1.3,[4,2])
  }
  const maps=finishFabricMaps(canvas,sewing,kind,back)
  faces.set(key,maps)
  return maps
}

function guidePoints(fold) {
  return fold.span.map(along=>fold.axis==='u'?{u:fold.line,v:along}:{u:along,v:fold.line})
}

function clothSurface(cloth) {
  const {vertices,indices}=cloth.topology,n=vertices.length,hem=garmentHem(cloth.kind)
  const centre=new T.BufferGeometry()
  const middle=new T.BufferAttribute(new Float32Array(3*n),3)
  centre.setAttribute('position',middle);centre.setIndex(indices)
  const shell=new T.BufferGeometry()
  const position=new T.BufferAttribute(new Float32Array(6*n),3).setUsage(T.DynamicDrawUsage)
  shell.setAttribute('position',position)
  const uv=vertices.flatMap(p=>[textureU(p.u),1-textureV(p.v)])
  shell.setAttribute('uv',new T.Float32BufferAttribute([...uv,...uv],2))
  const faces=[...indices]
  for(let i=0;i<indices.length;i+=3) faces.push(n+indices[i],n+indices[i+2],n+indices[i+1])
  for(const [a,b] of hem.edges) faces.push(a,a+n,b+n,a,b+n,b)
  shell.setIndex(faces)
  shell.addGroup(0,indices.length,0)
  shell.addGroup(indices.length,indices.length,1)
  shell.addGroup(2*indices.length,hem.edges.length*6,2)
  const materials=[false,true].map(back=>{
    const maps=fabricMaps(cloth.kind,cloth.spec,back)
    const map=new T.CanvasTexture(maps.color),normalMap=new T.CanvasTexture(maps.normal)
    map.colorSpace=T.SRGBColorSpace
    map.anisotropy=normalMap.anisotropy=4
    return new T.MeshPhysicalMaterial({map,normalMap,roughness:.89,metalness:0,
      specularIntensity:.23,sheen:.34,sheenColor:'#9b9e98',sheenRoughness:.88})
  })
  materials.push(new T.MeshStandardMaterial({color:new T.Color(cloth.spec.color).multiplyScalar(.72),roughness:1}))
  const sewn=garmentSewing(cloth),trim=new T.BufferGeometry()
  const trimPosition=new T.BufferAttribute(new Float32Array(sewn.points.length*3),3).setUsage(T.DynamicDrawUsage)
  trim.setAttribute('position',trimPosition)
  trim.setAttribute('uv',new T.Float32BufferAttribute(sewn.vertices.flatMap(p=>[textureU(p.s),1-textureV(p.t)]),2))
  trim.setIndex(sewn.indices)
  const trims=sewn.groups.map(({start,count,type},i)=>{
    trim.addGroup(start,count,i)
    const material=materials[type==='band'?0:1].clone()
    material.color.set(SEWING_TINTS[type])
    if(type==='label') material.map=null
    material.side=T.DoubleSide
    return material
  })
  const mesh=new T.Group()
  for(const part of [new T.Mesh(shell,materials),new T.Mesh(trim,trims)]) {
    part.frustumCulled=false;part.castShadow=part.receiveShadow=true
    mesh.add(part)
  }
  return {mesh,centres:middle.array,trim:trimPosition.array,update(fabric) {
    for(let i=0;i<n;i++) {
      const p=fabric.sampleVertex(i)
      middle.setXYZ(i,p.u,p.y,p.v)
    }
    centre.computeVertexNormals()
    const normals=centre.getAttribute('normal').array,points=middle.array
    for(let i=0;i<n;i++) {
      const j=3*i,half=fabric.material.thickness*(.50+.53*hem.weight[i])
      const dx=normals[j]*half,dy=normals[j+1]*half,dz=normals[j+2]*half
      const x=points[j],y=points[j+1],z=points[j+2]
      position.setXYZ(i,x+dx,Math.max(.0001,y+dy),z+dz)
      position.setXYZ(i+n,x-dx,Math.max(.0001,y-dy),z-dz)
    }
    position.needsUpdate=true
    shell.computeVertexNormals()
    const trimRest=garmentSewing(fabric).points
    for(let i=0;i<trimRest.length;i++) {
      const p=fabric.deformPoint(trimRest[i])
      trimPosition.setXYZ(i,p.u,p.y,p.v)
    }
    trimPosition.needsUpdate=true
    trim.computeVertexNormals()
  }}
}

export function makeGarmentStation(scene) {
  const station=new T.Group()
  station.visible=false
  scene.add(station)
  const pad=new T.Mesh(new RoundedBoxGeometry(mat.width,MAT_TOP,mat.depth,3,.005),
    new T.MeshStandardMaterial({color:'#687b87',roughness:.9,metalness:0}))
  pad.position.set(mat.x,MAT_TOP/2,0)
  pad.receiveShadow=true
  station.add(pad)
  const marks=[]
  for (const x of [-1,1]) for (const z of [-1,1]) {
    const u=mat.x+x*(mat.width/2-.025), v=z*(mat.depth/2-.024), h=MAT_TOP+.0006
    marks.push(u-x*.032,h,v,u,h,v,u,h,v,u,h,v-z*.032)
  }
  const ticks=new T.BufferGeometry()
  ticks.setAttribute('position',new T.Float32BufferAttribute(marks,3))
  station.add(new T.LineSegments(ticks,new T.LineBasicMaterial({color:'#b6c5c6'})))
  const garment=new T.Group()
  station.add(garment)
  const surfaces=new Map()
  let activeSurface=null
  const lineGeometry=new T.BufferGeometry(),segments=36
  const heights=new Float32Array(segments+1)
  lineGeometry.setAttribute('position',new T.BufferAttribute(new Float32Array((segments+1)*3),3))
  const guide=new T.Line(lineGeometry,new T.LineDashedMaterial({
    color:'#ffd28a',dashSize:.014,gapSize:.008,toneMapped:false,
  }))
  guide.frustumCulled=false
  garment.add(guide)
  let previous=null,revision=-1,progress=-1,settled=-1,guided
  return sim=>{
    const cloth=sim.fabric
    station.visible=Boolean(cloth)
    if (!cloth) return
    if (previous?.kind!==cloth.kind) {
      if (activeSurface) garment.remove(activeSurface.mesh)
      if (!surfaces.has(cloth.kind)) surfaces.set(cloth.kind,clothSurface(cloth))
      activeSurface=surfaces.get(cloth.kind)
      garment.add(activeSurface.mesh)
    }
    const moved=previous!==cloth || revision!==cloth.revision || progress!==cloth.progress || settled!==cloth.settled
    if (moved) {
      garment.position.set(cloth.x,MAT_TOP,cloth.z)
      garment.scale.setScalar(cloth.scale)
      garment.rotation.y=cloth.yaw
      activeSurface.update(cloth)
      settled=cloth.settled
      previous=cloth
      revision=cloth.revision
      progress=cloth.progress
    }
    const fold=cloth.folds[sim.count]
    guide.visible=Boolean(fold) && sim.status!=='failed'
    if (guide.visible && (moved || guided!==fold)) {
      const [lo,hi]=fold.span,axis=fold.axis==='u'?0:2,along=2-axis,step=(hi-lo)/segments
      heights.fill(.001)
      for(const xyz of [activeSurface.centres,activeSurface.trim]) for(let i=0;i<xyz.length;i+=3) {
        if(Math.abs(xyz[i+axis]-fold.line)>.013 || xyz[i+1]>.043) continue
        const k=Math.round((xyz[i+along]-lo)/step)
        for(let j=Math.max(0,k-1);j<=Math.min(segments,k+1);j++) heights[j]=Math.max(heights[j],xyz[i+1])
      }
      for(let i=0;i<=segments;i++) {
        const a=lo+i*step
        lineGeometry.attributes.position.setXYZ(i,axis===0?fold.line:a,heights[i]+.0027,axis===0?a:fold.line)
      }
      guide.geometry.attributes.position.needsUpdate=true
      guide.computeLineDistances()
      guided=fold
    }
  }
}

export function drawGarmentPlan(ctx,sim) {
  const cloth=sim.fabric
  ctx.fillStyle='#687b87'
  ctx.fillRect(mat.x-mat.width/2,-mat.depth/2,mat.width,mat.depth)
  drawClothPlan(ctx,cloth,fabricMaps)
  if (sim.count<cloth.folds.length && sim.status!=='failed') {
    const ends=guidePoints(cloth.folds[sim.count]).map(p=>cloth.world({...p,y:0}))
    ctx.save()
    ctx.strokeStyle='#ffcf84'
    ctx.lineWidth=.0035
    ctx.setLineDash([.012,.008])
    ctx.beginPath()
    ctx.moveTo(ends[0].x,ends[0].z)
    ctx.lineTo(ends[1].x,ends[1].z)
    ctx.stroke()
    ctx.restore()
  }
}
