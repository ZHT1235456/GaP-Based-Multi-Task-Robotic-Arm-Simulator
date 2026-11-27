import {edge,kindNames} from './design.js'

export const editNames=['keep','retry','scan_block','scan_flange','scan_both','fix_bins']
export const editLabels={
  keep:'保留现图',retry:'抓偏后复测',scan_block:'定位块预先复测',
  scan_flange:'圆法兰预先复测',scan_both:'两类工件预先复测',fix_bins:'校正目标盒代码',
}

export function binExpression(goal) {
  if(goal.sortBy) {
    const port=goal.sortBy==='color'?'part_color':'part_kind'
    return goal.rules.slice(0,-1).reduceRight((tail,r)=>JSON.stringify(r.bin)+' if '+port+' == '+JSON.stringify(r.kind)+' else '+tail,JSON.stringify(goal.rules.at(-1).bin))
  }
  const bins=Object.fromEntries(goal.rules.map(r=>[r.kind,r.bin]))
  const target=bins.flange??bins.block
  if (!bins.flange || !bins.block || bins.block===target) return JSON.stringify(target)
  return JSON.stringify(target)+' if part_kind == "flange" else '+JSON.stringify(bins.block)
}

export function draftForGoal(goal,retry=false) {
  const links=[edge('observe','found','classify'),edge('observe','clear','done'),edge('classify','routed','plan'),
    edge('plan','aligned','grasp'),edge('grasp','held','transfer'),edge('grasp','missed',retry?'recover':'abort'),
    edge('transfer','released','verify'),edge('verify','inside','observe')]
  if(retry) links.push(edge('recover','localized','plan'))
  return {...goal,links,unsupported:'',bin_expr:binExpression(goal),gate_expr:'',reason:'按任务中的类别、料盒和数量生成分拣程序'}
}

export function editDesign(design,action) {
  if(!editNames.includes(action)) throw Error('未知的分拣图修改')
  const next=structuredClone(design)
  if(action==='keep') return next
  if(action==='fix_bins') {
    next.bin_expr=binExpression(design)
    next.reason='入盒实测与任务目标不符，修正目标盒代码'
    return next
  }
  next.links.find(e=>e.from==='grasp' && e.exit==='missed').to='recover'
  if(!next.links.some(e=>e.from==='recover')) next.links.push(edge('recover','localized','plan'))
  const intoGate=next.links.find(e=>e.to==='gate')
  if(action==='retry') {
    if(intoGate) {
      intoGate.to='plan'
      next.links=next.links.filter(e=>e.from!=='gate')
      next.gate_expr=''
    }
    next.reason='夹持偏差超限时近距定位，然后重新接近'
    return next
  }
  if(!intoGate) {
    const intoPlan=next.links.find(e=>e.to==='plan' && e.from!=='recover')
    intoPlan.to='gate'
    next.links.push(edge('gate','direct','plan'),edge('gate','refine','recover'))
  }
  const kind=action.slice(5)
  next.gate_expr=kind==='both'?'"refine"':'"refine" if part_kind == '+JSON.stringify(kind)+' else "direct"'
  if(design.sortBy && kind!=='both') {
    const test='(part_kind == "block" or part_kind == "triangle")'
    next.gate_expr='"refine" if '+(kind==='block'?'':'not ')+test+' else "direct"'
  }
  next.reason='在接近'+(design.sortBy?{block:'有方向要求的工件',flange:'其余形状工件',both:'全部工件'}[kind]:kindNames[kind]??'两类工件')+'前近距复测，夹持失败时保留重试分支'
  return next
}
