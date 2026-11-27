import '@fontsource/barlow-condensed/latin-600.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import './style.css'
import './graph.css'
import './authoring.css'
import { Simulation, MODES } from './policy/simulation.js'
import { controlEdges, dataEdges } from './policy/graph.js'
import { createSeed } from './policy/workcell.js'
import { DEFAULT_GARMENT, GARMENTS } from './policy/garment-patterns.js'
import { PINCH_TOLERANCE } from './policy/garment.js'
import { COLORS, basisNames, classTable, outlineOf } from './policy/catalog.js'
import { BELT_SPEEDS, DEFAULT_LINE, lineSettings } from './policy/conveyor.js'
import { createWorkspace } from './view/workspace.js'
import { icon } from './ui/icons.js'
import { wireWindow } from './ui/window.js'
import { TASKS } from './ui/tasks.js'
import { createGraphView, escapeHtml as html, evidence, exitTitle, nodeTitle, portValues, traceItem } from './ui/graph-view.js'
import { wireAuthoring } from './ui/authoring.js'
import { extraNodes, goalText, restoreArtifact } from './generation/design.js'
import { rehearse, trialSeeds } from './generation/rehearse.js'

const $ = id => document.getElementById(id)
const padded = n => String(n).padStart(2, '0')
const clock = seconds => padded(Math.floor(seconds / 60)) + ':' + padded(Math.floor(seconds) % 60)
const seedText = n => String(n).padStart(6, '0')
const statuses = { ready: '就绪', running: '执行中', paused: '已暂停', done: '已完成', failed: '未完成', stopped: '已停止' }
const storeKey = 'gap.workbench.trials.v1'
let lineOptions={...DEFAULT_LINE}
let sortBy='shape'
let garmentKind=DEFAULT_GARMENT
let sim = new Simulation(createSeed(),'feedback','conveyor',null,null,{...lineOptions,sortBy})
let loadedArtifact=null
const modeTitle=mode=>mode==='generated'?'生成策略':MODES[mode]
let speed = 1, dirty = true, page = 'work', saved = false, toastTimer

function readRecords() {
  try {
    const list = JSON.parse(localStorage.getItem(storeKey) || '[]')
    return Array.isArray(list) ? list.filter(r => r && Number.isInteger(r.seed) && (Object.hasOwn(MODES,r.mode) || (r.mode==='generated' && r.artifact && ['sorting','conveyor'].includes(r.task)))
      && Array.isArray(r.events) && Object.hasOwn(statuses,r.status) && Object.hasOwn(TASKS,r.task ?? 'sorting'))
      .slice(0,40).map(r=>({...r,task:r.task ?? 'sorting',
        ...(r.task==='folding'?{garmentKind:Object.hasOwn(GARMENTS,r.garmentKind)?r.garmentKind:DEFAULT_GARMENT}:{})})) : []
  } catch { return [] }
}
let records = readRecords()

function taskCard([id,task]) {
  return `<button class="task-card" data-task="${id}" aria-pressed="${sim.task===id}">
    <span class="task-copy"><span class="task-meta"><i aria-hidden="true"></i>${task.family}<span>·</span>${task.quantity}</span>
      <strong>${task.title}</strong><span class="task-summary">${task.summary}</span></span>
    <span class="cover"><img src="${task.cover}" alt="${task.coverAlt}" draggable="false"></span></button>`
}

function trialTitle(trial) {
  if(trial.task==='folding') return (trial.fabric?.spec??GARMENTS[trial.garmentKind??DEFAULT_GARMENT]).name+'折叠'
  return trial.authored?.taskText??trial.artifact?.taskText??TASKS[trial.task].title
}

