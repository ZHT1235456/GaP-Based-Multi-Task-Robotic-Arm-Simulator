import { seededRandom } from './workcell.js'
import { DEFAULT_GARMENT, garmentHem, garmentSpec, garmentTopology } from './garment-patterns.js'
import { TEXTILES, relaxedPoint } from './textile.js'
import { garmentSewing } from './sewing.js'
export { FOLDS, SHIRT, neckline } from './garment-patterns.js'

export const MAT_TOP = 0.012
export const PINCH_TOLERANCE = 0.008
export const FOLD_TOLERANCE = 0.012
export const LAYER_TOLERANCE = 0.026

// Upper envelope of the stationary cloth on a 12 mm grid in the mat plane.
function supportHeight(vertices,fold,line) {
  const step=.012, size=72, half=size/2
  const grid=new Float32Array(size*size)
  for(const p of vertices) {
    if(fold.sign*(p[fold.axis]-line)>0) continue
    const x=Math.floor(p.u/step+half),z=Math.floor(p.v/step+half)
    if(x<0 || z<0 || x>=size-1 || z>=size-1) continue
    const i=x+z*size
    for(const j of [i,i+1,i+size,i+size+1]) grid[j]=Math.max(grid[j],p.y)
  }
  return (u,v)=>{
    const x=u/step+half,z=v/step+half,i=Math.floor(x),j=Math.floor(z)
    if(i<0 || j<0 || i>=size-1 || j>=size-1) return 0
    const k=i+j*size,fx=x-i,fz=z-j
    return (grid[k]*(1-fx)+grid[k+1]*fx)*(1-fz)+(grid[k+size]*(1-fx)+grid[k+size+1]*fx)*fz
  }
}

// Each cross-section bends through a circular arc. Its tangent and curvature
// respond to material flexibility and the distance along the edge from the grip.
function turn(p, crease, progress, settled=1) {
  const {axis,across,sign,line,layer,material}=crease
  const d=sign*(p[axis]-line)
  if(progress<=0 || (d<=0 && progress>=1)) return p
  const along=p[across]-crease.gripAlong
  const phase=progress>=1?0:Math.sin(Math.PI*progress)
  const tent=phase>0?.023*material.flex*phase**1.5*Math.exp(-((d/.052)**2+(along/.14)**2)):0
  if(d<=0) return {u:p.u,v:p.v,y:p.y+tent}
  const band=Math.min(1,d/.008)
  let next,side=p[across],y
  if(progress>=1 && band===1) {
    next=line-sign*d
    y=2*layer-p.y
  } else {
    const motion=phase*band
    const free=1-Math.exp(-Math.abs(along)/.10)
    const root=Math.max(0,Math.PI*progress*band-motion*material.flex*(.73+1.06*free))
    const arc=motion*material.flex*(1.58-.45*free)*Math.min(d/crease.gripDistance,1.3)
    const half=arc/2,mean=root+half,stretch=half<1e-5?1:Math.sin(half)/half
    const radius=d*stretch,tip=root+arc
    const offset=(p.y-layer)*band
    const tension=motion*material.flex*Math.min(1,d/.065)*free
    const flute=.008*tension*Math.sin(along/(.012+.24*Math.abs(d-crease.gripDistance)))
    const compressed=Math.max(-.0045,Math.min(.0045,offset))
    next=line+sign*(radius*Math.cos(mean)-(compressed+flute)*Math.sin(tip))
    y=layer+radius*Math.sin(mean)+(offset+flute)*Math.cos(tip)+(1-band)*(p.y-layer)
    side-=along*.17*tension*Math.exp(-Math.abs(along)/.21)
  }
  const u=axis==='u'?next:side,v=axis==='v'?next:side
  if(y<.041) {
    const onStack=Math.min(1,Math.max(0,-sign*(next-line)/.009))
    const floor=material.thickness*.5+onStack*(crease.support(u,v)+material.thickness*.62)
    y=Math.max(floor,y)
  }
  if(settled<1 && progress>.65) {
    const free=1-Math.exp(-Math.abs(along)/.06)
    y+=.0055*material.flex*band*free*((progress-.65)/.35)**2*(1-settled)**2
  }
  return {u,v,y:y+tent}
}

