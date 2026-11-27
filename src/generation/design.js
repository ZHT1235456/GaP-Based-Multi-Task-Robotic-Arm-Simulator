import registry from '../policy/workflow.json' with {type:'json'}
import { compileScript, scriptPath, scriptSource } from './python.js'
import { conveyorGraph } from '../policy/conveyor.js'
import { BIN_IDS, COLORS, TYPES, basisNames, classTable } from '../policy/catalog.js'

export const kindNames=Object.fromEntries(Object.entries({...TYPES,...COLORS}).map(([key,item])=>[key,item.name]))
export const extraNodes={
  classify:{title:'计算目标盒',info:'运行生成的 Python 节点，按观测类别计算目标料盒',icon:'route'},
  gate:{title:'判断是否复测',info:'运行修订后的 Python 条件，决定是否近距复测',icon:'scan'},
}
export const edge=(from,exit,to)=>({from,exit,to})
const failExits=new Set(['fault','outside','unreachable','exhausted'])
const requiredExits={
  observe:['found','clear'],classify:['routed'],plan:['aligned'],grasp:['held','missed'],
  transfer:['released'],verify:['inside'],recover:['localized'],gate:['direct','refine'],
}
const baseRef=Object.fromEntries(Object.entries(registry.nodes).map(([id,n])=>[id,n.ref]))
const ref=name=>({$ref:name})

function definition(id,goal) {
  if (Object.hasOwn(scriptPath,id)) {
    const choice=id==='classify'
    const port=choice && goal.sortBy==='color'?'part_color':'part_kind'
    return {skill:choice?'choose-sort-bin':'check-grasp-pose',inputs:{[port]:'str'},
      ...(choice?{outputs:{bin_id:ref('call.bin_id')}}:{}),
      nodes:{call:{type:'script',script:scriptPath[id],inputs:{[port]:ref('in.'+port)}}},
      edges:[['START','call'],['call','END']],exit:{router_field:'outcome',success_values:requiredExits[id]},on_error:'fault'}
  }
  const sub=structuredClone(registry.subgraphs[baseRef[id]])
  if (id==='observe') sub.outputs.part_kind=ref('call.part_kind')
  if (id==='observe' && goal.sortBy) sub.outputs.part_color=ref('call.part_color')
  if (id==='transfer') {
    sub.inputs.bin_id='str'
    sub.nodes.call.inputs.bin_id=ref('in.bin_id')
  }
  return sub
}

export function goalOf(design) {
  if (!Array.isArray(design.rules) || !design.rules.length || design.rules.length>6) throw Error('分拣任务需指定一至六类工件')
  const basis=design.sortBy??(design.rules.some(r=>Object.hasOwn(COLORS,r.kind))?'color':
    design.rules.some(r=>!['flange','block'].includes(r.kind)||!['A','B'].includes(r.bin))?'shape':'classic')
  if(!Object.hasOwn(basisNames,basis)) throw Error('未知的分类依据')
  const kinds=new Set(), occupancy=Object.fromEntries(BIN_IDS.map(id=>[id,0]))
  const rules=design.rules.map(({kind,bin,count})=>{
    if (!Object.hasOwn(classTable(basis),kind) || kinds.has(kind) || basis==='classic'&&!['flange','block'].includes(kind)) throw Error('工件类别重复或与分类依据不一致')
    if (!(basis==='classic'?['A','B']:BIN_IDS).includes(bin) || !Number.isInteger(count) || count<1 || count>3) throw Error('每类有 3 件工件，请选择有效的料盒')
    if ((occupancy[bin]+=count)>3) throw Error(bin+' 盒只有 3 个不重叠料位，这项任务需要更多料位')
    kinds.add(kind)
    return {kind,bin,count}
  }).sort((a,b)=>a.kind.localeCompare(b.kind))
  if (design.priority!=='nearest' && !kinds.has(design.priority)) throw Error('分拣优先级与任务工件不一致')
  return {rules,priority:design.priority,...(basis==='classic'?{}:{sortBy:basis})}
}

export function goalText(goal,station='sorting') {
  return (goal.sortBy?basisNames[goal.sortBy]+' · ':'')+goal.rules.map(r=>kindNames[r.kind]+' × '+r.count+' → '+r.bin+' 盒').join('，')
    +' · '+(goal.priority==='nearest'?(station==='conveyor'?'按来料顺序':'就近抓取'):kindNames[goal.priority]+(station==='conveyor'?'优先供料':'优先'))
}