document.querySelector('#app').innerHTML = `
  <header class="topbar"><div class="topbar-inner">
    <div class="identity"><span class="app-mark">${icon('arm',24)}</span><span class="product-name">基于<strong>GaP</strong>的机械臂多任务模拟</span></div>
    <nav class="main-nav" aria-label="主导航">
      <button id="navWork" aria-current="page">${icon('desk',16)}工作台</button>
      <button id="navAuthor">${icon('graph',16)}任务生成</button>
      <button id="navHistory">${icon('history',16)}试验记录</button>
    </nav>
    <div class="window-actions"><span class="local"><i></i>本地仿真</span>
      <button id="windowMode">${icon('window',16)}<span>窗口模式</span></button>
      <button id="exitApp" class="exit-app" aria-label="退出应用" title="退出应用" hidden>${icon('close',16)}</button>
    </div>
  </div></header>
  <main>
    <section id="workPage">
      <h1 class="sr-only">机械臂任务工作台</h1>
      <div class="task-switcher" role="group" aria-label="选择仿真任务">${Object.entries(TASKS).map(taskCard).join('')}</div>
      <div class="loaded-task" id="loadedTask" hidden></div>
      <div class="work-grid">
        <section class="panel scene-panel" aria-label="仿真工位">
          <div class="panel-head scene-head"><h2>${icon('cube',19)}仿真工位</h2>
          <button id="taskInfo" class="info-btn" aria-label="任务与验收条件" title="任务与验收条件">${icon('info',15)}</button>
          <div class="layout-tools"><label class="seed-label" for="seed">布局种子</label>
          <div class="seed-field">${icon('seed',14)}<input id="seed" type="text" inputmode="numeric" maxlength="6"
            aria-label="布局种子" title="输入 1–999999，回车应用" autocomplete="off" spellcheck="false"></div>
          <button class="minor-btn" id="shuffle" aria-label="更换布局" title="更换布局">${icon('shuffle',16)}<span>更换布局</span></button>
          </div>
            <div class="view-choices" aria-label="视角">
              <button id="clothView" aria-pressed="false" title="近看布边和折线" hidden>${icon('scan',14)}衣片特写</button>
              <button id="iso" aria-pressed="true">${icon('layers',14)}轴测</button>
              <button id="top" aria-pressed="false">${icon('top',14)}俯视</button>
            </div><button id="focusScene" class="minor-btn" aria-label="放大工位" aria-pressed="false" title="放大工位">${icon('window',15)}<span>放大工位</span></button>
          </div>
          <div id="viewport" class="viewport">
            <div class="scene-badges"><span id="sceneStatus" class="scene-status"><i></i><span>就绪</span></span>
              <span id="liveTarget" class="target-name" hidden></span><span id="linePhase" class="line-phase" hidden></span></div>
            <div class="camera-tools"><button id="zoomIn" aria-label="放大视图" title="放大视图">${icon('plus',16)}</button>
              <button id="zoomOut" aria-label="缩小视图" title="缩小视图">${icon('minus',16)}</button>
              <button id="homeView" aria-label="复位视角" title="复位视角">${icon('target',16)}</button></div>
            <span class="orbit-hint" id="orbitHint">${icon('hand',13)}拖动旋转 · 滚轮缩放</span>
          </div>
          <div class="class-strip"><label id="basisLabel">分类依据 <select id="sortBy" aria-label="分类依据">${Object.entries(basisNames).map(([key,label])=>'<option value="'+key+'">'+label+'</option>').join('')}</select></label>
            <div id="garmentChoices" class="garment-choices" role="group" aria-label="选择衣型" hidden><span>衣型</span>
              ${Object.entries(GARMENTS).map(([kind,spec])=>'<button type="button" data-garment="'+kind+'" aria-pressed="false"><i style="background:'+spec.color+'" aria-hidden="true"></i>'+spec.name+'</button>').join('')}
            </div><div class="scene-key" id="legend" aria-label="类别与目标盒"></div></div>
          <div class="line-console" id="lineConsole" hidden>
            <div class="line-settings"><label>供料 <select id="lineRun" aria-label="供料模式"><option value="batch">单批</option><option value="continuous">连续供料</option></select></label>
            <label>带速 <select id="lineSpeed" aria-label="输送带速度">${BELT_SPEEDS.map(n=>'<option value="'+n+'">'+n+' mm/s</option>').join('')}</select></label></div>
            <div class="line-counts"><b id="lineBatch"></b><span>累计来料 <strong id="lineFed">0</strong></span><span>入盒 <strong id="linePlaced">0</strong></span><span>漏分 <strong id="lineMissed">0</strong></span></div>
          </div><div class="stage-controls"><div class="run-actions">
            <button id="run" class="primary-btn">${icon('play',15)}开始分拣</button>
            <button id="step" class="plain-btn step-btn" title="执行当前节点并暂停在下一节点">${icon('step',15)}单步</button>
            <button id="stop" class="plain-btn" disabled>${icon('retry',15)}复位</button>
          </div><label class="speed-label">仿真速度 <span class="select-wrap"><select id="speed" aria-label="仿真速度">
            <option value="1">1×</option><option value="2">2×</option><option value="4">4×</option></select>${icon('chevron',12)}</span></label></div>
        </section>
        <aside class="panel policy-panel"><div class="panel-head"><h2>${icon('graph',19)}GaP 计算图</h2>
          <span class="select-wrap mode"><select id="mode" aria-label="执行策略">
            <option value="feedback">反馈恢复</option><option value="baseline">单次抓取</option></select>${icon('chevron',12)}</span></div>
          <div class="policy-map" id="policyMap"></div>
          <div class="policy-foot"><div class="progress-label"><span id="progressName"></span><strong><b id="sorted">00</b> / <span id="total"></span></strong></div>
            <div class="progress-track" role="progressbar" aria-label="已入盒工件" aria-valuemin="0" aria-valuemax="6" aria-valuenow="0" id="progress"><i></i></div>
            <div class="metrics"><span>${icon('clock',14)}仿真用时 <b id="time">00:00</b></span><span>${icon('retry',14)}重试 <b id="retries">0</b></span></div>
          </div>
        </aside>
      </div>
      <div class="log-strip"><span class="log-title">${icon('terminal',17)}执行日志</span>
        <time id="lastTime">00:00</time><span id="lastMessage">工位就绪</span>
        <button id="logButton">查看日志${icon('next',13)}</button></div>
    </section>
    <section id="authorPage" hidden></section>
    <section id="historyPage" hidden>
      <div class="intro"><div><h1>试验记录</h1><p>回看节点反馈，在相同布局上比较抓取策略。</p></div>
        <button class="minor-btn" id="compare">${icon('chart',17)}策略对照试验</button></div>
      <div class="panel history-panel"><div class="panel-head"><h2>${icon('history',19)}本机记录</h2><span id="recordCount" class="subtle"></span></div>
        <div id="recordList"></div></div>
    </section>
  </main>
  <dialog id="dialog" aria-labelledby="dialogTitle"><div class="dialog-head"><h2 id="dialogTitle"></h2>
    <button id="closeDialog" class="icon-btn" aria-label="关闭">${icon('close',18)}</button></div>
    <div id="dialogBody"></div></dialog>
  <div id="toast" role="status" hidden></div>`