export class Garment {
  constructor(seed,kind=DEFAULT_GARMENT) {
    this.kind=kind
    this.spec=garmentSpec(kind)
    this.topology=garmentTopology(kind)
    this.folds=this.spec.folds
    const random=seededRandom(seed)
    this.x=.116+(random()-.5)*.084
    this.z=.008+(random()-.5)*.065
    this.yaw=(random()-.5)*.47
    this.scale=.92+random()*.14
    this.phase=random()*2*Math.PI
    this.material=TEXTILES[kind]
    this.applied=[]
    this.active=null
    this.progress=0
    this.settled=1
    this.revision=0
    this.rest=this.topology.vertices.map(p=>this.restPoint(p))
    this.vertices=this.rest.map(p=>({...p}))
    this.reference={creases:[],stages:[]}
  }
  restPoint(p) {
    return relaxedPoint(p,this.kind,this.phase)
  }
  crease(index,offset,previous,vertices) {
    const f=this.folds[index],line=f.line+offset
    const grip=previous.reduce((p,c)=>turn(p,c,1),this.restPoint(f.grip))
    const across=f.axis==='u'?'v':'u'
    return {axis:f.axis,across,sign:f.sign,line,layer:.0035+index*this.spec.layerStep,
      gripAlong:grip[across],gripDistance:Math.max(.018,f.sign*(grip[f.axis]-line)),
      material:this.material,support:supportHeight(vertices,f,line)}
  }
  localPoint(p, progress=this.progress) {
    return this.deformPoint(this.restPoint(p),progress)
  }
  deformPoint(point,progress=this.progress) {
    for (const crease of this.applied) point=turn(point,crease,1)
    return this.active ? turn(point,this.active,progress,this.settled) : point
  }
  world(p) {
    const c=Math.cos(this.yaw), s=Math.sin(this.yaw)
    return { x:this.x+this.scale*(c*p.u+s*p.v), y:MAT_TOP+p.y*this.scale,
      z:this.z+this.scale*(-s*p.u+c*p.v) }
  }
  pickup(fold,progress=this.progress) {
    const p=this.world(this.localPoint(fold.grip,progress))
    return {...p,y:p.y+.007,yaw:this.yaw+(fold.axis==='u' ? Math.PI/2 : 0)}
  }
  observe(fold,closeUp) {
    const point=this.pickup(fold)
    const grid=closeUp ? .002 : .022
    return {...point,x:Math.round(point.x/grid)*grid,z:Math.round(point.z/grid)*grid}
  }
  begin(index,offset) {
    this.active=this.crease(index,offset,this.applied,this.vertices)
    this.progress=0
    this.settled=0
    this.revision++
  }
  sampleVertex(index) {
    return this.active ? turn(this.vertices[index],this.active,this.progress,this.settled) : this.vertices[index]
  }
  release() {
    this.vertices=this.vertices.map(p=>turn(p,this.active,this.progress))
    this.applied.push(this.active)
    this.active=null
    this.progress=0
    this.settled=1
    this.revision++
  }
  verify(index) {
    const spec=this.folds[index]
    // Evaluate released mesh vertices against independent nominal fold geometry.
    // Test the moving cloth, the stationary section and the outer envelope.
    const {stages,creases}=this.reference
    while(stages.length<=index) {
      const points=stages.at(-1)??this.rest
      const next=this.crease(stages.length,0,creases,points)
      creases.push(next)
      stages.push(points.map(p=>turn(p,next,1)))
    }
    let error=0, overhang=0, highest=0
    const hem=garmentHem(this.kind)
    for (let i=0; i<this.vertices.length; i++) {
      const target=stages[index][i]
      const actual=this.vertices[i]
      error=Math.max(error,Math.hypot(actual.u-target.u,actual.v-target.v))
      overhang=Math.max(overhang,spec.sign*(actual[spec.axis]-spec.line))
      const half=this.material.thickness*(.5+.53*hem.weight[i])
      highest=Math.max(highest,actual.y+half)
    }
    for(const p of garmentSewing(this).points) highest=Math.max(highest,this.deformPoint(p).y)
    error*=this.scale
    overhang*=this.scale
    highest*=this.scale
    const ok=this.applied.length===index+1 && !this.active && error<=FOLD_TOLERANCE
      && overhang<=FOLD_TOLERANCE && highest<=LAYER_TOLERANCE
    return {ok,error,overhang,highest}
  }
}
