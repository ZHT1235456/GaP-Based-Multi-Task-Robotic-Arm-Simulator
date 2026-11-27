import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { MAT_TOP, neckline } from '../policy/garment.js'

const mat={x:.129,width:.90,depth:.76}
const textureU=u=>(u+.36)/.72
const textureV=v=>(v+.28)/.59
const faces=new Map()

// Sew the surface details in rest coordinates; UVs keep them attached as the fabric folds.
function fabricCanvas(kind,spec,back=false) {
  const key=kind+(back?'/back':'/front')
  if(faces.has(key)) return faces.get(key)
  const canvas=document.createElement('canvas')
  const size=768
  canvas.width=canvas.height=size
  const g=canvas.getContext('2d'),px=u=>textureU(u)*size,py=v=>textureV(v)*size
  g.fillStyle=back?spec.reverse:spec.color
  g.fillRect(0,0,size,size)
  g.fillStyle='#fff1'
  for(let x=0;x<size;x+=kind==='tank'?4:6) g.fillRect(x,0,1,size)
  g.fillStyle='#142c3714'
  for(let y=0;y<size;y+=4) g.fillRect(0,y,size,1)
  const light=kind==='trousers'?'#e2bd87':'#e1d9c9'
  const dark=kind==='skirt'?'#76511e':'#203946'
  function path(points) {
    g.beginPath()
    points.forEach(([u,v],i)=>i?g.lineTo(px(u),py(v)):g.moveTo(px(u),py(v)))
  }
  function seam(points,color,width=1.5,dash=[]) {
    path(points)
    g.strokeStyle=color
    g.lineWidth=width
    g.lineJoin='round'
    g.setLineDash(dash)
    g.stroke()
  }
  function panel(points,color) {
    path(points)
    g.closePath()
    g.fillStyle=color
    g.fill()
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
      seam([[u,-.255],[u,.255]],'#d4e5fa2d',1.7)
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
        panel(collar,'#98b4cb')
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
  faces.set(key,canvas)
  return canvas
}

function guidePoints(fold) {
  return fold.span.map(along=>fold.axis==='u'?{u:fold.line,v:along}:{u:along,v:fold.line})
}

function clothSurface(cloth) {
  const {vertices,indices}=cloth.topology
  const geometry=new T.BufferGeometry()
  const position=new T.BufferAttribute(new Float32Array(vertices.length*3),3)
  position.setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('position',position)
  geometry.setAttribute('uv',new T.Float32BufferAttribute(vertices.flatMap(p=>[textureU(p.u),1-textureV(p.v)]),2))
  geometry.setIndex(indices)
  const group=new T.Group()
  for(const side of [T.FrontSide,T.BackSide]) {
    const map=new T.CanvasTexture(fabricCanvas(cloth.kind,cloth.spec,side===T.BackSide))
    map.colorSpace=T.SRGBColorSpace
    map.anisotropy=4
    const surface=new T.Mesh(geometry,new T.MeshStandardMaterial({map,roughness:.94,metalness:0,side}))
    surface.frustumCulled=false
    surface.castShadow=surface.receiveShadow=true
    group.add(surface)
  }
  return {group,geometry,position}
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
  const lineGeometry=new T.BufferGeometry()
  lineGeometry.setAttribute('position',new T.Float32BufferAttribute([0,0,0,0,0,0],3))
  const guide=new T.Line(lineGeometry,new T.LineDashedMaterial({
    color:'#ffd28a',dashSize:.014,gapSize:.008,toneMapped:false,
  }))
  guide.frustumCulled=false
  garment.add(guide)
  let previous=null, revision=-1, progress=-1
  return sim=>{
    const cloth=sim.fabric
    station.visible=Boolean(cloth)
    if (!cloth) return
    if (previous?.kind!==cloth.kind) {
      if (activeSurface) garment.remove(activeSurface.group)
      if (!surfaces.has(cloth.kind)) surfaces.set(cloth.kind,clothSurface(cloth))
      activeSurface=surfaces.get(cloth.kind)
      garment.add(activeSurface.group)
    }
    if (previous!==cloth || revision!==cloth.revision || progress!==cloth.progress) {
      garment.position.set(cloth.x,MAT_TOP,cloth.z)
      garment.scale.setScalar(cloth.scale)
      garment.rotation.y=cloth.yaw
      const {geometry,position}=activeSurface
      for (let i=0; i<cloth.vertices.length; i++) {
        const p=cloth.sampleVertex(i)
        position.setXYZ(i,p.u,p.y,p.v)
      }
      position.needsUpdate=true
      geometry.computeVertexNormals()
      previous=cloth
      revision=cloth.revision
      progress=cloth.progress
    }
    const fold=cloth.folds[sim.count]
    guide.visible=Boolean(fold) && sim.status!=='failed'
    if (guide.visible) {
      const ends=guidePoints(fold)
      ends.forEach((p,i)=>guide.geometry.attributes.position.setXYZ(i,p.u,.012+sim.count*.004,p.v))
      guide.geometry.attributes.position.needsUpdate=true
      guide.computeLineDistances()
    }
  }
}

export function drawGarmentPlan(ctx,sim) {
  const cloth=sim.fabric
  ctx.fillStyle='#687b87'
  ctx.fillRect(mat.x-mat.width/2,-mat.depth/2,mat.width,mat.depth)
  if (!cloth.applied.length && !cloth.active) drawFlatDetails(ctx,cloth)
  else drawFoldedPlan(ctx,cloth)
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

function drawFoldedPlan(ctx,cloth) {
  const {vertices,indices}=cloth.topology
  const points=vertices.map((_,i)=>cloth.world(cloth.sampleVertex(i)))
  const triangles=[]
  for (let i=0; i<indices.length; i+=3) {
    const a=points[indices[i]], b=points[indices[i+1]], c=points[indices[i+2]]
    triangles.push({a,b,c,height:a.y+b.y+c.y})
  }
  triangles.sort((a,b)=>a.height-b.height)
  for (const {a,b,c} of triangles) {
    const normal=(b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x)
    ctx.fillStyle=normal<0?cloth.spec.color:cloth.spec.reverse
    ctx.beginPath()
    ctx.moveTo(a.x,a.z)
    ctx.lineTo(b.x,b.z)
    ctx.lineTo(c.x,c.z)
    ctx.fill()
  }
}

function drawFlatDetails(ctx,cloth) {
  const outline=cloth.spec.outline??[
    ...Array.from({length:45},(_,i)=>{const u=-.155+.31*i/44;return [u,neckline(u)]}),
    [.277,-.153],[.242,-.071],[.155,-.1],[.155,.252],[-.155,.252],[-.155,-.1],[-.242,-.071],[-.277,-.153],
  ]
  ctx.save()
  ctx.translate(cloth.x,cloth.z)
  ctx.rotate(-cloth.yaw)
  ctx.scale(cloth.scale,cloth.scale)
  ctx.beginPath()
  outline.forEach(([u,v],i)=>i?ctx.lineTo(u,v):ctx.moveTo(u,v))
  ctx.closePath()
  ctx.clip()
  ctx.drawImage(fabricCanvas(cloth.kind,cloth.spec),-.36,-.28,.72,.59)
  ctx.restore()
}