function notify(message) {
  clearTimeout(toastTimer)
  $('toast').textContent = message
  $('toast').hidden = false
  toastTimer = setTimeout(() => { $('toast').hidden = true }, 3400)
}

const view = createWorkspace($('viewport'))
if (!view.is3D) {
  $('iso').disabled = true
  $('orbitHint').textContent = '二维俯视 · WebGL 2 不可用'
}
wireWindow($('windowMode'), $('exitApp'), notify)
const renderGraph=createGraphView($('policyMap'),inspectNode,showTrace)
const authoring=wireAuthoring($('authorPage'),(artifact,seed)=>{
  loadedArtifact=artifact
  if(artifact.station==='conveyor') lineOptions=lineSettings(artifact.lineOptions)
  fresh(seed,'generated',artifact.station??'sorting',artifact)
  navigate('work')
},()=>!sim.active,notify)
loadedArtifact=authoring.latest()

function setText(id, value) {
  if ($(id).textContent !== String(value)) $(id).textContent = value
}
function setDialog(title, content) {
  setText('dialogTitle',title)
  $('dialogBody').innerHTML = content
  if (!$('dialog').open) $('dialog').showModal()
}
$('closeDialog').onclick = () => $('dialog').close()
$('taskInfo').onclick = () => {
  if(sim.authored) {
    setDialog('生成任务与验收条件','<p class="dialog-intro">'+html(sim.authored.taskText)+'</p><h3>独立验收</h3><p>'+html(goalText(sim.authored.goal,sim.task))+'。按实际落点检查目标盒、边界和占位，核对数量与优先顺序。</p>'+(sim.line?'<h3>供料方式</h3><p>'+TASKS.conveyor.model+'</p>':''))
    return
  }
  const task=TASKS[sim.task]
  if(sim.fabric) {
    const {spec,folds}=sim.fabric
    const recipe=folds.map(f=>'<li>'+html(f.title)+'</li>').join('')
    const mm=(spec.pinchTolerance??PINCH_TOLERANCE)*1000
    setDialog(trialTitle(sim),'<p class="dialog-intro">在平铺的'+spec.name+'上依次完成 '+folds.length+' 折。</p><ol class="fold-recipe">'+recipe+'</ol><h3>验收条件</h3><p>每折松爪后检查整片衣物。最大平面对位误差及越线量均须在 12 mm 内，层高上限为 26 mm。</p><h3>仿真模型</h3><p>'+task.model+'本款捏取容差为 '+mm+' mm。</p>')
    return
  }
  setDialog(task.title,`<p class="dialog-intro">${task.summary}</p><h3>验收条件</h3>
    <p class="dialog-intro">${task.criterion}。</p><h3>仿真模型</h3><p class="dialog-intro">${task.model}</p>`)
}
$('dialog').addEventListener('click', e => { if (e.target === $('dialog')) {
  const r = $('dialog').getBoundingClientRect()
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) $('dialog').close()
} })

