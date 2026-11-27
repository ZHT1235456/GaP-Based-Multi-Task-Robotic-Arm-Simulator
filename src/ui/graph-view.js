import { controlEdges, dataEdges, planarPose } from '../policy/graph.js'

const exits = {
  found:'发现工件',clear:'全部完成',fault:'执行异常',aligned:'已对准',unreachable:'不可达',
  held:'夹持成功',missed:'夹持偏差',released:'已释放',inside:'入盒合格',outside:'复核失败',
  localized:'已复测',exhausted:'重试耗尽',matched:'折形合格',misaligned:'折形超差',routed:'已选盒',direct:'可接近',refine:'需要复测',
  arrived:'到位停带',empty:'批料送完',passed:'已放行',complete:'批次合格',short:'数量不足',again:'换盒续批',
}
const fabricExits = {found:'已定位',held:'捏取成功',missed:'捏取偏差'}
const terminalTitles = {START:'入口',done:'完成',abort:'终止'}
const portNames = {target_pose:'目标位姿',grip_offset:'夹持偏移',part_kind:'工件形状',part_color:'工件颜色',bin_id:'目标料盒',part_id:'来料编号'}
export const escapeHtml = value => String(value).replace(/[&<>"']/g,c=>(
  {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]
))
export const nodeTitle = (nodes,id) => nodes[id]?.title ?? terminalTitles[id] ?? id
export const exitTitle = (task,id) => (task==='folding' && fabricExits[id]) || exits[id] || id || '启动'

const point = (x,y,w=104,h=32) => ({x,y,w,h})
// Only the positions are presentation decisions. Wires and their labels are
// taken from the same graph instance the executor uses for this trial.
const controlLayout = {
  START:point(118,17,65,22), observe:point(118,61), done:point(290,61,76,26),
  plan:point(118,122), recover:point(290,122), grasp:point(118,184),
  transfer:point(118,246), verify:point(118,307), abort:point(290,307,76,26),
}
const dataLayout = {
  observe:point(68,69),recover:point(68,139),plan:point(306,102),
  grasp:point(68,238),transfer:point(306,238),
}

function wirePath(edge,layout,kind) {
  const a=layout[edge.from], b=layout[edge.to]
  const right=a.x+a.w/2, left=b.x-b.w/2
  if(layout.feed && kind==='control') {
    if(edge.from==='exchange' && edge.to==='done') return {d:`M${a.x} ${a.y-a.h/2} V${b.y+b.h/2+2}`,x:a.x+8,y:(a.y+b.y)/2+5,anchor:'start'}
    if(edge.from==='exchange' && edge.to==='feed') return {d:`M${a.x-12} ${a.y+a.h/2} v12 H${b.x+24} V${b.y+b.h/2+2}`,x:221,y:a.y+23}
    if(edge.from==='reject' && edge.to==='feed') return {d:`M${right} ${a.y} H375 V${b.y-23} H${b.x+28} V${b.y-b.h/2-2}`,x:371,y:(a.y+b.y)/2,rotate:true}
    if(edge.from==='plan' && edge.to==='reject') return {d:`M${right-7} ${a.y+a.h/2} H218 V${b.y+5} H${left-2}`,x:221,y:b.y-5}
  }
  if (kind==='data') {
    const endY=b.y+(a.y===b.y ? 0 : Math.sign(a.y-b.y)*5)
    return {d:`M ${right} ${a.y} C 170 ${a.y} 211 ${endY} ${left-2} ${endY}`}
  }
  if (edge.to==='abort' && a.y!==b.y) {
    const lane=362, y=a.y+26, end=b.x+b.w/2+2
    return {d:`M${right-10} ${a.y+a.h/2} V${y} H${lane} V${b.y} H${end}`,
      x:a.x<200 ? 219 : 303,y:y-5}
  }
  if (a.x===b.x && b.y>a.y) {
    return {d:`M${a.x} ${a.y+a.h/2} V${b.y-b.h/2-2}`,x:a.x+9,y:(a.y+b.y)/2+4,anchor:'start'}
  }
  if (a.x===b.x) {
    const lane=26
    return {d:`M${a.x-a.w/2} ${a.y} H${lane} V${b.y} H${left-2}`,
      x:lane-6,y:(a.y+b.y)/2,rotate:true}
  }
  if (a.y===b.y) {
    const forward=a.x<b.x
    return {d:`M${forward?right:a.x-a.w/2} ${a.y} H${forward?left-2:b.x+b.w/2+2}`,x:(a.x+b.x)/2,y:a.y-6}
  }
  const endY=b.y+(a.y>b.y ? 1:-1)*(b.h/2+2)
  return {d:`M${right} ${a.y} H${b.x} V${endY}`,x:(right+b.x)/2,y:a.y-6}
}

