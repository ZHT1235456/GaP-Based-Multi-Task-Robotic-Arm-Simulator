import { Simulation } from '../policy/simulation.js'
import { goalText, restoreArtifact } from '../generation/design.js'
import { generateTask } from '../generation/rehearse.js'
import { BELT_SPEEDS, DEFAULT_LINE } from '../policy/conveyor.js'
import { codexAvailable, modelAuthor } from '../generation/author.js'
import { diagram, escapeHtml as h, evidence } from './graph-view.js'
import { icon } from './icons.js'
import { zipSync, strToU8 } from 'fflate'

const examples=[
  '按形状分拣所有工件。',
  '先把两个红色工件放进 F 盒，再把一个蓝色工件放进 D 盒，其余工件保持原位。',
  '只把两个齿轮放入 C 盒，其他工件不要动。',
  '按颜色分拣所有工件。',
]
const providers={specialist:'分拣专用小模型',offline:'内置分拣编译器',codex:'本机 Codex',openrouter:'OpenRouter'}
const storage='gap.workbench.authoring.v1'
const $=id=>document.getElementById(id)

function loadReport(){
  try{
    const r=JSON.parse(localStorage.getItem(storage))
    if(r?.schema!==1 || !r.versions?.[r.selected]) return null
    for(const v of r.versions) v.artifact=restoreArtifact(v.artifact)
    return r
  }catch{return null}
}