function displayTask() {
  const task=TASKS[sim.task]
  $('basisLabel').hidden=Boolean(sim.fabric)
  $('garmentChoices').hidden=!sim.fabric
  $('legend').classList.toggle('fold-sequence',Boolean(sim.fabric))
  $('legend').setAttribute('aria-label',sim.fabric?'折叠顺序':'类别与目标盒')
  for(const button of $('garmentChoices').querySelectorAll('button')) {
    button.setAttribute('aria-pressed',String(button.dataset.garment===garmentKind))
  }
  $('sortBy').value=sim.sortBy
  $('legend').innerHTML=sim.fabric?sim.fabric.folds.map((f,i)=>'<span data-fold="'+i+'"><b>'+(i+1)+'</b>'+html(f.title)+'</span>').join(''):[...sim.goal.rules].sort((a,b)=>a.bin.localeCompare(b.bin)).map(r=>{
    const entry=classTable(sim.sortBy)[r.kind]
    const mark=sim.sortBy==='color'?'<i class="color-sample" style="background:'+COLORS[r.kind].hex+'"></i>':shapeSample(r.kind)
    return '<span title="'+entry.name+' × '+r.count+' → '+r.bin+' 盒">'+mark+entry.name+' <b>→ '+r.bin+'</b></span>'
  }).join('')
  $('clothView').hidden=sim.task!=='folding' || !view.is3D
  setText('total',padded(sim.total))
  $('loadedTask').hidden=!sim.authored
  if(sim.authored) $('loadedTask').textContent='生成任务　'+sim.authored.taskText+'　·　'+goalText(sim.authored.goal,sim.task)
  for(const id of ['sorting','conveyor']) {
    document.querySelector('[data-task="'+id+'"] .task-summary').textContent=sim.authored && sim.task===id?sim.authored.taskText:TASKS[id].summary
  }
  $('lineConsole').hidden=$('linePhase').hidden=!sim.line
  if(sim.line) {
    $('lineRun').value=lineOptions.continuous?'continuous':'batch'
    $('lineSpeed').value=String(lineOptions.speed)
  }
  $('compare').innerHTML=icon('chart',17)+(sim.authored?'生成策略复测':'策略对照试验')
  setText('progressName',task.progress)
  $('progress').setAttribute('aria-label',task.progress)
  $('progress').setAttribute('aria-valuemax',sim.total)
  for (const button of document.querySelectorAll('[data-task]')) {
    button.setAttribute('aria-pressed',String(button.dataset.task===sim.task))
  }
}

function shapeSample(kind) {
  const {outer,holes}=outlineOf(kind)
  const n=v=>(v*1000).toFixed(1)
  const path='M'+outer.map(([x,y])=>n(x)+' '+n(-y)).join('L')+'Z'+holes.map(([x,y,r])=>
    'M'+n(x-r)+' '+n(-y)+'a'+n(r)+' '+n(r)+' 0 1 0 '+n(2*r)+' 0a'+n(r)+' '+n(r)+' 0 1 0 '+n(-2*r)+' 0Z').join('')
  return '<svg class="shape-sample" viewBox="-49 -49 98 98" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="'+path+'"/></svg>'
}

