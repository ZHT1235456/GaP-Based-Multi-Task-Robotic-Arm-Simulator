import { garmentSpec, neckline } from './garment-patterns.js'

const patterns=new Map(),rests=new WeakMap()
const mix=(a,b,t)=>a+(b-a)*t
export const SEWING_TINTS={facing:'#9ca7ac',binding:'#c1c9c9',collar:'#ffffff',band:'#ffffff',label:'#c8c4ad'}

function details(kind) {
  if(patterns.has(kind)) return patterns.get(kind)
  const vertices=[],indices=[],groups=[]
  function patch(type,columns,rows,sample) {
    const base=vertices.length,start=indices.length
    for(let j=0;j<=rows;j++) for(let i=0;i<=columns;i++) {
      vertices.push(sample(i/columns,j/rows))
      if(!i || !j) continue
      const d=base+j*(columns+1)+i,a=d-columns-2,b=a+1,c=d-1
      for(const tri of [[a,c,d],[a,d,b]]) {
        const [p,q,r]=tri.map(k=>vertices[k])
        const area=(q.u-p.u)*(r.v-p.v)-(q.v-p.v)*(r.u-p.u)
        if(Math.abs(area)>1e-12) indices.push(tri[0],area<0?tri[1]:tri[2],area<0?tri[2]:tri[1])
      }
    }
    groups.push({start,count:indices.length-start,type})
  }
  const upper=['tshirt','shirt','tank'].includes(kind)
  if(upper) {
    const radius=kind==='tshirt'?.062:kind==='tank'?.069:.05
    const scoop=kind==='tank'?garmentSpec(kind).outline.slice(1,12):null
    function front(u) {
      if(kind==='tshirt') return neckline(u)
      if(kind==='shirt') return -.244+.027*(1-Math.abs(u)/radius)
      const k=scoop.findIndex(([x])=>x>=u)
      if(k<=0) return scoop[0][1]
      const [x,y]=scoop[k-1],[x1,y1]=scoop[k]
      return mix(y,y1,(u-x)/(x1-x))
    }
    const rear=u=>front(radius)+(kind==='tank'?.030:kind==='shirt'?.004:.009)*(1-(u/radius)**2)
    // Sample an undecorated region on the back so the inside facing has its own grain.
    const yarn=(u,v,lift)=>({u,v,lift,s:.04+u,t:.095+v+.22})
    patch('facing',36,6,(x,t)=>{
      const u=(2*x-1)*radius
      return yarn(u,mix(rear(u),front(u)+.003,t),-.0014+.0029*(1-t)**3)
    })
    if(kind!=='shirt') patch('binding',44,5,(x,t)=>{
      const u=(2*x-1)*radius,slope=(front(Math.min(radius,u+.0004))-front(Math.max(-radius,u-.0004)))/.0008
      const d=(t-.18)*(kind==='tank'?.0065:.0075)/Math.hypot(1,slope)
      return yarn(u-d*slope,front(u)+d,.001+.0035*Math.sin(t*Math.PI))
    })
    patch('label',8,3,(x,t)=>{
      const u=mix(-.010,.010,x),v=rear(u)+.003+t*(kind==='shirt'?.008:.010)
      return yarn(u,v,.0024-.0007*t)
    })
    if(kind==='shirt') for(const sign of [-1,1]) {
      patch('collar',20,9,(x,t)=>{
        const corner=.56
        const u0=mix(.004,.059,x),v0=mix(-.216,-.244,x)
        const u1=x<corner?mix(.012,.048,x/corner):mix(.048,.081,(x-corner)/(1-corner))
        const v1=x<corner?mix(-.201,-.173,x/corner):mix(-.173,-.231,(x-corner)/(1-corner))
        const roll=.0024+.009*(1-t)+.008*Math.sin(Math.PI*t)*(.65+.35*Math.sin(Math.PI*x))
        return yarn(sign*mix(u0,u1,t),mix(v0,v1,t),roll)
      })
    }
  } else {
    const jeans=kind==='trousers'
    patch('band',28,6,(x,t)=>{
      const v=jeans?mix(-.262,-.231,t):mix(-.217,-.186,t)
      const u=(2*x-1)*(jeans?mix(.119,.127,t):mix(.099,.104,t))
      return {u,v,lift:.0006+.0033*Math.sin(t*Math.PI),s:u,t:v}
    })
  }
  const result={vertices,indices,groups}
  patterns.set(kind,result)
  return result
}

export function garmentSewing(cloth) {
  if(!rests.has(cloth)) {
    const pattern=details(cloth.kind)
    const points=pattern.vertices.map(v=>{
      const p=cloth.restPoint(v)
      return {...p,y:Math.max(.00045,p.y+v.lift)}
    })
    rests.set(cloth,{...pattern,points})
  }
  return rests.get(cloth)
}