function measurement(check) {
  const number=n=>Number.isFinite(n) ? String(Number(n.toFixed(2))) : '—'
  return escapeHtml(check.label)+' '+number(check.value)+(check.value>check.max?' > ':' ≤ ')
    +number(check.max)+' '+escapeHtml(check.unit)
}
export function evidence(row,brief=false) {
  const checks=row?.checks ?? []
  if (!checks.length) return escapeHtml(row?.detail ?? '')
  if (brief) return measurement(checks.find(c=>c.value>c.max) ?? checks[0])
  return checks.map(measurement).join(' · ')
}

function edgeGroups(sim,kind,showErrors,latest) {
  if (kind==='data') return dataEdges(sim.graph)
  const pairs=new Map()
  for (const edge of controlEdges(sim.graph)) {
    const isLatest=latest?.from===edge.from && latest?.exit===edge.exit
    if (edge.to==='abort' && !showErrors && edge.exit!=='missed' && !isLatest) continue
    if(edge.from==='plan' && edge.to==='reject' && !showErrors && !isLatest) continue
    const key=edge.from+'-'+edge.to
    if (!pairs.has(key)) pairs.set(key,{...edge,exits:[]})
    pairs.get(key).exits.push(edge.exit)
  }
  return [...pairs.values()]
}

function generatedLayout(graph) {
  const path=[], exits={observe:'found',classify:'routed',gate:'direct',plan:'aligned',grasp:'held',transfer:'released'}
  let id='observe'
  while(id!=='verify' && !path.includes(id)) {
    path.push(id)
    id=graph.conditional_edges[id].mapping[exits[id]]
  }
  path.push('verify')
  if(graph.nodes.feed) path.unshift('feed')
  const positions={START:point(118,14,62,21)}
  path.forEach((node,i)=>{positions[node]=point(118,53+i*51,105,30)})
  positions.done=point(290,53,75,26)
  positions.abort=point(290,positions.verify.y,75,26)
  positions.recover=point(290,positions.plan.y,105,30)
  if(graph.nodes.feed) {
    positions.exchange=point(290,positions.feed.y,95,28)
    positions.done=point(290,14,65,21)
    positions.reject=point(290,positions.transfer.y,100,28)
  }
  return positions
}