function fresh(seed, mode = sim.mode, task = sim.task, artifact=loadedArtifact) {
  if(mode==='generated' && (!artifact||task!==(artifact.station??'sorting'))) mode='feedback'
  if(mode==='generated') sortBy=artifact.goal.sortBy??'classic'
  sim = new Simulation(seed, mode, task, artifact,null,{...lineOptions,sortBy,garmentKind})
  if(task!=='folding') authoring.selectStation(task,{...lineOptions,sortBy})
  displayTask()
  saved = false
  dirty = true
  $('seed').value = seedText(seed)
  syncMode()
  refresh()
}
function syncMode() {
  const select=$('mode'), opt=select.querySelector('[value=generated]')
  const matches=loadedArtifact && sim.task===(loadedArtifact.station??'sorting')
  if(matches && !opt) select.add(new Option('生成策略','generated'))
  if(!matches) opt?.remove()
  select.value=sim.mode
}
function navigate(next) {
  page = next
  $('workPage').hidden = next !== 'work'
  $('authorPage').hidden = next !== 'author'
  $('historyPage').hidden = next !== 'history'
  for (const [id,dest] of [['navWork','work'],['navAuthor','author'],['navHistory','history']]) {
    if (next === dest) $(id).setAttribute('aria-current','page')
    else $(id).removeAttribute('aria-current')
  }
  if (next === 'history') renderRecords()
  dirty = true
}
$('navWork').onclick = () => navigate('work')
$('navAuthor').onclick=()=>navigate('author')
$('navHistory').onclick = () => navigate('history')
document.querySelectorAll('[data-task]').forEach(button => { button.onclick = () => {
  if (button.dataset.task!==sim.task && !sim.active) fresh(sim.seed,sim.mode,button.dataset.task)
} })
$('garmentChoices').onclick=e=>{
  const button=e.target.closest('button[data-garment]')
  if(!button || sim.active || button.dataset.garment===garmentKind) return
  garmentKind=button.dataset.garment
  fresh(sim.seed)
}
$('run').onclick = () => {
  if (sim.status === 'running') sim.pause()
  else if (sim.status === 'paused') sim.resume()
  else {
    if (sim.status !== 'ready') fresh(sim.seed)
    sim.start()
  }
  dirty = true
  refresh()
}
$('stop').onclick = () => {
  if (sim.active) { sim.stop(); finishRecord(); dirty = true; refresh() }
  else fresh(sim.seed)
}
$('step').onclick = () => {
  sim.step()
  dirty=true
  finishRecord()
  refresh()
}
$('shuffle').onclick = () => {
  let seed = createSeed()
  if (seed === sim.seed) seed = seed % 999999 + 1
  fresh(seed)
}
$('seed').addEventListener('change', () => {
  const value = $('seed').value.trim(), n = Number(value)
  if (!/^\d{1,6}$/.test(value) || n < 1) {
    $('seed').value = seedText(sim.seed)
    notify('布局种子应为 1 到 999999 的整数')
  } else fresh(n)
})
$('seed').addEventListener('keydown', e => { if (e.key === 'Enter') $('seed').blur() })
$('mode').onchange = () => fresh(sim.seed,$('mode').value)
$('sortBy').onchange=()=>{
  sortBy=$('sortBy').value
  fresh(sim.seed,sim.authored?'feedback':sim.mode)
}
function focusScene(focused) {
  $('workPage').classList.toggle('focus-scene',focused)
  const title=focused?'还原布局':'放大工位'
  const button=$('focusScene')
  button.setAttribute('aria-pressed',String(focused))
  button.setAttribute('aria-label',title)
  button.title=title
  button.querySelector('span').textContent=title
  dirty=true
}
$('focusScene').onclick=()=>focusScene(!$('workPage').classList.contains('focus-scene'))
$('lineRun').onchange=$('lineSpeed').onchange=()=>{
  if(sim.active) return
  lineOptions=lineSettings({speed:Number($('lineSpeed').value),continuous:$('lineRun').value==='continuous'})
  fresh(sim.seed)
}
$('speed').onchange = () => { speed = Number($('speed').value) }
$('iso').onclick = () => view.setView('iso')
$('top').onclick = () => view.setView('top')
$('clothView').onclick = () => view.setView('cloth')
$('homeView').onclick = () => view.setView(view.is3D ? (sim.fabric ? 'cloth' : 'iso') : 'top')
$('zoomIn').onclick = () => view.zoom(1.18)
$('zoomOut').onclick = () => view.zoom(1/1.18)

function inspectNode(id) {
  const title=nodeTitle(sim.nodes,id), node=sim.nodes[id]
  const routeName=key=>html(nodeTitle(sim.nodes,key))
  const edges=controlEdges(sim.graph)
  if (!node) {
    const incoming=id!=='START'
    const routes=edges.filter(e=>(incoming ? e.to : e.from)===id)
    setDialog(title,`<p class="dialog-intro">${incoming?'终点的进入条件':'本次试验从此进入策略图'}。</p>
      <div class="routes">${routes.map(e=>`<div><span>${routeName(e.from)} · ${html(exitTitle(sim.task,e.exit))}</span>${icon('arrow',15)}<strong>${routeName(e.to)}</strong></div>`).join('')}</div>`)
    return
  }
  const def=sim.graph.subgraphs[sim.graph.nodes[id].ref]
  const latest=sim.trace.findLast(row=>row.from===id)
  const routes=edges.filter(e=>e.from===id)
  const wires=dataEdges(sim.graph).filter(e=>e.from===id || e.to===id)
  const liveInputs=id===sim.node && Object.keys(sim.currentInputs).length
  const call=def.nodes.call
  setDialog(title,`<p class="dialog-intro">${node.info}。</p><div class="tool-name">${icon(node.icon,18)}<code>${html(call.tool??call.script)}</code></div>
    ${call.script?'<pre class="node-source">'+html(sim.program.scripts[call.script])+'</pre>':''}
    ${wires.length ? '<h3>数据连接</h3><div class="port-schema">'+wires.map(e=>{
      const consumer=sim.graph.subgraphs[sim.graph.nodes[e.to].ref]
      return `<p>${routeName(e.from)} → ${routeName(e.to)} <code>${html(e.port)} · ${html(consumer.inputs[e.port])}</code></p>`
    }).join('')+'</div>':''}
    ${liveInputs ? '<h3>本次调用的输入</h3>'+portValues(sim.currentInputs,{},sim.nodes):''}
    ${latest?`<h3>最近一次返回 · ${latest.time.toFixed(2)} s</h3>
      <p class="sample-outcome"><code>${html(latest.exit)}</code> → ${routeName(latest.to)}<span>${evidence(latest)}</span></p>
      ${portValues(latest.inputs,latest.outputs,sim.nodes)}`:''}
    <h3>出口与去向</h3><div class="routes">${routes.map(e=>`<div><span>${html(exitTitle(sim.task,e.exit))} <code>${html(e.exit)}</code></span>
      ${icon('arrow',15)}<strong>${routeName(e.to)}</strong></div>`).join('')}</div>`)
}

