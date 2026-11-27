// Coordinates are metres on the unfolded fabric. Grips stay attached to the
// original material, while each crease and its visible span use the current mat plane.
export const DEFAULT_GARMENT='tshirt'
const mix=(a,b,t)=>a+(b-a)*t
const bodyHalfWidth=.155,underarm=-.100,hem=.252
const sideLine=.098,hemLine=.009
const sleeveTip={u:.277,v:-.153},cuffEnd={u:.242,v:-.071}
const gripU=(sleeveTip.u+cuffEnd.u)/2,gripV=(sleeveTip.v+cuffEnd.v)/2

export function neckline(u) {
  const x=Math.abs(u)
  if(x<.062) return -.248+.038*Math.cos(x/.062*Math.PI/2)
  return mix(-.248,-.222,(x-.062)/(bodyHalfWidth-.062))
}
function fold(id,title,axis,sign,line,u,v,span) {
  return {id,title,axis,sign,line,grip:{u,v},span}
}
export const FOLDS=[
  fold('left','左侧内折','u',-1,-sideLine,-gripU,gripV,[neckline(-sideLine)+.012,.248]),
  fold('right','右侧内折','u',1,sideLine,gripU,gripV,[neckline(sideLine)+.012,.248]),
  fold('hem','下摆上翻','v',1,hemLine,.018,hem,[-.097,.097]),
]
const shirtOutline=[
  [-.050,-.244],[0,-.217],[.050,-.244],[.141,-.222],[.341,-.053],[.326,.000],
  [.138,-.087],[.138,.175],[.126,.219],[.078,.238],[0,.247],
  [-.078,.238],[-.126,.219],[-.138,.175],[-.138,-.087],[-.326,.000],[-.341,-.053],[-.141,-.222],
]
const tankOutline=[
  [-.107,-.230],[-.069,-.245],[-.063,-.217],[-.054,-.194],[-.041,-.176],[-.021,-.163],[0,-.159],
  [.021,-.163],[.041,-.176],[.054,-.194],[.063,-.217],[.069,-.245],[.107,-.230],
  [.097,-.204],[.093,-.178],[.095,-.152],[.106,-.125],[.135,-.098],[.150,.232],
  [-.150,.232],[-.135,-.098],[-.106,-.125],[-.095,-.152],[-.093,-.178],[-.097,-.204],
]
const trouserOutline=[
  [-.120,-.263],[.120,-.263],[.142,-.182],[.140,-.080],[.119,.292],[.051,.292],
  [.034,.050],[0,-.027],[-.034,.050],[-.051,.292],[-.119,.292],[-.140,-.080],[-.142,-.182],
]
const skirtOutline=[
  [-.100,-.218],[.100,-.218],[.106,-.180],[.144,-.054],[.222,.186],[.218,.198],
  [.161,.213],[.082,.223],[0,.226],[-.082,.223],[-.161,.213],[-.218,.198],[-.222,.186],
  [-.144,-.054],[-.106,-.180],
]
const knee=.120,kneeEdge=mix(.140,.119,(knee+.080)/(.292+.080))

export const GARMENTS={
  tshirt:{name:'短袖 T 恤',color:'#287479',reverse:'#438784',layerStep:.0026,folds:FOLDS},
  shirt:{name:'长袖衬衫',color:'#527eaa',reverse:'#6990b3',pinchTolerance:.004,layerStep:.0019,outline:shirtOutline,folds:[
    fold('left-cuff','左袖回折','u',-1,-.212,-.3335,-.0265,[-.158,-.054]),
    fold('right-cuff','右袖回折','u',1,.212,.3335,-.0265,[-.158,-.054]),
    fold('left-panel','左衣身内折','u',-1,-.079,-.138,.11,[-.232,.229]),
    fold('right-panel','右衣身内折','u',1,.079,.138,.11,[-.232,.229]),
    fold('hem','下摆上翻','v',1,.012,0,.247,[-.078,.078]),
  ]},
  tank:{name:'无袖背心',color:'#af604e',reverse:'#b9715e',layerStep:.0023,outline:tankOutline,folds:[
    fold('side','两侧对齐','u',-1,0,-.150,.232,[-.158,.230]),
    fold('hem','下摆上翻','v',1,-.002,-.120,.232,[.001,.138]),
  ]},
  trousers:{name:'长裤',color:'#364e74',reverse:'#475e80',layerStep:.0030,outline:trouserOutline,folds:[
    fold('legs','裤腿对齐','u',-1,0,-.085,.292,[-.261,-.029]),
    fold('ankles','裤脚上折','v',1,knee,-.085,.292,[.041,kneeEdge]),
    fold('knees','膝部折向裤腰','v',1,-.059,-kneeEdge,knee,[.002,.139]),
  ]},
  skirt:{name:'A 字半裙',color:'#b68138',reverse:'#c39759',layerStep:.0022,outline:skirtOutline,folds:[
    fold('left-panel','左裙幅内折','u',-1,-.074,-.222,.186,[-.214,.220]),
    fold('right-panel','右裙幅内折','u',1,.074,.222,.186,[-.214,.220]),
    fold('hem','裙摆上折','v',1,.009,0,.226,[-.073,.073]),
  ]},
}

