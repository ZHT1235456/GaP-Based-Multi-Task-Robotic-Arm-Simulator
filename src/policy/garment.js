import { seededRandom } from './workcell.js'
import { DEFAULT_GARMENT, garmentSpec, garmentTopology } from './garment-patterns.js'
export { FOLDS, SHIRT, neckline } from './garment-patterns.js'

export const MAT_TOP = 0.012
export const PINCH_TOLERANCE = 0.008
export const FOLD_TOLERANCE = 0.012
export const LAYER_TOLERANCE = 0.026

function flatPoint(p) {
  return { u:p.u, v:p.v, y:.0016+.0009*Math.sin(44*p.u+13*p.v)*Math.cos(38*p.v) }
}

// A table-supported crease model. Distant fabric follows the pinched point
// first, while the material near the fold lags and settles into the next layer.
function turn(p, crease, progress) {
  const {axis,sign,line,layer}=crease
  const distance=sign*(p[axis]-line)
  if (distance <= 0 || progress <= 0) return p
  const creaseWidth=Math.min(distance/.008,1)
  const across=axis==='u' ? p.v : p.u
  const farFromPinch=Math.min(1,Math.abs(across-crease.gripAlong)/.30)
  const lag=Math.sin(Math.PI*progress)*(.10*Math.max(0,1-distance/.17)+.18*farFromPinch)
  const angle=Math.PI*(progress-lag)*creaseWidth
  const c=Math.cos(angle), s=Math.sin(angle)
  const height=p.y-layer
  return { ...p, [axis]:line+sign*(distance*c-height*s), y:layer+distance*s+height*c }
}

function creaseFor(spec,index,offset,previous) {
  const f=spec.folds[index]
  const grip=previous.reduce((p,crease)=>turn(p,crease,1),flatPoint(f.grip))
  return { axis:f.axis, sign:f.sign, line:f.line+offset, layer:.0035+index*spec.layerStep,
    gripAlong:f.axis==='u' ? grip.v : grip.u }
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
    this.applied=[]
    this.active=null
    this.progress=0
    this.revision=0
    this.vertices=this.topology.vertices.map(flatPoint)
  }
  localPoint(p, progress=this.progress) {
    let point=flatPoint(p)
    for (const crease of this.applied) point=turn(point,crease,1)
    return this.active ? turn(point,this.active,progress) : point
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
    this.active=creaseFor(this.spec,index,offset,this.applied)
    this.progress=0
    this.revision++
  }
  sampleVertex(index) {
    return this.active ? turn(this.vertices[index],this.active,this.progress) : this.vertices[index]
  }
  release() {
    this.vertices=this.vertices.map(p=>turn(p,this.active,this.progress))
    this.applied.push(this.active)
    this.active=null
    this.progress=0
    this.revision++
  }
  verify(index) {
    const spec=this.folds[index]
    // Evaluate released mesh vertices against independent nominal fold geometry.
    // Test the moving cloth, the stationary section and the outer envelope.
    const nominal=[]
    for (let i=0;i<=index;i++) nominal.push(creaseFor(this.spec,i,0,nominal))
    let error=0, overhang=0, highest=0
    for (let i=0; i<this.vertices.length; i++) {
      let target=flatPoint(this.topology.vertices[i])
      for (const crease of nominal) target=turn(target,crease,1)
      const actual=this.vertices[i]
      error=Math.max(error,Math.hypot(actual.u-target.u,actual.v-target.v))
      overhang=Math.max(overhang,spec.sign*(actual[spec.axis]-spec.line))
      highest=Math.max(highest,actual.y)
    }
    error*=this.scale
    overhang*=this.scale
    highest*=this.scale
    const ok=this.applied.length===index+1 && !this.active && error<=FOLD_TOLERANCE
      && overhang<=FOLD_TOLERANCE && highest<=LAYER_TOLERANCE
    return {ok,error,overhang,highest}
  }
}