function showTrace(trial) {
  const live=trial===sim
  const nodes={...TASKS[trial.task].nodes,...extraNodes}
  setDialog('执行轨迹',`<p class="trace-caption">${html(trialTitle(trial))} · #${html(seedText(trial.seed))} · ${html(modeTitle(trial.mode))}</p>
    ${trial.traceOffset?'<p class="trace-caption">显示最近的 '+trial.trace.length+' 次转移</p>':''}
    <div class="trace-list" data-offset="${trial.traceOffset??0}" ${live?'id="liveTrace"':''}>${trial.trace.map((row,i)=>traceItem(row,i+(trial.traceOffset??0),trial.task,nodes)).join('')}</div>`)
  if (live) $('dialogBody').scrollTop=$('dialogBody').scrollHeight
}

function logMarkup(events, task=sim.task) {
  if (!events.length) return '<p class="dialog-intro">工位已就绪。开始试验后，这里会按仿真时间记录每个节点的执行与反馈。</p>'
  return '<ol class="event-list">' + events.map(e => `<li class="${e.level === 'warning' ? 'warn' : ''}">
    <time>${clock(e.time)}</time><span>${html(TASKS[task].nodes[e.node]?.title || extraNodes[e.node]?.title || '试验结束')}</span><p>${html(e.message)}</p></li>`).join('') + '</ol>'
}
$('logButton').onclick = () => {
  setDialog('执行日志',logMarkup(sim.events))
  $('dialogBody').scrollTop = $('dialogBody').scrollHeight
}

function finishRecord() {
  if (saved || !['done','failed','stopped'].includes(sim.status)) return
  saved = true
  records.unshift({ date:Date.now(), task:sim.task, seed:sim.seed, mode:sim.mode,sortBy:sim.sortBy, status:sim.status, count:sim.line?.totals.placed??sim.count,
    ...(sim.fabric?{garmentKind:sim.fabric.kind}:{}),
    total:sim.total*(sim.line?.batch??1),...(sim.authored?{artifact:{version:1,taskText:sim.authored.taskText,design:sim.authored.design,station:sim.authored.station,lineOptions:sim.authored.lineOptions}}:{}),
    ...(sim.line?{lineOptions:sim.line.settings,lineStats:{...sim.line.totals,batch:sim.line.batch},traceOffset:sim.traceOffset,eventOffset:sim.eventOffset}:{}),
    time:sim.elapsed, retries:sim.retries, events:sim.events.map(e => ({ ...e })), trace:sim.trace.slice() })
  records = records.slice(0,40)
  try { localStorage.setItem(storeKey,JSON.stringify(records)) }
  catch { notify('本机存储不可用，本次试验记录保留在当前会话中') }
  if (page === 'history') renderRecords()
}
function renderRecords() {
  setText('recordCount',records.length+' 次试验')
  if (!records.length) {
    $('recordList').innerHTML = `<div class="empty-state">${icon('history',30)}<h3>还没有试验记录</h3>
      <p>完成或停止一次试验后，可以在这里查看节点日志、复现任务布局。</p>
      <button id="backWork" class="minor-btn">${icon('back',15)}回到工作台</button></div>`
    $('backWork').onclick = () => navigate('work')
    return
  }
  $('recordList').innerHTML = `<div class="table-scroll"><table><thead><tr>
    <th>试验时间</th><th>任务</th><th>布局种子</th><th>策略</th><th>结果</th><th>进度</th><th>用时</th><th>重试</th><th>操作</th>
    </tr></thead><tbody>${records.map((r,i) => `<tr>
      <td>${html(new Date(r.date).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}))}</td>
      <td class="trial-task" title="${html(trialTitle(r))}">${html(trialTitle(r))}${r.task!=='folding'?' · '+html(basisNames[r.sortBy??'classic']):''}${r.lineStats?'<small class="trial-line">'+html(r.lineOptions.speed)+' mm/s · 第 '+html(r.lineStats.batch)+' 批 · 漏分 '+html(r.lineStats.missed)+'</small>':''}</td><td class="mono">#${html(seedText(r.seed))}</td><td>${modeTitle(r.mode)}</td><td><span class="result ${html(r.status)}">${statuses[r.status]}</span></td>
      <td>${html(r.count)}/${html(r.total??TASKS[r.task].total)} ${TASKS[r.task].unit}</td><td class="mono">${clock(r.time)}</td><td class="mono">${html(r.retries)}</td><td class="row-actions">
      ${Array.isArray(r.trace) && r.trace.length ? '<button data-trace="'+i+'">轨迹</button>':''}<button data-log="${i}">日志</button><button data-replay="${i}" ${sim.active ? 'disabled title="停止当前试验后可复现"' : ''}>复现</button></td></tr>`).join('')}</tbody></table></div>`
  $('recordList').querySelectorAll('[data-trace]').forEach(b=>{b.onclick=()=>showTrace(records[Number(b.dataset.trace)])})
  $('recordList').querySelectorAll('[data-log]').forEach(b => { b.onclick = () => {
    const r=records[Number(b.dataset.log)]
    setDialog(trialTitle(r)+' · #'+seedText(r.seed),logMarkup(r.events,r.task))
  } })
  $('recordList').querySelectorAll('[data-replay]').forEach(b => { b.onclick = () => {
    const r=records[Number(b.dataset.replay)]
    if(r.mode==='generated') {
      try{loadedArtifact=restoreArtifact(r.artifact)}catch(e){notify('无法复现：'+e.message);return}
    }
    if(r.task==='conveyor') lineOptions=lineSettings(r.lineOptions)
    if(r.task==='folding') garmentKind=r.garmentKind
    else sortBy=r.sortBy??'classic'
    fresh(r.seed,r.mode,r.task)
    navigate('work')
  } })
}

