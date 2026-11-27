import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { FOLDS, MAT_TOP, SHIRT, neckline } from '../policy/garment.js'

const mat = { x:.129, width:.83, depth:.755 }
const textureU = u => (u+.30)/.60
const textureV = v => (v+.26)/.53

function jerseyTexture() {
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=1024
  const g=canvas.getContext('2d'), px=u=>textureU(u)*1024, py=v=>textureV(v)*1024
  g.fillStyle='#2a7176'
  g.fillRect(0,0,1024,1024)
  for (let y=0; y<1024; y+=3) {
    g.fillStyle=y%2 ? '#ffffff12' : '#143b4412'
    g.fillRect(0,y,1024,1)
  }
  for (let x=0; x<1024; x+=5) {
    g.fillStyle='#d1e4dc0a'
    g.fillRect(x,0,1,1024)
  }
  function seam(points,color,width,dash=[]) {
    g.beginPath()
    points.forEach(([u,v],i)=>i ? g.lineTo(px(u),py(v)) : g.moveTo(px(u),py(v)))
    g.strokeStyle=color
    g.lineWidth=width
    g.setLineDash(dash)
    g.stroke()
  }
  const collar=Array.from({length:75},(_,i)=>{
    const u=-.069+.138*i/74
    return [u,neckline(u)+.004]
  })
  seam(collar,'#275a60',10)
  seam(collar.map(([u,v])=>[u,v+.004]),'#9dc9c6',1.5,[4,3])
  for (const sign of [-1,1]) {
    seam([[sign*.269,-.156],[sign*.234,-.077]],'#9cc6c1',2,[4,3])
    seam([[sign*.156,-.221],[sign*.145,-.172],[sign*.155,-.101]],'#286568',2)
  }
  for (const v of [.242,.246]) seam([[-.155,v],[.155,v]],'#9bc6c1',1.9,[4,3])
  const texture=new T.CanvasTexture(canvas)
  texture.colorSpace=T.SRGBColorSpace
  texture.anisotropy=4
  return texture
}

function guidePoints(fold) {
  return fold.axis==='u' ? [{u:fold.line,v:neckline(fold.line)+.012},{u:fold.line,v:.248}]
    : [{u:-.097,v:fold.line},{u:.097,v:fold.line}]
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
  const geometry=new T.BufferGeometry()
  const position=new T.BufferAttribute(new Float32Array(SHIRT.vertices.length*3),3)
  position.setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('position',position)
  geometry.setAttribute('uv',new T.Float32BufferAttribute(SHIRT.vertices.flatMap(p=>[textureU(p.u),1-textureV(p.v)]),2))
  geometry.setIndex(SHIRT.indices)
  const map=jerseyTexture()
  for (const side of [T.FrontSide,T.BackSide]) {
    const surface=new T.Mesh(geometry,new T.MeshStandardMaterial({
      map,color:side===T.FrontSide ? '#eff9f4' : '#a6c7c0',roughness:.94,metalness:0,side,
    }))
    surface.frustumCulled=false
    surface.castShadow=surface.receiveShadow=true
    garment.add(surface)
  }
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
    if (previous!==cloth || revision!==cloth.revision || progress!==cloth.progress) {
      garment.position.set(cloth.x,MAT_TOP,cloth.z)
      garment.scale.setScalar(cloth.scale)
      garment.rotation.y=cloth.yaw
      for (let i=0; i<SHIRT.vertices.length; i++) {
        const p=cloth.sampleVertex(i)
        position.setXYZ(i,p.u,p.y,p.v)
      }
      position.needsUpdate=true
      geometry.computeVertexNormals()
      previous=cloth
      revision=cloth.revision
      progress=cloth.progress
    }
    const fold=FOLDS[sim.count]
    guide.visible=Boolean(fold) && sim.status!=='failed'
    if (guide.visible) {
      const ends=guidePoints(fold)
      ends.forEach((p,i)=>guide.geometry.attributes.position.setXYZ(i,p.u,.019,p.v))
      guide.geometry.attributes.position.needsUpdate=true
      guide.computeLineDistances()
    }
  }
}

export function drawGarmentPlan(ctx,sim) {
  const cloth=sim.fabric
  ctx.fillStyle='#687b87'
  ctx.fillRect(mat.x-mat.width/2,-mat.depth/2,mat.width,mat.depth)
  const points=SHIRT.vertices.map((_,i)=>cloth.world(cloth.sampleVertex(i)))
  const triangles=[]
  for (let i=0; i<SHIRT.indices.length; i+=3) {
    const a=points[SHIRT.indices[i]], b=points[SHIRT.indices[i+1]], c=points[SHIRT.indices[i+2]]
    triangles.push({a,b,c,height:a.y+b.y+c.y})
  }
  triangles.sort((a,b)=>a.height-b.height)
  for (const {a,b,c} of triangles) {
    const normal=(b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x)
    ctx.fillStyle=normal<0?'#338a88':'#69a6a1'
    ctx.beginPath()
    ctx.moveTo(a.x,a.z)
    ctx.lineTo(b.x,b.z)
    ctx.lineTo(c.x,c.z)
    ctx.fill()
  }
  if (sim.count<FOLDS.length) {
    const ends=guidePoints(FOLDS[sim.count]).map(p=>cloth.world({...p,y:0}))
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
