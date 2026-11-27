import test from 'node:test'
import assert from 'node:assert/strict'
import { Simulation } from '../src/policy/simulation.js'
import { buildArtifact, restoreArtifact } from '../src/generation/design.js'
import { firstDesign, parseSorting, revisions } from '../src/generation/offline.js'
import { generateTask, rehearse, trialSeeds } from '../src/generation/rehearse.js'
import { compileScript, scriptSource } from '../src/generation/python.js'
import { fitsBin, makeLayout } from '../src/policy/workcell.js'
import { modelAuthor } from '../src/generation/author.js'

const reversed='先把两个定位块放进 A 盒，再把一个圆法兰放进 B 盒，其余工件保持原位。'
const defaultTask='把随机摆放的圆法兰放进 A 盒，定位块放进 B 盒。'

test('task text controls the true target bins, quantities, order and selection in the normal simulator',async()=>{
  const result=await generateTask({taskText:reversed,seed:1})
  const best=result.versions[result.selected]
  assert.deepEqual(best.artifact.goal,{rules:[{kind:'block',bin:'A',count:2},{kind:'flange',bin:'B',count:1}],priority:'block'})
  const original=makeLayout(92)
  const s=new Simulation(92,'generated','sorting',restoreArtifact(best.artifact))
  s.start();s.tick(240)
  assert.equal(s.status,'done');assert.equal(s.total,3);assert.equal(s.count,3)
  assert.deepEqual(s.trace.filter(r=>r.exit==='inside').map(r=>r.kind),['block','block','flange'])
  s.parts.forEach((p,i)=>{
    if(p.sorted) assert.ok(fitsBin(p,s.parts,p.type==='block'?'A':'B'))
    else assert.deepEqual(p,original[i])
  })
  const place=s.trace.find(r=>r.from==='transfer')
  assert.deepEqual(place.inputs.bin_id,{source:'classify',value:'A'})
  assert.equal(best.test.wins,16)
})

test('feedback adds a typed graph node with generated code and holds out a disjoint set of layouts',async()=>{
  const report=await generateTask({taskText:defaultTask,seed:1})
  const first=report.versions[0],best=report.versions[report.selected]
  assert.ok(first.train.examples.some(e=>e.exit==='grasp.missed' && e.checks.some(c=>c.value>c.max)))
  assert.ok(best.train.wins>first.train.wins)
  assert.ok(best.test.wins>first.test.wins)
  assert.deepEqual(best.train.seeds,first.train.seeds)
  assert.deepEqual(best.test.seeds,first.test.seeds)
  assert.ok(first.test.seeds.every(s=>!first.train.seeds.includes(s)))
  assert.ok(best.changes.includes('新增 scripts/check_pose.py'))
  assert.ok(best.artifact.graph.nodes.gate)
  const heldout=rehearse(best.artifact,trialSeeds(90210).test)
  assert.equal(heldout.wins,heldout.total)
})

test('an executable bad script produces a real wrong-bin failure and a feedback revision corrects it',()=>{
  const design=firstDesign(defaultTask)
  design.bin_expr='"B"'
  const bad=buildArtifact(design,defaultTask)
  const run=rehearse(bad,trialSeeds(1).train)
  assert.ok(run.exits['verify.outside']>0)
  const fixed=revisions(design,run).find(v=>v.bin_expr!==design.bin_expr)
  assert.ok(fixed)
  assert.notEqual(buildArtifact(fixed,defaultTask).scripts['scripts/choose_bin.py'],bad.scripts['scripts/choose_bin.py'])
  const s=new Simulation(1,'generated','sorting',bad)
  s.start();s.tick(240)
  const row=s.trace.find(r=>r.from==='classify')
  assert.equal(row.outputs.bin_id,'B')
})

test('model graph topology is honored; diagnostics reach the author; a regressing revision is discarded',async()=>{
  const proposal=firstDesign(defaultTask)
  proposal.links.find(e=>e.from==='observe' && e.exit==='found').to='plan'
  proposal.links.find(e=>e.from==='grasp' && e.exit==='held').to='classify'
  proposal.links.find(e=>e.from==='classify').to='transfer'
  let asked=0
  const report=await generateTask({taskText:defaultTask,seed:1,provider:'codex',author:async({previous,feedback,error})=>{
    asked++
    if(!previous && !error) return {...proposal,links:[]}
    if(!previous) {assert.match(error,/未连接/);return proposal}
    assert.ok(feedback.examples.length);assert.ok(!('test' in feedback))
    return {...proposal,bin_expr:'"A"'}
  }})
  assert.equal(asked,3)
  assert.equal(report.selected,0)
  assert.equal(report.versions[1].accepted,false)
  const s=new Simulation(1,'generated','sorting',report.versions[0].artifact)
  s.step()
  assert.equal(s.node,'plan')
})

test('invalid syntax, undefined inputs, unsupported tasks, cancellation, and already-good policies are handled explicitly',async()=>{
  assert.throws(()=>compileScript('classify',scriptSource('classify','open("file")')),/语法/)
  assert.throws(()=>parseSorting('给法兰钻孔'),/超出/)
  assert.throws(()=>parseSorting('把4个定位块放入A盒'),/3 件/)
  assert.throws(()=>parseSorting('把圆法兰放进A盒，定位块放进A盒'),/料位/)
  assert.deepEqual(parseSorting('把圆法兰放进B盒，不要动定位块').rules,[{kind:'flange',bin:'B',count:3}])
  assert.deepEqual(parseSorting('把圆法兰和定位块分别放进B盒和A盒').rules.map(r=>r.bin),['A','B'])
  const wrong=firstDesign(defaultTask)
  wrong.links.find(e=>e.from==='observe'&&e.exit==='found').to='plan'
  assert.throws(()=>buildArtifact(wrong,defaultTask),/输入|路径/)
  const cancel=new AbortController()
  cancel.abort()
  await assert.rejects(generateTask({taskText:defaultTask,seed:1,signal:cancel.signal}))
  const result=await generateTask({taskText:'只把两个圆法兰放入B盒',seed:1})
  assert.equal(result.versions.length,1);assert.equal(result.versions[0].train.wins,20)
  assert.equal(result.versions[0].test.wins,16)
})

test('the OpenRouter adapter transmits the task and training diagnostics, validates responses and reports authorization failures',async t=>{
  const design=firstDesign(defaultTask)
  const feedback=rehearse(buildArtifact(design,defaultTask),[1,2,3])
  let authorized=true
  t.mock.method(globalThis,'fetch',async(url,request)=>{
    assert.equal(url,'https://openrouter.ai/api/v1/chat/completions')
    assert.equal(request.headers.Authorization,'Bearer test-key')
    const body=JSON.parse(request.body), input=JSON.parse(body.messages[1].content)
    assert.equal(body.model,'custom/model');assert.equal(input.task,defaultTask)
    assert.equal(input.simulation_feedback.layouts,3)
    assert.deepEqual(input.simulation_feedback.exits,feedback.exits)
    assert.ok(!('test' in input.simulation_feedback))
    return authorized?Response.json({choices:[{message:{content:JSON.stringify(design)}}]}):new Response('',{status:401})
  })
  const ask=modelAuthor('openrouter',{key:'test-key',model:'custom/model'})
  assert.deepEqual(await ask({taskText:defaultTask,previous:design,feedback}),design)
  authorized=false
  await assert.rejects(ask({taskText:defaultTask,previous:design,feedback}),/401/)
})
