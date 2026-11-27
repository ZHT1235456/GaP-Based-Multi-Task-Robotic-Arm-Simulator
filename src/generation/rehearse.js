import { Simulation } from '../policy/simulation.js'
import { fitsBin, makeLayout, seededRandom } from '../policy/workcell.js'
import { buildArtifact } from './design.js'
import { firstDesign, revisions } from './offline.js'
import { lineRequest } from '../policy/conveyor.js'
import { classOf } from '../policy/catalog.js'
import { catalogBasis, readCatalog } from './catalog-language.js'

export function trialSeeds(seed,trainCount=20,testCount=16) {
  const rand=seededRandom(seed), all=new Set([seed])
  while(all.size<trainCount+testCount) all.add(1+Math.floor(rand()*999999))
  const list=[...all]
  return {train:list.slice(0,trainCount),test:list.slice(trainCount)}
}

function inspectResult(sim) {
  const goal=sim.authored.goal
  const initial=sim.line?null:makeLayout(sim.seed,sim.sortBy)
  let placed=0,valid=true
  for(const rule of goal.rules) {
    const actual=sim.parts.filter(p=>p.sorted && classOf(p,goal)===rule.kind && fitsBin(p,sim.parts,rule.bin))
    if(actual.length!==rule.count) valid=false
    placed+=Math.min(rule.count,actual.length)
  }
  for(const [i,p] of sim.parts.entries()) {
    if(initial && !p.sorted && ['x','y','z','yaw'].some(k=>Math.abs(p[k]-initial[i][k])>1e-7)) valid=false
    if(p.sorted && !goal.rules.some(r=>r.kind===classOf(p,goal))) valid=false
  }
  if(goal.priority!=='nearest') {
    const first=goal.rules.find(r=>r.kind===goal.priority)
    if(sim.trace.filter(r=>r.from==='verify' && r.exit==='inside').slice(0,first.count).some(r=>(goal.sortBy==='color'?r.color:r.kind)!==first.kind)) valid=false
  }
  return {placed,ok:sim.status==='done' && valid}
}

export function rehearse(artifact,seeds,sensor=null,options={}) {
  const result={seeds:[...seeds],total:seeds.length,target:0,wins:0,placed:0,seconds:0,retries:0,proactiveScans:0,exits:{},missedKinds:{},attemptsByKind:{},requestedByKind:{},examples:[]}
  for(const seed of seeds) {
    const s=new Simulation(seed,'generated',artifact.station??'sorting',artifact,sensor,{...options,continuous:false})
    s.start()
    s.tick(Math.max(240,s.total*25))
    for(const rule of artifact.goal.rules) {
      const pool=s.parts.filter(p=>classOf(p,s.goal)===rule.kind)
      for(const p of pool) result.requestedByKind[p.type]=(result.requestedByKind[p.type]??0)+rule.count/pool.length
    }
    const {ok,placed}=inspectResult(s)
    result.wins+=Number(ok)
    result.placed+=placed
    result.target+=s.total
    result.seconds+=s.elapsed
    result.retries+=s.retries
    result.proactiveScans+=s.proactiveScans
    for(const row of s.trace) {
      if(row.from==='grasp' && row.kind) result.attemptsByKind[row.kind]=(result.attemptsByKind[row.kind]??0)+1
      if(!['missed','outside','fault','unreachable','exhausted','short'].includes(row.exit)) continue
      const key=row.from+'.'+row.exit
      result.exits[key]=(result.exits[key]??0)+1
      if(row.exit==='missed' && row.kind) result.missedKinds[row.kind]=(result.missedKinds[row.kind]??0)+1
      if(result.examples.length<4 && !result.examples.some(e=>e.seed===seed && e.exit===key)) {
        result.examples.push({seed,exit:key,target:row.target,kind:row.kind,checks:row.checks,message:row.detail})
      }
    }
    if (!ok && !s.trace.some(r=>['missed','outside','fault','unreachable','exhausted'].includes(r.exit))) {
      result.exits.checkpoint=(result.exits.checkpoint??0)+1
    }
  }
  result.seconds=Number((result.seconds/seeds.length).toFixed(3))
  return result
}

export function compareTrials(a,b) {
  return a.wins-b.wins || a.placed-b.placed || (a.wins>0?b.seconds-a.seconds:0) || b.retries-a.retries
}

export function graphChanges(before,after) {
  const changes=[]
  for(const id of Object.keys(after.graph.nodes)) if(!before.graph.nodes[id]) changes.push('新增节点 '+id)
  for(const id of Object.keys(before.graph.nodes)) if(!after.graph.nodes[id]) changes.push('移除节点 '+id)
  for(const [from,route] of Object.entries(after.graph.conditional_edges)) for(const [exit,to] of Object.entries(route.mapping)) {
    const old=before.graph.conditional_edges[from]?.mapping[exit]
    if(old!==to && exit!=='fault') changes.push(from+' ['+exit+']  '+(old?old+' → ':'')+to)
  }
  for(const [path,src] of Object.entries(after.scripts)) if(before.scripts[path]!==src) changes.push((before.scripts[path]?'修改 ':'新增 ')+path)
  return changes
}