export function garmentSpec(kind=DEFAULT_GARMENT) {
  if(!Object.hasOwn(GARMENTS,kind)) throw Error('未知衣型')
  return GARMENTS[kind]
}

// Retain the original shirt panels so previous T-shirt trials replay identically.
function shirtTopology() {
  const vertices=[],indices=[],known=new Map()
  function index(point) {
    const key=Math.round(point.u*1e6)+','+Math.round(point.v*1e6)
    if(!known.has(key)) {known.set(key,vertices.length);vertices.push(point)}
    return known.get(key)
  }
  function triangle(a,b,c) {
    const p=vertices[a],q=vertices[b],r=vertices[c]
    const cross=(q.u-p.u)*(r.v-p.v)-(q.v-p.v)*(r.u-p.u)
    indices.push(a,cross<0?b:c,cross<0?c:b)
  }
  function panel(cols,rows,pointAt) {
    let prev=[]
    for(let j=0;j<=rows;j++) {
      const row=[]
      for(let i=0;i<=cols;i++) {
        row.push(index(pointAt(i/cols,j/rows)))
        if(j && i) {
          triangle(prev[i-1],row[i-1],row[i])
          triangle(prev[i-1],row[i],prev[i])
        }
      }
      prev=row
    }
  }
  const cuts=[-bodyHalfWidth,-sideLine,-.062,0,.062,sideLine,bodyHalfWidth]
  for(let col=1;col<cuts.length;col++) {
    const lo=cuts[col-1],hi=cuts[col],n=Math.ceil((hi-lo)/.011)
    for(const [band,rows] of [[0,12],[1,10],[2,23]]) {
      panel(n,rows,(x,y)=>{
        const u=mix(lo,hi,x),levels=[neckline(u),underarm,hemLine,hem]
        return {u,v:mix(levels[band],levels[band+1],y)}
      })
    }
  }
  for(const sign of [-1,1]) {
    panel(12,12,(out,along)=>({
      u:sign*mix(bodyHalfWidth,mix(sleeveTip.u,cuffEnd.u,along),out),
      v:mix(mix(neckline(bodyHalfWidth),underarm,along),mix(sleeveTip.v,cuffEnd.v,along),out),
    }))
  }
  return {vertices,indices}
}
export const SHIRT=shirtTopology()

function cutsFor(outline,spec,axis) {
  const coord=axis==='u'?0:1
  const levels=[...outline.map(p=>p[coord]),...spec.folds.map(f=>f.grip[axis]),
    ...spec.folds.filter(f=>f.axis===axis).map(f=>f.line)]
  const cuts=[...new Set(levels.map(x=>Math.round(x*1e7)/1e7))].sort((a,b)=>a-b)
  const result=[cuts[0]]
  for(let i=1;i<cuts.length;i++) {
    const n=Math.ceil((cuts[i]-cuts[i-1])/.010)
    for(let j=1;j<=n;j++) result.push(mix(cuts[i-1],cuts[i],j/n))
  }
  return result
}

// Clip one convex strip cell against a vertical grid line.
function clipU(poly,u,sign) {
  const out=[]
  for(let i=0;i<poly.length;i++) {
    const a=poly[(i+poly.length-1)%poly.length],b=poly[i]
    const insideA=sign*(a.u-u)>=0,insideB=sign*(b.u-u)>=0
    if(insideA!==insideB) out.push({u,v:mix(a.v,b.v,(u-a.u)/(b.u-a.u))})
    if(insideB) out.push(b)
  }
  return out
}

