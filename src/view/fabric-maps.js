import atlasUrl from '../assets/textiles/weave-atlas.webp'
import { TEXTILES } from '../policy/textile.js'

const atlas=new Image()
atlas.src=atlasUrl
await atlas.decode().catch(()=>{})
const quadrants={jersey:[0,0],poplin:[1,0],twill:[0,1],rib:[1,1]}
const tiles=new Map()
const tileSize=256

function weaveTile(weave) {
  if(tiles.has(weave)) return tiles.get(weave)
  const n=tileSize,overlap=18,size=n+overlap
  const raw=document.createElement('canvas')
  raw.width=raw.height=size
  const ctx=raw.getContext('2d',{willReadFrequently:true})
  const [col,row]=quadrants[weave]
  if(atlas.naturalWidth) {
    const w=atlas.naturalWidth/2,h=atlas.naturalHeight/2
    ctx.drawImage(atlas,(col+.016)*w,(row+.016)*h,w*.968,h*.968,0,0,size,size)
  } else {
    ctx.fillStyle='#808080';ctx.fillRect(0,0,size,size)
  }
  const source=ctx.getImageData(0,0,size,size).data
  const sample=(x,y)=>source[4*(x+size*y)]
  const tile=new Uint8Array(n*n)
  let sum=0
  for(let y=0;y<n;y++) for(let x=0;x<n;x++) {
    // Overlap opposite edges without flipping the diagonal of a twill weave.
    const sx=Math.min(1,x/overlap),sy=Math.min(1,y/overlap)
    const a=sample(x,y)*sx+(sx<1?sample(x+n,y)*(1-sx):0)
    const b=sy<1?sample(x,y+n)*sx+(sx<1?sample(x+n,y+n)*(1-sx):0):a
    const i=x+y*n
    tile[i]=Math.round(a*sy+b*(1-sy))
    sum+=tile[i]
  }
  const result={tile,mean:sum/(n*n)}
  tiles.set(weave,result)
  return result
}

// Combine the construction relief and yarn scan in the same rest-space UVs.
// The normal map follows the moving cloth and responds to the workcell light.
export function finishFabricMaps(color,sewing,kind,back) {
  const {weave,grain}=TEXTILES[kind],{tile,mean}=weaveTile(weave)
  const w=color.width,h=color.height,ctx=color.getContext('2d')
  const rgb=ctx.getImageData(0,0,w,h)
  const relief=sewing.getContext('2d').getImageData(0,0,w,h).data
  const normal=document.createElement('canvas')
  normal.width=w;normal.height=h
  const ng=normal.getContext('2d'),normals=ng.createImageData(w,h)
  const grainStepU=.72*tileSize/(grain*w),grainStepV=.59*tileSize/(grain*h)
  const contrast=weave==='twill'?.59:weave==='rib'?.44:.36
  const xTile=Int32Array.from({length:w},(_,x)=>Math.floor(x*grainStepU)&255)
  const yTile=Int32Array.from({length:h},(_,y)=>(Math.floor(y*grainStepV)&255)*tileSize)
  for(let y=0;y<h;y++) {
    const row=yTile[y],lo=y>0?y-1:y,hi=y+1<h?y+1:y
    for(let x=0;x<w;x++) {
      const i=4*(x+y*w),left=x>0?x-1:x,right=x+1<w?x+1:x
      const t=xTile[x],height=tile[t+row]-mean
      const tone=1+contrast*height/128
      for(let c=0;c<3;c++) rgb.data[i+c]*=tone
      const dx=(tile[xTile[right]+row]-tile[xTile[left]+row])*.0031+
        (relief[4*(right+y*w)]-relief[4*(left+y*w)])*.015
      const dy=(tile[t+yTile[hi]]-tile[t+yTile[lo]])*.0031+
        (relief[4*(x+hi*w)]-relief[4*(x+lo*w)])*.015
      const k=127.5/Math.hypot(1,dx,dy)
      normals.data[i]=127.5+(back?dx:-dx)*k
      normals.data[i+1]=127.5+(back?-dy:dy)*k
      normals.data[i+2]=127.5+k
      normals.data[i+3]=255
    }
  }
  ctx.putImageData(rgb,0,0)
  ng.putImageData(normals,0,0)
  return {color,normal}
}
