import test from 'node:test'
import assert from 'node:assert/strict'
import { buildArtifact, restoreArtifact } from '../src/generation/design.js'
import { generateTask, rehearse, trialSeeds } from '../src/generation/rehearse.js'
import { modelInfo, readInstruction, suggestEdits } from '../src/generation/specialist/model.js'
import editModel from '../src/generation/specialist/edits.json' with {type:'json'}
import { Simulation } from '../src/policy/simulation.js'
import { fitsBin, makeLayout } from '../src/policy/workcell.js'

const all='把随机摆放的圆法兰放进 A 盒，定位块放进 B 盒。'
const target='先把两个定位块放进 A 盒，再把一个圆法兰放进 B 盒，其余工件保持原位。'

test('the shipped encoder binds quantities and destinations to the right entity',()=>{
  const read=text=>readInstruction(text).interpretation
  assert.deepEqual(read(target).goal,{priority:'block',rules:[
    {kind:'block',bin:'A',count:2},{kind:'flange',bin:'B',count:1}]})
  assert.deepEqual(read('给B盒配两枚圆形工件；方形块拿一件放到A盒').goal,{priority:'nearest',rules:[
    {kind:'block',bin:'A',count:1},{kind:'flange',bin:'B',count:2}]})
  assert.deepEqual(read('把法兰和定位块分别放入B盒和A盒').goal.rules,[
    {kind:'block',bin:'A',count:3},{kind:'flange',bin:'B',count:3}])
  assert.deepEqual(read('优先做随机摆放的工件分拣').goal,read(all).goal)
  assert.deepEqual(read('只把两个圆法兰放入 B 盒，其他工件不要动。').goal.rules,[{kind:'flange',count:2,bin:'B'}])
  assert.equal(read('只取一个定位块进A盒，抓偏了就重抓。').retryPolicy,'recover')
  assert.throws(()=>read('把四个圆法兰放进A盒'),/3 件/)
  assert.throws(()=>read('给圆法兰钻孔'),/分拣/)
  assert.throws(()=>read('圆法兰放进C盒'),/A 盒和 B 盒/)
  assert.throws(()=>read('先收拾桌上的衣服'),/短袖折叠/)
})

test('specialist creates executable revisions from real feedback while cloud access is unavailable',async t=>{
  const offline=()=>{throw Error('unexpected remote author request')}
  const network=t.mock.method(globalThis,'fetch',offline)
  const report=await generateTask({provider:'specialist',author:offline,taskText:target,seed:1})
  const initial=report.versions[0], best=report.versions[report.selected]
  assert.equal(network.mock.callCount(),0)
  assert.equal(report.model.textHash,modelInfo.textHash)
  assert.ok(editModel.splitStarts.every(seed=>seed>999999))
  assert.ok(initial.train.exits['grasp.missed']>0)
  assert.ok(initial.editRanking.slice(0,2).some(r=>r.action===best.proposal.action))
  assert.ok(best.train.wins>initial.train.wins && best.test.wins>initial.test.wins)
  assert.equal(best.train.wins,20)
  assert.equal(best.test.wins,16)
  assert.ok(initial.train.seeds.every(s=>!best.test.seeds.includes(s)))
  assert.ok(best.changes.includes('新增 scripts/check_pose.py'))
  const artifact=restoreArtifact(JSON.parse(JSON.stringify(best.artifact)))
  const s=new Simulation(73198,'generated','sorting',artifact)
  s.start()
  s.tick(240)
  assert.equal(s.status,'done')
  assert.deepEqual(s.trace.filter(row=>row.exit==='inside').map(r=>r.kind),['block','block','flange'])
  const original=makeLayout(s.seed)
  for(const [i,p] of s.parts.entries()) {
    if(p.sorted) assert.ok(fitsBin(p,s.parts,p.type==='flange'?'B':'A'))
    else assert.deepEqual(p,original[i])
  }
})

test('wrong-bin observations change the learned edit and its executable script',()=>{
  const design=readInstruction(all).design
  const train=trialSeeds(1).train
  const good=buildArtifact(design,all)
  const grip=suggestEdits(design,rehearse(good,train),'adaptive')
  assert.ok(grip.ranking[0].action.startsWith('scan') || grip.ranking[0].action==='retry')
  design.bin_expr='"B"'
  const broken=buildArtifact(design,all)
  const run=rehearse(broken,train)
  assert.ok(run.exits['verify.outside']>0)
  const proposals=suggestEdits(design,run,'adaptive')
  assert.equal(proposals.ranking[0].action,'fix_bins')
  const fix=buildArtifact(proposals.candidates[0].design,all)
  assert.notEqual(fix.scripts['scripts/choose_bin.py'],broken.scripts['scripts/choose_bin.py'])
  assert.deepEqual(fix.goal,broken.goal)
  assert.equal(rehearse(fix,train).exits['verify.outside'],undefined)
})

test('model accepts a completed baseline and respects an explicit single attempt',async()=>{
  const good=await generateTask({taskText:'只把两个圆法兰放入B盒，其他工件不要动。',seed:77,provider:'specialist'})
  assert.equal(good.versions.length,1)
  assert.equal(good.versions[0].test.wins,16)
  const once=await generateTask({taskText:'只取一个定位块进A盒，不要重试。',seed:77,provider:'specialist'})
  assert.equal(once.model.interpretation.retryPolicy,'single')
  for(const {artifact} of once.versions) assert.equal(artifact.graph.conditional_edges.grasp.mapping.missed,'abort')
  assert.ok(once.versions[0].train.exits['grasp.missed']>0)
  await assert.rejects(generateTask({taskText:'把短袖衣服折好',seed:77,provider:'specialist'}),/折叠/)
})