function cutPattern(spec) {
  const {outline}=spec,vertices=[],indices=[],known=new Map()
  const us=cutsFor(outline,spec,'u'),vs=cutsFor(outline,spec,'v')
  const edges=outline.map(([u,v],i)=>{
    const [endU,endV]=outline[(i+1)%outline.length]
    return {min:Math.min(v,endV),max:Math.max(v,endV),at:h=>mix(u,endU,(h-v)/(endV-v))}
  })
  function vertex(p) {
    const key=Math.round(p.u*1e7)+','+Math.round(p.v*1e7)
    if(!known.has(key)) {known.set(key,vertices.length);vertices.push(p)}
    return known.get(key)
  }
  // Each interval between contour levels has zero or more filled spans.
  // Pairing intersections separately leaves the neck and the leg gap open.
  for(let j=1;j<vs.length;j++) {
    const low=vs[j-1],high=vs[j],mid=(low+high)/2
    const active=edges.filter(e=>e.min<mid && e.max>mid).sort((a,b)=>a.at(mid)-b.at(mid))
    for(let k=0;k<active.length;k+=2) {
      const l=active[k],r=active[k+1]
      const strip=[{u:l.at(low),v:low},{u:l.at(high),v:high},{u:r.at(high),v:high},{u:r.at(low),v:low}]
      const min=Math.min(strip[0].u,strip[1].u),max=Math.max(strip[2].u,strip[3].u)
      for(let i=1;i<us.length;i++) {
        if(us[i]<=min || us[i-1]>=max) continue
        const poly=clipU(clipU(strip,us[i-1],1),us[i],-1)
        for(let t=2;t<poly.length;t++) {
          const [a,b,c]=[poly[0],poly[t-1],poly[t]]
          if((b.u-a.u)*(c.v-a.v)-(b.v-a.v)*(c.u-a.u)<-1e-12) indices.push(vertex(a),vertex(b),vertex(c))
        }
      }
    }
  }
  return {vertices,indices}
}

const meshes=new Map([[DEFAULT_GARMENT,SHIRT]])
export function garmentTopology(kind=DEFAULT_GARMENT) {
  if(!meshes.has(kind)) meshes.set(kind,cutPattern(garmentSpec(kind)))
  return meshes.get(kind)
}

// Exclude internal panel seams from the rim, including mismatched row spacing
// where the original T-shirt sleeves meet the torso.
const hems=new Map()
export function garmentHem(kind) {
  if(hems.has(kind)) return hems.get(kind)
  const {vertices,indices}=garmentTopology(kind),n=vertices.length
  const outline=garmentSpec(kind).outline??[
    ...Array.from({length:65},(_,i)=>{const u=-.155+.31*i/64;return [u,neckline(u)]}),
    [.277,-.153],[.242,-.071],[.155,-.1],[.155,.252],[-.155,.252],[-.155,-.1],[-.242,-.071],[-.277,-.153],
  ]
  const segments=outline.map(([x,z],i)=>{
    const [u,v]=outline[(i+1)%outline.length],dx=u-x,dz=v-z
    return {x,z,dx,dz,lengthSq:dx*dx+dz*dz}
  })
  function distance(u,v) {
    let best=Infinity
    for(const s of segments) {
      const x=u-s.x,z=v-s.z,t=Math.max(0,Math.min(1,(x*s.dx+z*s.dz)/s.lengthSq))
      best=Math.min(best,(x-t*s.dx)**2+(z-t*s.dz)**2)
    }
    return Math.sqrt(best)
  }
  const open=new Map()
  for(let i=0;i<indices.length;i+=3) for(let j=0;j<3;j++) {
    const a=indices[i+j],b=indices[i+(j+1)%3],key=Math.min(a,b)*n+Math.max(a,b)
    if(open.has(key)) open.delete(key)
    else open.set(key,[a,b])
  }
  const edges=[...open.values()].filter(([a,b])=>{
    const p=vertices[a],q=vertices[b]
    return distance((p.u+q.u)/2,(p.v+q.v)/2)<.0006
  })
  const result={edges,weight:vertices.map(p=>Math.max(0,1-distance(p.u,p.v)/.008))}
  hems.set(kind,result)
  return result
}