export function wireAuthoring(host,apply,canApply,notify) {
  let report=loadReport(), chosen=report?.selected??0, tab='graph', busy=null
  host.innerHTML=`<div class="author-heading"><div><h1>任务生成</h1><p>为随机工件分拣生成策略，在不同布局上试跑并修订。</p></div></div>
    <div class="author-columns"><form id="authorForm" class="panel author-form"><div class="panel-head"><h2>${icon('grip',18)}分拣任务</h2></div>
      <div class="author-fields"><label for="taskText">让机械臂做什么</label><textarea id="taskText" maxlength="1200" required rows="5"></textarea>
      <div class="task-examples" aria-label="任务示例">${['六种形状','红色优先','只取齿轮','六种颜色'].map((t,i)=>'<button type="button" data-example="'+i+'">'+t+'</button>').join('')}</div>
      <p class="author-hint">整批 18 件，六种形状、六种颜色。每种形状和每种颜色各 3 件，A–F 盒各有 3 个料位。</p>
      <label for="authorStation">执行工位</label><select id="authorStation"><option value="conveyor">流水线分拣</option><option value="sorting">桌面分拣</option></select>
      <div class="author-line-options" id="authorLine"><label>带速 <select id="authorBeltSpeed">${BELT_SPEEDS.map(n=>'<option value="'+n+'">'+n+' mm/s</option>').join('')}</select></label>
        <label>载入后供料 <select id="authorRepeat"><option value="batch">单批</option><option value="continuous">连续供料</option></select></label>
        <p class="author-hint">流水线逐批试跑。指定顺序时，上料器先送入优先工件。</p></div>
      <label for="authorProvider">生成方式</label><select id="authorProvider"><option value="specialist">分拣专用小模型 · 离线</option><option value="offline">内置分拣编译器 · 离线</option><option value="codex">本机 Codex · 联网</option><option value="openrouter">OpenRouter 模型 · 联网</option></select>
      <p id="specialistHint" class="author-hint">模型从中文指令读出分拣目标，按试跑反馈推荐改图动作。每次复跑比较图的成绩，模型权重固定。</p>
      <div id="serviceFields" hidden><label for="serviceKey">OpenRouter API 密钥</label><input id="serviceKey" type="password" autocomplete="off" spellcheck="false" placeholder="仅在当前会话使用">
        <label for="serviceModel">模型 ID</label><input id="serviceModel" value="openrouter/auto" spellcheck="false"></div>
      <label for="authorSeed">试验种子</label><input id="authorSeed" type="number" min="1" max="999999" required value="1">
      <p class="author-hint">20 个布局用于修订，另取 16 个布局做最终验证。种子相同即可复现实验。</p>
      <div class="author-actions"><button class="primary-btn" id="generate" type="submit">${icon('graph',15)}生成并试跑</button><button type="button" class="plain-btn" id="cancelGeneration" hidden>取消</button></div>
      <p id="generationStatus" class="generation-status" role="status" aria-live="polite"></p></div></form>
      <section class="panel author-output"><div class="panel-head"><h2>${icon('graph',18)}生成结果</h2><div class="result-actions"><button class="plain-btn" id="exportVersion" hidden>导出策略</button><button class="minor-btn" id="applyVersion" hidden>载入工位</button></div></div>
      <div id="authorResult"></div></section></div>`
  $('taskText').value=report?.taskText??examples[0]
  $('authorSeed').value=report?.seed??1
  let defaultBasis='shape'
  function selectStation(station,options=DEFAULT_LINE) {
    if(options?.sortBy) defaultBasis=options.sortBy
    $('authorStation').value=station
    $('authorLine').hidden=station!=='conveyor'
    $('authorBeltSpeed').value=String(options?.speed??DEFAULT_LINE.speed)
    $('authorRepeat').value=options?.continuous?'continuous':'batch'
  }
  const previous=report?.versions?.[chosen]?.artifact
  selectStation(previous?(previous.station??'sorting'):'conveyor',previous?.lineOptions)
  $('authorStation').onchange=()=>{$('authorLine').hidden=$('authorStation').value!=='conveyor'}
  const setStatus=(message,err=false)=>{
    $('generationStatus').textContent=message
    $('generationStatus').classList.toggle('error',err)
  }
  const setBusy=active=>{
    for(const el of host.querySelectorAll('form input,form textarea,form select,[data-example],#generate')) el.disabled=active
    $('cancelGeneration').hidden=!active
    $('applyVersion').disabled=active
    $('authorForm').setAttribute('aria-busy',String(active))
  }
  $('authorProvider').onchange=()=>{
    $('serviceFields').hidden=$('authorProvider').value!=='openrouter'
    $('specialistHint').hidden=$('authorProvider').value!=='specialist'
  }
  codexAvailable().then(available=>{
    const choice=$('authorProvider').querySelector('[value=codex]')
    choice.disabled=!available
    if(!available) choice.textContent='本机 Codex · 未安装'
  })
  host.querySelectorAll('[data-example]').forEach(b=>b.onclick=()=>{$('taskText').value=examples[Number(b.dataset.example)];$('taskText').focus()})

  function artifactView() {
    const v=report.versions[chosen], a=v.artifact
    const buttons=[['graph','计算图'],...Object.keys(a.scripts).map(path=>[path,path.split('/').at(-1)]),['json','workflow.json']]
    if(!buttons.some(([key])=>key===tab)) tab='graph'
    $('artifactViews').innerHTML=buttons.map(([key,label])=>'<button type="button" data-file="'+key+'" aria-pressed="'+(key===tab)+'">'+h(label)+'</button>').join('')
    const display=$('artifactContent')
    display.className=tab==='graph'?'artifact-map map-stage':'source-pane'
    if(tab==='graph') display.innerHTML=diagram(new Simulation(report.seed,'generated',a.station??'sorting',a),'control',false,'preview-')
    else {
      const pre=document.createElement('pre')
      pre.textContent=tab==='json'?JSON.stringify(a.graph,null,2):a.scripts[tab]
      display.replaceChildren(pre)
    }
    $('artifactViews').querySelectorAll('button').forEach(b=>b.onclick=()=>{tab=b.dataset.file;artifactView()})
    const inspect=e=>{
      const id=e.target.closest('[data-node]')?.dataset.node
      if(!id) return
      const call=a.graph.subgraphs[a.graph.nodes[id]?.ref]?.nodes.call
      tab=call?.script??'json'
      artifactView()
    }
    display.onclick=inspect
    display.onkeydown=e=>{if((e.key==='Enter'||e.key===' ') && e.target.closest('[data-node]')) {e.preventDefault();inspect(e)}}
  }

  function render() {
    $('applyVersion').hidden=!report
    $('exportVersion').hidden=!report
    if(!report) {
      $('authorResult').innerHTML='<div class="empty-state">'+icon('route',30)+'<h3>等待第一项任务</h3><p>输入分拣要求后，这里会显示生成的计算图、Python 代码和实测结果。</p></div>'
      return
    }
    const v=report.versions[chosen], a=v.artifact
    const rows=report.versions.map((row,i)=>'<tr class="'+(chosen===i?'chosen':'')+'"><td><button data-version="'+i+'" aria-pressed="'+(chosen===i)+'">G'+i+(i===report.selected?' · 选中':'')+'</button></td><td>'+row.train.wins+' / '+row.train.total+'</td><td>'+(row.test?row.test.wins+' / '+row.test.total:'—')+'</td><td>'+row.train.seconds.toFixed(2)+' s</td></tr>').join('')
    const parent=v.parent===null?v:report.versions[v.parent]
    const example=parent.train.examples[0]
    const traces=example?'<p class="feedback-evidence">'+(v.parent===null?'初始图':'修订依据 G'+v.parent)+' · 种子 #'+String(example.seed).padStart(6,'0')+' · '+h(example.target)+' · <code>'+h(example.exit)+'</code><br>'+evidence({...example,detail:example.message},true)+'</p>':''
    const diff=v.changes.length?'<ul class="change-list">'+v.changes.map(s=>'<li>'+h(s)+'</li>').join('')+'</ul>':''
    let modelDetails=''
    if(report.model) {
      const m=report.model, params=(m.textParameters+m.editParameters).toLocaleString('zh-CN')
      const ranking=parent.editRanking??v.editRanking??[]
      const scores=ranking.map(item=>h(item.label)+' '+(item.score*100).toFixed(1)+'%').join('，')
      modelDetails='<details class="seed-details model-details"><summary>本机模型推断</summary><p>指令编码器和改图网络共 '+params+
        ' 个参数。指令各项判定的最低得分为 '+(m.interpretation.minimumScore*100).toFixed(1)+'%。</p>'+
        (scores?'<p>根据 G'+(v.parent??chosen)+' 的反馈，候选动作得分为 '+scores+'。</p>':'')+
        (v.proposal?'<p>本图采用「'+h(v.proposal.label)+'」。图版本表记录了复跑成绩。</p>':'')+
        '<p>权重标识 '+h(m.textHash.slice(0,10))+' / '+h(m.editHash.slice(0,10))+'</p></details>'
    }
    $('authorResult').innerHTML=`<div class="author-report-head"><p class="author-method">${h(providers[report.provider])} · ${a.station==='conveyor'?'流水线 '+h(a.lineOptions.speed)+' mm/s':'桌面分拣'} · 种子 #${String(report.seed).padStart(6,'0')}</p>
      <h3>${h(report.taskText)}</h3><p>${h(goalText(a.goal,a.station))}</p></div>
      <div class="report-metrics"><table><thead><tr><th>图版本</th><th>训练完成</th><th>独立验证</th><th title="每次试跑从启动到完成或终止的平均仿真时长">训练均时</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="author-report-body"><div class="report-notes"><div class="report-version"><strong>G${chosen} · ${chosen===0?'初始图':'修订图'}</strong>
      <span>${v.train.placed} / ${v.train.target} 件通过训练集入盒复核</span></div><p class="revision-reason">${h(a.design.reason)}</p>
      ${traces}${diff}${modelDetails}${report.warnings.map(s=>'<p class="author-warning">'+h(s)+'</p>').join('')}
      <details class="seed-details"><summary>复现实验布局</summary><p>训练 · ${v.train.seeds.join('，')}</p><p>独立验证 · ${report.versions[0].test.seeds.join('，')}</p></details></div>
      <div class="report-files"><div class="artifact-tabs" id="artifactViews" aria-label="生成文件"></div><div id="artifactContent"></div></div></div>`
    $('authorResult').querySelectorAll('[data-version]').forEach(b=>b.onclick=()=>{chosen=Number(b.dataset.version);render()})
    artifactView()
  }
  $('authorForm').onsubmit=async e=>{
    e.preventDefault()
    if(busy) return
    const provider=$('authorProvider').value, controller=new AbortController()
    busy=controller
    setBusy(true)
    try {
      const result=await generateTask({taskText:$('taskText').value,seed:Number($('authorSeed').value),provider,station:$('authorStation').value,sortBy:defaultBasis,
        lineOptions:{speed:Number($('authorBeltSpeed').value),continuous:$('authorRepeat').value==='continuous'},
        author:['codex','openrouter'].includes(provider)?modelAuthor(provider,{key:$('serviceKey').value,model:$('serviceModel').value}):undefined,signal:controller.signal,
        onProgress:msg=>setStatus(msg+'…')})
      controller.signal.throwIfAborted()
      report=result
      chosen=result.selected
      const selected=result.versions[chosen].artifact
      selectStation(selected.station??'sorting',selected.lineOptions)
      tab='graph'
      render()
      setStatus(result.warnings.length?'已保留可用版本，修订反馈见右侧。':'已完成试跑与独立验证。')
      try{localStorage.setItem(storage,JSON.stringify(report))}catch{notify('存储空间不足，结果仍可在本次会话中运行')}
    }catch(err){
      const message=controller.signal.aborted?'已取消生成。':String(err.message??err)
      setStatus(message+(report?' 右侧保留上一次生成结果。':''),!controller.signal.aborted)
    }
    finally{busy=null;setBusy(false)}
  }
  $('cancelGeneration').onclick=()=>busy?.abort()
  $('exportVersion').onclick=()=>{
    const v=report.versions[chosen],a=v.artifact
    const files={'workflow.json':strToU8(JSON.stringify(a.graph,null,2)),
      'experiment.json':strToU8(JSON.stringify({task:report.taskText,seed:report.seed,provider:report.provider,
        station:a.station??'sorting',...(a.lineOptions?{lineOptions:a.lineOptions,trialMode:'single-batch'}:{}),
        version:chosen,train:v.train,test:v.test??null,changes:v.changes,...(report.model?{model:report.model,
          proposal:v.proposal??null,editRanking:report.versions[v.parent??chosen].editRanking??[]}:{} )},null,2))}
    for(const [path,source] of Object.entries(a.scripts)) files[path]=strToU8(source)
    const url=URL.createObjectURL(new Blob([zipSync(files)],{type:'application/zip'}))
    const link=document.createElement('a')
    link.href=url;link.download='GaP-分拣策略-G'+chosen+'.zip'
    document.body.append(link);link.click();link.remove()
    setTimeout(()=>URL.revokeObjectURL(url),60000)
  }
  $('applyVersion').onclick=()=>{
    if(!report || busy) return
    if(!canApply()) {notify('请先在工作台停止当前试验');return}
    apply(report.versions[chosen].artifact,report.seed)
  }
  render()
  return {latest:()=>report?.versions[report.selected].artifact??null,selectStation:(station,options)=>{
    if(!busy) selectStation(station,options)
  }}
}
