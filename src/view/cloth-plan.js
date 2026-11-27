import { garmentSewing, SEWING_TINTS } from '../policy/sewing.js'

// Orthographic canvas fallback. Depth-test textured triangles so the upper
// cloth layer stays visible even when two folded panels occupy the same pixels.
const width=504,height=414
const u0=-.36,v0=-.28,spanU=.72,spanV=.59
const textures=new WeakMap()
let cached

function pixels(map) {
  if(!textures.has(map)) {
    const small=document.createElement('canvas')
    small.width=width;small.height=height
    const g=small.getContext('2d',{willReadFrequently:true})
    g.drawImage(map,0,0,width,height)
    textures.set(map,g.getImageData(0,0,width,height).data)
  }
  return textures.get(map)
}

function render(cloth,getMaps) {
  const sewn=garmentSewing(cloth),bodyCount=cloth.vertices.length,n=bodyCount+sewn.points.length
  if(cached?.cloth!==cloth) {
    const canvas=document.createElement('canvas')
    canvas.width=width;canvas.height=height
    const ctx=canvas.getContext('2d')
    const surfaces=sewn.groups.flatMap(({count,type})=>{
      const hex=SEWING_TINTS[type].slice(1)
      const tint=[0,2,4].map(k=>parseInt(hex.slice(k,k+2),16)/255)
      return Array(count/3).fill({type,tint})
    })
    const coords=cloth.topology.vertices.concat(sewn.vertices.map(p=>({u:p.s,v:p.t})))
    cached={cloth,canvas,ctx,image:ctx.createImageData(width,height),depth:new Float32Array(width*height),
      indices:cloth.topology.indices.concat(sewn.indices.map(i=>i+bodyCount)),surfaces,
      positions:new Float32Array(n*3),normals:new Float32Array(n*3),shade:new Float32Array(n),
      uv:coords.map(p=>[(p.u-u0)*width/spanU,(p.v-v0)*height/spanV])}
  }
  const c=cached
  if(c.revision===cloth.revision && c.progress===cloth.progress && c.settled===cloth.settled) return c.canvas
  Object.assign(c,{revision:cloth.revision,progress:cloth.progress,settled:cloth.settled})
  const p=c.positions,ns=c.normals,rgba=c.image.data,indices=c.indices
  ns.fill(0);rgba.fill(0);c.depth.fill(-Infinity)
  for(let i=0;i<n;i++) {
    const v=i<bodyCount?cloth.sampleVertex(i):cloth.deformPoint(sewn.points[i-bodyCount]),j=3*i
    p[j]=v.u;p[j+1]=v.y;p[j+2]=v.v
  }
  for(let i=0;i<indices.length;i+=3) {
    const a=3*indices[i],b=3*indices[i+1],d=3*indices[i+2]
    const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2]
    const xx=p[d]-p[a],yy=p[d+1]-p[a+1],zz=p[d+2]-p[a+2]
    for(const k of [a,b,d]) {
      ns[k]+=y*zz-z*yy;ns[k+1]+=z*xx-x*zz;ns[k+2]+=x*yy-y*xx
    }
  }
  const cs=Math.cos(cloth.yaw),sn=Math.sin(cloth.yaw),lx=.73*cs+.45*sn,lz=.73*sn-.45*cs
  for(let i=0;i<n;i++) {
    const j=3*i,len=Math.hypot(ns[j],ns[j+1],ns[j+2])||1
    c.shade[i]=(lx*ns[j]+.52*ns[j+1]+lz*ns[j+2])/len
    p[j]=(p[j]-u0)*width/spanU;p[j+2]=(p[j+2]-v0)*height/spanV
  }
  const front=pixels(getMaps(cloth.kind,cloth.spec,false).color)
  const back=pixels(getMaps(cloth.kind,cloth.spec,true).color)
  for(let i=0;i<indices.length;i+=3) {
    const a=indices[i],b=indices[i+1],d=indices[i+2]
    const ax=p[3*a],ay=p[3*a+2],bx=p[3*b],by=p[3*b+2],cx=p[3*d],cy=p[3*d+2]
    const area=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax)
    if(Math.abs(area)<.0001) continue
    const minX=Math.max(0,Math.floor(Math.min(ax,bx,cx))),maxX=Math.min(width-1,Math.ceil(Math.max(ax,bx,cx)))
    const minY=Math.max(0,Math.floor(Math.min(ay,by,cy))),maxY=Math.min(height-1,Math.ceil(Math.max(ay,by,cy)))
    const panel=c.surfaces[(i-cloth.topology.indices.length)/3]
    const tex=panel?(panel.type==='band'?front:back):(area<0?front:back),side=area<0?1:-1
    const ta=c.uv[a],tb=c.uv[b],td=c.uv[d]
    for(let y=minY;y<=maxY;y++) for(let x=minX;x<=maxX;x++) {
      const dx=x+.5-ax,dy=y+.5-ay
      const wb=(dx*(cy-ay)-dy*(cx-ax))/area,wd=((bx-ax)*dy-(by-ay)*dx)/area,wa=1-wb-wd
      if(Math.min(wa,wb,wd)<-1e-6) continue
      const spot=x+y*width,h=p[3*a+1]*wa+p[3*b+1]*wb+p[3*d+1]*wd
      if(h<c.depth[spot]) continue
      c.depth[spot]=h
      const tx=Math.floor(wa*ta[0]+wb*tb[0]+wd*td[0]),ty=Math.floor(wa*ta[1]+wb*tb[1]+wd*td[1])
      const src=4*(tx+ty*width),dst=4*spot
      const light=.70+.53*Math.max(0,side*(wa*c.shade[a]+wb*c.shade[b]+wd*c.shade[d]))
      for(let k=0;k<3;k++) rgba[dst+k]=(panel?.type==='label'?235:tex[src+k])*light*(panel?.tint[k]??1)
      rgba[dst+3]=255
    }
  }
  c.ctx.putImageData(c.image,0,0)
  return c.canvas
}

export function drawClothPlan(ctx,cloth,maps) {
  const image=render(cloth,maps)
  ctx.save()
  ctx.translate(cloth.x,cloth.z);ctx.rotate(-cloth.yaw);ctx.scale(cloth.scale,cloth.scale)
  ctx.shadowColor='#22323773';ctx.shadowBlur=2;ctx.shadowOffsetY=1.5
  ctx.drawImage(image,u0,v0,spanU,spanV)
  ctx.restore()
}
