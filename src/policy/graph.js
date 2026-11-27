// These workflows have one tool per subgraph; its named output can be bound
// by a later subgraph even after control has followed a recovery edge.
export function resolveBindings(bindings = {}, scope) {
  return Object.fromEntries(Object.entries(bindings).map(([name, binding]) => {
    if (!binding || typeof binding !== 'object' || !Object.hasOwn(binding, '$ref')) return [name,binding]
    let value=scope
    for (const field of binding.$ref.split('.')) {
      if (value == null || !Object.hasOwn(value,field)) throw Error('缺少数据 '+binding.$ref)
      value=value[field]
    }
    return [name,value]
  }))
}

export function toSe3({x,y,z,yaw}) {
  return {position:{x,y,z},rotation:{w:Math.cos(yaw/2),x:0,y:Math.sin(yaw/2),z:0}}
}

export function planarPose({position,rotation}) {
  return {...position,yaw:2*Math.atan2(rotation.y,rotation.w)}
}

export function acceptsPort(type,value) {
  if (type==='str') return typeof value==='string'
  const vector=v=>v && ['x','y','z'].every(k=>Number.isFinite(v[k]))
  if (type==='Vec3') return Boolean(vector(value))
  if (type!=='Se3Pose' || !vector(value?.position) || !vector(value?.rotation)) return false
  const q=value.rotation
  return Math.abs(Math.hypot(q.w,q.x,q.y,q.z)-1)<1e-6
}

export function controlEdges(graph) {
  const edges=graph.edges.map(([from,to])=>({from,to,exit:''}))
  for (const [from,route] of Object.entries(graph.conditional_edges)) {
    for (const [exit,to] of Object.entries(route.mapping)) edges.push({from,to,exit})
  }
  return edges
}

export function dataEdges(graph) {
  const skills=Object.entries(graph.nodes)
    .filter(([,node])=>node.type==='subgraph')
    .map(([id,node])=>[id,graph.subgraphs[node.ref]])
  const edges=[]
  for (const [to,reader] of skills) {
    for (const port of Object.keys(reader.inputs ?? {})) {
      for (const [from,writer] of skills) {
        if (Object.hasOwn(writer.outputs ?? {},port)) edges.push({from,to,port})
      }
    }
  }
  return edges
}