function generatedData(sim) {
  const rows=dataEdges(sim.graph)
  const reads=sim.trace.flatMap(r=>Object.entries(r.inputs).map(([port,p])=>({port,from:p.source,to:r.from})))
  for(const [port,p] of Object.entries(sim.currentInputs)) reads.push({port,from:p.source,to:sim.node})
  const node=(id,x,y)=>`<g class="map-node ${id===sim.node?'current':''}" data-node="${id}" role="button" tabindex="0" aria-label="${nodeTitle(sim.nodes,id)}，查看节点"><rect x="${x}" y="${y-14}" width="89" height="28" rx="5"/><text x="${x+44.5}" y="${y+5}" text-anchor="middle">${nodeTitle(sim.nodes,id)}</text></g>`
  const content=rows.map(({from,to,port},i)=>{
    const match=r=>r && r.from===from && r.to===to && r.port===port
    const state=match(reads.at(-1))?'hot':reads.some(match)?'used':'idle'
    const y=25+i*44
    return node(from,8,y)+node(to,291,y)+`<path class="wire data ${state}" data-from="${from}" data-to="${to}" data-port="${port}" d="M99 ${y+3} H287" marker-end="url(#gen-data-${state})"/><text class="wire-label data ${state}" x="193" y="${y-4}" text-anchor="middle">${portNames[port]} · ${port}</text>`
  })
  const defs=['hot','idle','used'].map(s=>`<marker id="gen-data-${s}" class="arrowhead data ${s}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 L8 4 L0 8z"/></marker>`)
  return `<svg class="policy-svg" viewBox="0 0 388 ${rows.length*44+10}" role="group" aria-label="生成策略数据流"><defs>${defs.join('')}</defs>${content.join('')}</svg>`
}

export function diagram(sim,kind,showErrors=false,markerPrefix='arrow-') {
  const isData=kind==='data'
  if((sim.program||sim.line) && isData) return generatedData(sim)
  const layout=isData ? dataLayout : (sim.program||sim.line)?generatedLayout(sim.graph):controlLayout
  const latest=sim.trace.at(-1), edges=edgeGroups(sim,kind,showErrors,latest)
  const readEvents=sim.trace.flatMap(row=>Object.entries(row.inputs).map(([port,input])=>({from:input.source,to:row.from,port})))
  const nowReading=Object.entries(sim.currentInputs).map(([port,input])=>({from:input.source,to:sim.node,port}))
  const latestRead=nowReading.at(-1) ?? readEvents.at(-1)
  const ids=new Set(edges.flatMap(edge=>[edge.from,edge.to]))
  const visits=new Map()
  for (const row of sim.trace) visits.set(row.to,(visits.get(row.to) ?? 0)+1)
  const shapes={idle:[],used:[],hot:[]}, labels=[]
  for (const edge of edges) {
    const matchRead=r=>r && r.from===edge.from && r.to===edge.to && r.port===edge.port
    const matchControl=r=>r.from===edge.from && r.to===edge.to && edge.exits.includes(r.exit)
    const active=isData ? matchRead(latestRead) : latest && matchControl(latest)
    const traversed=isData ? readEvents.some(matchRead) : sim.trace.some(matchControl)
    const tone=edge.to==='abort'||edge.to==='reject'||edge.from==='reject' ? 'failure' : edge.from==='recover'||edge.to==='recover' ? 'recovery' : isData?'data':'normal'
    const state=active?'hot':traversed?'used':'idle', marker=markerPrefix+tone+'-'+state
    const geometry=wirePath(edge,layout,kind)
    const name=isData ? edge.port : edge.exits.map(e=>exitTitle(sim.task,e)).join(' / ')
    const attr=isData ? `data-port="${edge.port}"` : `data-exits="${edge.exits.join(' ')}"`
    shapes[state].push(`<path class="wire ${tone} ${state}" data-from="${edge.from}" data-to="${edge.to}" ${attr}
      d="${geometry.d}" marker-end="url(#${marker})"><title>${escapeHtml(nodeTitle(sim.nodes,edge.from)+' → '+nodeTitle(sim.nodes,edge.to)+' · '+name)}</title></path>`)
    if (!isData && edge.exit!=='') {
      const label=active ? exitTitle(sim.task,latest.exit)
        : edge.exits.length>1 ? exitTitle(sim.task,edge.exits.find(e=>e!=='fault')||'fault')+'等' : name
      const transform=geometry.rotate ? ` transform="rotate(-90 ${geometry.x} ${geometry.y})"` : ''
      labels.push(`<text class="wire-label ${tone} ${state}" x="${geometry.x}" y="${geometry.y}" text-anchor="${geometry.anchor||'middle'}"${transform}>${escapeHtml(label)}</text>`)
    }
  }
  if (isData) {
    for (const [port,y] of [['target_pose',30],['grip_offset',205]]) {
      if (!edges.some(edge=>edge.port===port)) continue
      labels.push(`<text class="port-wire-title" x="188" y="${y}" text-anchor="middle">${portNames[port]}</text>
        <text class="port-wire-id" x="188" y="${y+15}" text-anchor="middle">${port}</text>`)
    }
  }
  const nodes=[...ids].map(id=>{
    const b=layout[id], meta=sim.graph.nodes[id], terminal=id==='START' || meta?.type==='end'
    const current=id===sim.node, visited=visits.has(id) || (id==='START' && sim.trace.length>0)
    const label=nodeTitle(sim.nodes,id)
    return `<g role="button" tabindex="0" aria-label="${escapeHtml(label+'，查看节点')}" class="map-node ${current?'current':visited?'visited':''} ${terminal?'terminal':''} ${id==='abort'?'failure':''}" data-node="${id}">
      <title>${escapeHtml(label+(visits.has(id)?' · 进入 '+visits.get(id)+' 次':''))}</title>
      <rect x="${b.x-b.w/2}" y="${b.y-b.h/2}" width="${b.w}" height="${b.h}" rx="${terminal?b.h/2:6}"/>
      <text x="${b.x}" y="${b.y+5}" text-anchor="middle">${escapeHtml(label)}</text></g>`
  })
  const markers=[]
  for (const tone of ['normal','recovery','failure','data']) for(const state of ['idle','used','hot']) {
    markers.push(`<marker id="${markerPrefix}${tone}-${state}" class="arrowhead ${tone} ${state}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5.5" markerHeight="5.5" orient="auto">
      <path d="M0 0 L8 4 L0 8 z"/></marker>`)
  }
  return `<svg class="policy-svg" viewBox="0 0 388 ${isData?275:layout.verify.y+26}" role="group" aria-label="${isData?'策略数据流图':'策略控制流图'}">
    <defs>${markers.join('')}</defs>${[...shapes.idle,...shapes.used,...shapes.hot].join('')}${labels.join('')}${nodes.join('')}</svg>`
}