function checkDependencies(graph) {
  // Track inputs along each actual alternative path, including the second item
  // and recovery paths. Start a fresh observation scope on every new item.
  const entry=graph.edges.find(([from])=>from==='START')[1]
  const stack=[[entry,[]]],seen=new Set()
  while(stack.length) {
    const [id,arr]=stack.pop(), node=graph.nodes[id]
    if(node.type==='end') continue
    const incoming=id===entry?[]:arr
    const key=id+':'+incoming.join(',')
    if(seen.has(key)) continue
    seen.add(key)
    const sub=graph.subgraphs[node.ref]
    for(const name of Object.keys(sub.inputs??{})) {
      if(!incoming.includes(name)) throw Error(id+' 有一条路径缺少输入 '+name)
    }
    const available=[...new Set([...incoming,...Object.keys(sub.outputs??{})])].sort()
    for(const to of Object.values(graph.conditional_edges[id].mapping)) stack.push([to,available])
  }
  for(const id of Object.keys(graph.nodes)) {
    if(graph.nodes[id].type!=='end' && ![...seen].some(key=>key.startsWith(id+':'))) throw Error('图中有不可达节点 '+id)
  }
}

export function buildArtifact(design, taskText, station='sorting', options={}) {
  if(!['sorting','conveyor'].includes(station)) throw Error('未知的分拣工位')
  if (design.unsupported) throw Error(design.unsupported)
  const goal=goalOf(design)
  if (!Array.isArray(design.links) || design.links.length>38) throw Error('策略连线无效')
  const links=design.links.filter(e=>e.from!=='START' || e.to!=='observe')
  const ids=new Set(['observe','classify','plan','grasp','transfer','verify'])
  for(const {from,to} of links) {
    if(!Object.hasOwn(requiredExits,from) || !(Object.hasOwn(requiredExits,to)||['done','abort'].includes(to))) throw Error('图中包含工位未注册的技能 '+from+' → '+to)
    ids.add(from)
    if (Object.hasOwn(requiredExits,to)) ids.add(to)
  }
  const graph={version:3,meta:{name:'generated_workpiece_sorting',description:taskText,workcell_goal:structuredClone(goal)},nodes:{},
    edges:[['START','observe']],conditional_edges:{},subgraphs:{}}
  for(const id of ids) {
    const sub=definition(id,goal)
    if(id==='observe') sub.nodes.call.inputs=structuredClone(goal)
    graph.nodes[id]={type:'subgraph',ref:id}
    graph.subgraphs[id]=sub
    const mapping={fault:'abort'}
    for(const ex of sub.exit.success_values) if(failExits.has(ex)) mapping[ex]='abort'
    for(const e of links.filter(e=>e.from===id)) {
      if(failExits.has(e.exit) && mapping[e.exit]==='abort' && e.to==='abort') continue
      if (!sub.exit.success_values.includes(e.exit) || failExits.has(e.exit) || Object.hasOwn(mapping,e.exit)) throw Error('重复或未知的出口 '+id+'.'+e.exit)
      mapping[e.exit]=e.to
    }
    for(const ex of requiredExits[id]) if(!Object.hasOwn(mapping,ex)) throw Error('未连接 '+id+'.'+ex)
    graph.conditional_edges[id]={router_field:'exit',mapping}
  }
  graph.nodes.done={type:'end',status:'success'}
  graph.nodes.abort={type:'end',status:'failure'}
  const map=id=>graph.conditional_edges[id].mapping
  if (map('observe').clear!=='done'||map('verify').inside!=='observe'||
    links.some(e=>e.to==='done' && !(e.from==='observe' && e.exit==='clear'))) throw Error('任务结束前必须完成入盒复核和清台检查')
  // A fresh part must pass the physical steps in order. The two pure decisions
  // may be placed anywhere their required data is available.
  const main=[], next={observe:'found',classify:'routed',gate:'direct',plan:'aligned',grasp:'held',transfer:'released'}
  let cursor='observe'
  while(cursor!=='verify') {
    if(main.includes(cursor) || !Object.hasOwn(next,cursor) || !graph.nodes[cursor]) throw Error('正常分拣路径不可完成')
    main.push(cursor)
    cursor=map(cursor)[next[cursor]]
  }
  if(main.filter(id=>!['classify','gate'].includes(id)).join(' ')!=='observe plan grasp transfer' || !main.includes('classify')) throw Error('正常路径应完成感知、接近、夹持、分类放置和复核')
  if (!['recover','abort'].includes(map('grasp').missed) || (ids.has('recover') && map('recover').localized!=='plan') ||
    (ids.has('gate') && (!main.includes('gate') || map('gate').refine!=='recover' || main.indexOf('gate')>main.indexOf('plan')))) throw Error('复测路径必须回到接近节点')
  const scripts={}
  for(const [role,path] of Object.entries(scriptPath)) if(ids.has(role)) {
    scripts[path]=scriptSource(role,role==='classify'?design.bin_expr:design.gate_expr,role==='classify'&&goal.sortBy==='color'?'part_color':'part_kind')
    compileScript(role,scripts[path])
  }
  if(station==='conveyor') conveyorGraph(graph,goal,options)
  checkDependencies(graph)
  return {version:1,taskText,goal,graph,scripts,design:structuredClone(design),...(station==='conveyor'?{station,lineOptions:graph.meta.line_settings}:{})}
}

export function restoreArtifact(stored) {
  if (!stored || stored.version!==1 || typeof stored.taskText!=='string') throw Error('生成策略记录格式无效')
  return buildArtifact(stored.design,stored.taskText,stored.station??'sorting',stored.lineOptions)
}