export async function generateTask({taskText,seed,provider='offline',station='sorting',sortBy,lineOptions,author,onProgress=()=>{},signal}) {
  taskText=taskText.trim()
  if(!taskText || taskText.length>1200 || !Number.isInteger(seed) || seed<1 || seed>999999) throw Error('请输入任务描述，并使用 1–999999 的布局种子')
  if(!['sorting','conveyor'].includes(station)) throw Error('未知的分拣工位')
  const request=lineRequest(taskText,station,lineOptions)
  const basis=catalogBasis(request.instruction,sortBy)
  const build=design=>buildArtifact(basis==='classic'?design:{...design,sortBy:basis},taskText,request.station,request.settings)
  const remote=provider==='codex'||provider==='openrouter',sets=trialSeeds(seed)
  if(!remote && !['offline','specialist'].includes(provider)) throw Error('未知的任务生成方式')
  const progress=async text=>{
    signal?.throwIfAborted()
    onProgress(text)
    await new Promise(resolve=>setTimeout(resolve,0))
    signal?.throwIfAborted()
  }
  const warnings=[]
  async function propose(previous,feedback) {
    let error='',invalidDesign=null
    for(let i=0;i<2;i++) {
      await progress(error?'按校验错误重新生成':'正在'+(previous?'根据试跑反馈修订策略':'生成技能连线和 Python 节点'))
      let design
      try{design=await author({taskText:request.instruction,sortBy:basis,previous:previous?.design??null,feedback,error,invalidDesign},signal)}
      catch(e){if(e instanceof SyntaxError && i===0){error=e.message;continue}throw e}
      signal?.throwIfAborted()
      if(design.unsupported) throw Error(design.unsupported)
      try {
        const artifact=build(design)
        if(previous && JSON.stringify(artifact.goal)!==JSON.stringify(previous.goal)) throw Error('修订必须保留原任务的数量、目标盒和优先级')
        return artifact
      } catch(e) {error=e.message;invalidDesign=design}
    }
    throw Error('模型产物未通过校验：'+error)
  }
  await progress('解析工位任务')
  let first,specialist,modelRecord
  if(provider==='specialist') {
    specialist=await import('./specialist/model.js')
    await progress('在本机运行分拣指令模型')
    const {design,interpretation}=basis==='classic'?specialist.readInstruction(request.instruction):readCatalog(request.instruction,basis,specialist.readInstruction)
    modelRecord={...specialist.modelInfo,interpretation}
    first=build(design)
  } else first=remote?await propose(null,null):build(basis==='classic'?firstDesign(request.instruction):readCatalog(request.instruction,basis).design)
  await progress('在 '+sets.train.length+' 个训练布局运行初始图')
  const initialTrain=rehearse(first,sets.train)
  const versions=[{artifact:first,train:initialTrain,changes:[],accepted:true,parent:null}]
  let selected=0
  for(let round=0;round<2;round++) {
    const previous=versions[selected],feedback=previous.train
    if(!Object.keys(feedback.exits).length && feedback.wins===feedback.total) break
    await progress('定位失败节点并生成修订')
    let candidates
    if(specialist) {
      const suggestions=specialist.suggestEdits(previous.artifact.design,feedback,modelRecord.interpretation.retryPolicy)
      previous.editRanking=suggestions.ranking
      candidates=suggestions.candidates.map(({design,proposal})=>({artifact:build(design),proposal}))
    } else if(remote) {
      try {candidates=[{artifact:await propose(previous.artifact,feedback)}]}
      catch(e) {
        signal?.throwIfAborted()
        warnings.push('本轮修订未完成。'+e.message)
        break
      }
    } else candidates=revisions(previous.artifact.design,feedback).map(d=>({artifact:build(d)}))
    const parent=selected
    for(const {artifact,proposal} of candidates) {
      const changes=graphChanges(previous.artifact,artifact)
      if(!changes.length || versions.some(v=>!graphChanges(v.artifact,artifact).length)) continue
      await progress('在相同训练布局复跑修订图')
      const train=rehearse(artifact,sets.train),accepted=compareTrials(train,versions[selected].train)>0
      versions.push({artifact,train,changes,accepted,parent,...(proposal?{proposal}:{})})
      if(accepted) selected=versions.length-1
    }
    if(selected===parent || (versions[selected].train.wins===feedback.total && versions[selected].train.retries===0)) break
  }
  await progress('在 '+sets.test.length+' 个独立布局验证初始图与选中图')
  versions[0].test=rehearse(first,sets.test)
  if(selected) versions[selected].test=rehearse(versions[selected].artifact,sets.test)
  return {schema:1,taskText,seed,provider,selected,versions,warnings,created:Date.now(),...(modelRecord?{model:modelRecord}:{})}
}