export function createGraphView(host,onNode,onTrace) {
  host.innerHTML=`<div class="map-toolbar"><div class="map-tabs" role="group" aria-label="计算图视图">
    <button data-map="control" aria-pressed="true">控制流</button><button data-map="data" aria-pressed="false">数据流</button></div>
    <label class="error-edges"><input type="checkbox">异常边</label></div>
    <div class="map-stage"></div><div class="map-readout"><div><strong class="readout-title"></strong>
    <button class="trace-open">执行轨迹 <span>0</span> ›</button></div><p class="readout-route"></p><p class="readout-detail"></p></div>`
  const stage=host.querySelector('.map-stage'), checkbox=host.querySelector('input')
  let kind='control', current=null, lastState=''
  const render=sim=>{
    const state=[kind,checkbox.checked,sim.status,sim.traceOffset,sim.trace.length,sim.node].join('|')
    if (current===sim && state===lastState) return
    current=sim
    lastState=state
    host.querySelectorAll('[data-map]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.map===kind)))
    host.querySelector('.error-edges').hidden=kind!=='control'
    const focus=stage.contains(document.activeElement) ? document.activeElement.dataset.node : null
    stage.innerHTML=diagram(sim,kind,checkbox.checked)
    if (focus) stage.querySelector('[data-node="'+focus+'"]')?.focus({preventScroll:true})
    const last=sim.trace.at(-1)
    const title=host.querySelector('.readout-title'), route=host.querySelector('.readout-route'), detail=host.querySelector('.readout-detail')
    host.querySelector('.trace-open span').textContent=sim.trace.length+(sim.traceOffset??0)
    host.querySelector('.trace-open').disabled=!last
    if (kind==='control') {
      title.textContent='最近转移'
      route.textContent=last ? nodeTitle(sim.nodes,last.from)+' → '+nodeTitle(sim.nodes,last.to) : '等待从入口开始'
      detail.innerHTML=last ? '<code>'+escapeHtml(last.exit||'START')+'</code> '+(evidence(last,true)||escapeHtml(exitTitle(sim.task,last.exit)))
        : '单步执行一个节点，可观察返回值如何决定下一跳。'
    } else {
      title.textContent='最近读取'
      const prior=sim.trace.findLast(row=>Object.keys(row.inputs).length)
      const active=Object.keys(sim.currentInputs).length>0
      const [port,packet]=Object.entries(active ? sim.currentInputs : prior?.inputs ?? {})[0] ?? []
      route.textContent=packet ? nodeTitle(sim.nodes,packet.source)+' → '+nodeTitle(sim.nodes,active?sim.node:prior.from) : '等待节点读取输入'
      detail.innerHTML=packet ? '<code>'+escapeHtml(port)+'</code> '+formatValue(packet.value)
        : '虚线连接同名端口，接收节点读取最近一次发布的值。'
    }
  }
  host.querySelectorAll('[data-map]').forEach(b=>b.onclick=()=>{kind=b.dataset.map;render(current)})
  checkbox.onchange=()=>render(current)
  host.querySelector('.trace-open').onclick=()=>onTrace(current)
  stage.onclick=e=>{const node=e.target.closest('[data-node]');if(node) onNode(node.dataset.node)}
  stage.onkeydown=e=>{
    if((e.key==='Enter'||e.key===' ') && e.target.hasAttribute('data-node')) {
      e.preventDefault()
      onNode(e.target.dataset.node)
    }
  }
  return render
}

export function formatValue(value) {
  if (!value || typeof value!=='object') return escapeHtml(value)
  const v=value.position ?? value
  if (!['x','y','z'].every(k=>Number.isFinite(v[k]))) return '—'
  const xyz=['x','y','z'].map(k=>(v[k]*1000).toFixed(1)).join(', ')
  const yaw=value.rotation ? ' · 绕 Y '+(planarPose(value).yaw*180/Math.PI).toFixed(1)+'°' : ''
  return 'XYZ ('+xyz+') mm'+yaw
}

export function portValues(inputs,outputs,nodes) {
  const rows=[]
  for (const [port,packet] of Object.entries(inputs??{})) {
    rows.push(`<div><b>输入</b><code>${escapeHtml(port)}</code><span>来自 ${escapeHtml(nodeTitle(nodes,packet.source))}</span><p>${formatValue(packet.value)}</p></div>`)
  }
  for (const [port,value] of Object.entries(outputs??{})) {
    rows.push(`<div><b>输出</b><code>${escapeHtml(port)}</code><p>${formatValue(value)}</p></div>`)
  }
  return rows.length ? '<div class="port-values">'+rows.join('')+'</div>' : ''
}

export function traceItem(row, index, task, nodes) {
  const name=nodeTitle(nodes,row.from)+' → '+nodeTitle(nodes,row.to)
  const tone=row.to==='abort'?'failure':row.to==='recover'?'recovery':''
  return `<details class="trace-item ${tone}"><summary><span class="trace-index">${String(index+1).padStart(2,'0')}</span>
    <span><strong>${escapeHtml(name)}</strong><small><code>${escapeHtml(row.exit||'START')}</code> ${evidence(row,true)||escapeHtml(exitTitle(task,row.exit))}</small></span>
    <time>${Number(row.time).toFixed(2)} s</time></summary>
    <div class="trace-more">${row.target?'<p>'+escapeHtml(row.target)+'</p>':''}
    ${portValues(row.inputs,row.outputs,nodes)}${row.checks?.length?'<p>'+evidence(row)+'</p>':''}
    <p>出口 <code>${escapeHtml(row.exit||'START')}</code> → ${escapeHtml(nodeTitle(nodes,row.to))}</p></div></details>`
}
