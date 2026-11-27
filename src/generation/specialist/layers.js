// Forward pass for the two shipped float32 checkpoints. The Windows bundle
// reads little-endian weights and needs neither PyTorch nor a model service.
export function unpack(checkpoint) {
  return Object.fromEntries(Object.entries(checkpoint.weights).map(([name,tensor])=>{
    const bytes=Uint8Array.from(atob(tensor.data),ch=>ch.charCodeAt(0))
    return [name,{shape:tensor.shape,values:new Float32Array(bytes.buffer)}]
  }))
}

export function dense(state,name,input,relu=false) {
  const {values:w,shape:[outputs,inputs]}=state[name+'.weight']
  const bias=state[name+'.bias'].values
  const result=new Float32Array(outputs)
  for(let o=0;o<outputs;o++) {
    let sum=bias[o]
    for(let i=0;i<inputs;i++) sum+=w[o*inputs+i]*input[i]
    result[o]=relu?Math.max(0,sum):sum
  }
  return result
}

// Transpose tensors in the loop indexing only. PyTorch kernels are [out,in,k].
export function convolution(state,name,sequence,length,dilation,residual) {
  const {values:w,shape:[outputs,inputs,kernel]}=state[name+'.weight']
  const bias=state[name+'.bias'].values
  const result=new Float32Array(length*outputs)
  const pad=((kernel-1)/2)*dilation
  for(let t=0;t<length;t++) for(let o=0;o<outputs;o++) {
    let sum=bias[o]
    for(let k=0;k<kernel;k++) {
      const neighbor=t-pad+dilation*k
      if(neighbor<0 || neighbor>=length) continue
      for(let i=0;i<inputs;i++) sum+=sequence[neighbor*inputs+i]*w[(o*inputs+i)*kernel+k]
    }
    result[t*outputs+o]=Math.max(0,sum)+(residual?sequence[t*inputs+o]:0)
  }
  return result
}

export function softmax(values) {
  const max=Math.max(...values)
  const exp=Array.from(values,v=>Math.exp(v-max)), total=exp.reduce((a,b)=>a+b,0)
  return exp.map(v=>v/total)
}
