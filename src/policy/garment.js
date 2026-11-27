import { seededRandom } from './workcell.js'

export const MAT_TOP = 0.012
export const PINCH_TOLERANCE = 0.008
export const FOLD_TOLERANCE = 0.012
export const LAYER_TOLERANCE = 0.026
const bodyHalfWidth = 0.155, underarm = -0.100, hem = 0.252
const sideLine = 0.098, hemLine = 0.009
const sleeveTip = { u: 0.277, v: -0.153 }
const cuffEnd = { u: 0.242, v: -0.071 }
const gripU = (sleeveTip.u + cuffEnd.u) / 2, gripV = (sleeveTip.v + cuffEnd.v) / 2
export const FOLDS = [
  { id: 'left', title: '左侧内折', axis: 'u', sign: -1, line: -sideLine, grip: {u:-gripU,v:gripV} },
  { id: 'right', title: '右侧内折', axis: 'u', sign: 1, line: sideLine, grip: {u:gripU,v:gripV} },
  { id: 'hem', title: '下摆上翻', axis: 'v', sign: 1, line: hemLine, grip: {u:0.018,v:hem} },
]
const mix = (a,b,t) => a+(b-a)*t

export function neckline(u) {
  const x = Math.abs(u)
  if (x < .062) return -.248+.038*Math.cos(x/.062*Math.PI/2)
  return mix(-.248,-.222,(x-.062)/(bodyHalfWidth-.062))
}

// The panels share seam vertices. Rows along all three creases keep the folded
// silhouette continuous, including the sleeves and the scoop of the collar.
function shirtTopology() {
  const vertices = [], indices = [], known = new Map()
  function index(point) {
    const key = Math.round(point.u*1e6)+','+Math.round(point.v*1e6)
    if (!known.has(key)) {
      known.set(key,vertices.length)
      vertices.push(point)
    }
    return known.get(key)
  }
  function triangle(a,b,c) {
    const p=vertices[a], q=vertices[b], r=vertices[c]
    const cross=(q.u-p.u)*(r.v-p.v)-(q.v-p.v)*(r.u-p.u)
    indices.push(a, cross<0 ? b : c, cross<0 ? c : b)
  }
  function panel(cols,rows,pointAt) {
    let prev=[]
    for (let j=0; j<=rows; j++) {
      const row=[]
      for (let i=0; i<=cols; i++) {
        row.push(index(pointAt(i/cols,j/rows)))
        if (j && i) {
          triangle(prev[i-1],row[i-1],row[i])
          triangle(prev[i-1],row[i],prev[i])
        }
      }
      prev=row
    }
  }
  const cuts=[-bodyHalfWidth,-sideLine,-.062,0,.062,sideLine,bodyHalfWidth]
  for (let col=1; col<cuts.length; col++) {
    const lo=cuts[col-1], hi=cuts[col], n=Math.ceil((hi-lo)/.011)
    for (const [band,rows] of [[0,12],[1,10],[2,23]]) {
      panel(n,rows,(x,y) => {
        const u=mix(lo,hi,x)
        const levels=[neckline(u),underarm,hemLine,hem]
        return {u,v:mix(levels[band],levels[band+1],y)}
      })
    }
  }
  for (const sign of [-1,1]) {
    panel(12,12,(out,along) => ({
      u: sign*mix(bodyHalfWidth,mix(sleeveTip.u,cuffEnd.u,along),out),
      v: mix(mix(neckline(bodyHalfWidth),underarm,along),mix(sleeveTip.v,cuffEnd.v,along),out),
    }))
  }
  return {vertices,indices}
}
export const SHIRT = shirtTopology()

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

function creaseFor(index,offset) {
  const f=FOLDS[index]
  return { axis:f.axis, sign:f.sign, line:f.line+offset, layer:.0035+index*.0026,
    gripAlong:f.axis==='u' ? f.grip.v : f.grip.u }
}

export class Garment {
  constructor(seed) {
    const random=seededRandom(seed)
    this.x=.116+(random()-.5)*.084
    this.z=.008+(random()-.5)*.065
    this.yaw=(random()-.5)*.47
    this.scale=.92+random()*.14
    this.applied=[]
    this.active=null
    this.progress=0
    this.revision=0
    this.vertices=SHIRT.vertices.map(flatPoint)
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
    this.active=creaseFor(index,offset)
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
    const spec=FOLDS[index]
    // Evaluate released mesh vertices against independent nominal fold geometry.
    // Test the moving cloth, the stationary section and the outer envelope.
    const nominal=FOLDS.slice(0,index+1).map((_,i)=>creaseFor(i,0))
    let error=0, overhang=0, highest=0
    for (let i=0; i<this.vertices.length; i++) {
      let target=flatPoint(SHIRT.vertices[i])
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