function comparePolicies() {
  if(sim.authored) {
    const result=rehearse(sim.authored,trialSeeds(sim.seed).test,null,lineOptions)
    setDialog('生成策略复测',`<p class="dialog-intro">${html(sim.authored.taskText)}</p><h3>独立布局实测</h3>
      <p class="model-note">${result.wins} / ${result.total} 个布局完成，${result.placed} / ${result.target} 件工件通过入盒复核。平均每个布局用时 ${result.seconds.toFixed(2)} 秒。</p>
      <details class="seed-details"><summary>布局种子</summary><p>${result.seeds.join('，')}</p></details>`)
    return
  }
  const task=TASKS[sim.task]
  const trials = 32, first = sim.seed, last = (first + trials - 2) % 999999 + 1
  const rows = Object.keys(MODES).map(mode => {
    let wins = 0, retries = 0, placed = 0
    for (let i=0; i<trials; i++) {
      const trial = new Simulation((first+i-1)%999999+1, mode, sim.task,null,null,{...lineOptions,sortBy,garmentKind,continuous:false})
      trial.start()
      trial.tick(300)
      if (trial.status === 'done') wins++
      placed += trial.count
      retries += trial.retries
    }
    return { mode, wins, retries, placed }
  })
  const best = [...rows].sort((a,b) => b.wins-a.wins || b.placed-a.placed || a.retries-b.retries)[0]
  setDialog('策略对照试验',`<p class="dialog-intro">${html(trialTitle(sim))}，两种策略各运行同样的 ${trials} 个布局。${task.criterion}才算完成。</p>
    <div class="seed-range">${icon('seed',14)}${seedText(first)} – ${seedText(last)}</div>
    <table class="compare-table"><thead><tr><th>策略</th><th>完成布局</th><th>${task.progress}</th><th>重试</th></tr></thead><tbody>
    ${rows.map(r => `<tr><td>${MODES[r.mode]}</td><td><b>${r.wins}</b> / ${trials}</td><td>${r.placed} / ${trials*sim.total}</td><td>${r.retries}</td></tr>`).join('')}
    </tbody></table><p class="model-note">${task.model}</p>
    <button class="primary-btn" id="usePolicy" ${sim.active?'disabled':''}>${icon('check',15)}采用${MODES[best.mode]}策略</button>
    ${sim.active?'<p class="model-note">当前试验结束后可切换策略。</p>':''}`)
  $('usePolicy').onclick = () => {
    fresh(first,best.mode)
    $('dialog').close()
    navigate('work')
  }
}
$('compare').onclick = comparePolicies

const runLabels = { ready:['play','开始'], running:['pause','暂停'], paused:['play','继续'],
  done:['retry','再次'], failed:['retry','再次'], stopped:['retry','再次'] }
let lastLogKey = ''
function refresh() {
  const status = sim.status
  const task=TASKS[sim.task], actionKey=sim.task+'-'+status
  if ($('run').dataset.status !== actionKey) {
    $('run').dataset.status = actionKey
    $('run').innerHTML = icon(runLabels[status][0],15)+runLabels[status][1]+(status==='running'?'':task.action)
    $('stop').innerHTML = sim.active ? icon('stop',12)+'停止' : icon('retry',15)+'复位'
  }
  $('stop').disabled = status === 'ready'
  $('step').disabled = status!=='ready' && status!=='paused'
  for (const id of ['seed','shuffle','mode','sortBy','lineSpeed','lineRun']) $(id).disabled = sim.active
  for (const button of document.querySelectorAll('[data-task]')) {
    const locked=sim.active && button.dataset.task!==sim.task
    button.disabled=locked
    button.title=locked ? '停止当前试验后可切换任务' : TASKS[button.dataset.task].title
  }
  $('sceneStatus').className = 'scene-status state-'+status
  $('sceneStatus').lastElementChild.textContent = statuses[status]
  $('liveTarget').hidden = !sim.active || !sim.target
  if (sim.target) setText('liveTarget',sim.targetLabel)
  if(sim.line) {
    const line=sim.line,totals=line.totals
    setText('lineBatch','第 '+line.batch+' 批')
    setText('lineFed',totals.fed)
    setText('linePlaced',totals.placed)
    setText('lineMissed',totals.missed)
    const phase=status==='running' ? (sim.node==='exchange'?(line.settings.continuous?'整批换盒':'批末复核'):line.atSensor||line.held?'到位停带':line.remainingTravel()>0?'输送中':'等待批末复核') : statuses[status]
    setText('linePhase',phase==='就绪'?'上料口就绪':phase)
    $('linePhase').dataset.hold=String(phase==='到位停带')
    $('linePhase').hidden=['paused','done','failed','stopped'].includes(status)
  }
  if(sim.fabric) {
    for(const button of $('garmentChoices').querySelectorAll('button')) button.disabled=sim.active
    for(const step of $('legend').children) {
      const n=Number(step.dataset.fold)
      step.classList.toggle('verified',n<sim.count)
      if(n===sim.count) step.setAttribute('aria-current','step')
      else step.removeAttribute('aria-current')
    }
  }
  renderGraph(sim)
  setText('sorted',padded(sim.count))
  $('progress').setAttribute('aria-valuenow',sim.count)
  $('progress').firstElementChild.style.width = sim.count/sim.total*100+'%'
  setText('time',clock(sim.elapsed))
  setText('retries',sim.retries)
  const last = sim.events.at(-1)
  setText('lastTime',clock(last?.time || 0))
  setText('lastMessage',last?.message || (sim.fabric?sim.fabric.spec.name+'已平铺，第一折为'+sim.fabric.folds[0].title:sim.authored?goalText(sim.authored.goal):task.ready))
  $('lastMessage').classList.toggle('warning',last?.level==='warning')
  const key = [sim.task,sim.seed,sim.events.length,sim.eventOffset,sim.mode].join('-')
  if (key !== lastLogKey && $('dialog').open && $('dialogTitle').textContent === '执行日志') {
    const body=$('dialogBody'), atEnd=body.scrollHeight-body.scrollTop-body.clientHeight < 28
    body.innerHTML=logMarkup(sim.events)
    if (atEnd) body.scrollTop=body.scrollHeight
  }
  lastLogKey = key
  const traceList=$('liveTrace')
  if(traceList && Number(traceList.dataset.offset)!==sim.traceOffset) {
    traceList.replaceChildren()
    traceList.dataset.offset=sim.traceOffset
  }
  if ($('dialog').open && traceList && traceList.childElementCount<sim.trace.length) {
    const prior=traceList.childElementCount
    const body=$('dialogBody'), atEnd=body.scrollHeight-body.scrollTop-body.clientHeight<28
    traceList.insertAdjacentHTML('beforeend',sim.trace.slice(prior).map((row,i)=>traceItem(row,sim.traceOffset+prior+i,sim.task,sim.nodes)).join(''))
    if (atEnd) body.scrollTop=body.scrollHeight
  }
}

let previous = performance.now(), lastPaint = 0, lastView = ''
function frame(now) {
  const running = sim.status === 'running'
  sim.tick(Math.max(0,Math.min((now-previous)/1000,0.12))*speed)
  previous = now
  if (page === 'work') view.draw(sim,dirty || running)
  if (dirty || (running && (now-lastPaint>100 || !sim.active))) {
    refresh()
    lastPaint=now
  }
  if (lastView !== view.view) {
    lastView=view.view
    $('iso').setAttribute('aria-pressed',String(lastView==='iso'))
    $('top').setAttribute('aria-pressed',String(lastView==='top'))
    $('clothView').setAttribute('aria-pressed',String(lastView==='cloth'))
  }
  finishRecord()
  dirty=false
  requestAnimationFrame(frame)
}
$('seed').value = seedText(sim.seed)
displayTask()
syncMode()
refresh()
requestAnimationFrame(frame)
