import test from 'node:test'
import assert from 'node:assert/strict'
import { Simulation, policyFor } from '../src/policy/simulation.js'
import { Garment, FOLDS, MAT_TOP } from '../src/policy/garment.js'

function run(seed, mode, dt=200) {
  const s=new Simulation(seed,mode,'folding')
  s.start()
  while (s.active && s.elapsed<200) s.tick(dt)
  return s
}

test('folding reuses the interpreter, with a distinct garment skill at each node', () => {
  for (const mode of ['feedback','baseline']) {
    const policy=policyFor(mode,'folding')
    for (const [id,node] of Object.entries(policy.nodes)) {
      if (node.type==='end') continue
      const sub=policy.subgraphs[node.ref]
      assert.match(sub.nodes.call.tool,/^fabric\./)
      for (const exit of [...sub.exit.success_values,sub.on_error])
        assert.ok(policy.nodes[policy.conditional_edges[id].mapping[exit]])
    }
  }
})

test('the pinched vertex follows the gripper through the arc and freezes on pause', () => {
  const s=new Simulation(1,'feedback','folding')
  s.start()
  while (!s.fabric.active && s.elapsed<30) s.tick(.02)
  assert.equal(s.node,'transfer')
  s.tick(.96)
  const p=s.fabric.pickup(s.target)
  assert.ok(s.fabric.progress>0 && s.fabric.progress<1)
  assert.ok(p.y>MAT_TOP+.08)
  assert.ok(Math.abs(p.x+s.pinch.dx-s.tool.x)<1e-8)
  assert.ok(Math.abs(p.z+s.pinch.dz-s.tool.z)<1e-8)
  assert.ok(Math.abs(p.y-s.tool.y)<1e-8)
  assert.ok(s.fabric.localPoint({u:.11,v:.19}).y<.006)
  s.pause()
  const progress=s.fabric.progress
  s.tick(1)
  assert.equal(s.fabric.progress,progress)
  s.resume()
  s.tick(160)
  assert.equal(s.status,'done')
  assert.equal(s.count,3)
  assert.equal(s.fabric.applied.length,3)
})

test('released shape rejects a missing, unfinished or misplaced fold and a protruding corner', () => {
  const cloth=new Garment(72)
  assert.equal(cloth.verify(0).ok,false)
  cloth.begin(0,.04)
  cloth.progress=1
  cloth.release()
  assert.equal(cloth.verify(0).ok,false)
  const half=new Garment(72)
  half.begin(0,0)
  half.progress=.5
  half.release()
  assert.equal(half.verify(0).ok,false)
  const ideal=new Garment(72)
  FOLDS.forEach((_,i)=>{
    ideal.begin(i,0)
    ideal.progress=1
    ideal.release()
    assert.ok(ideal.verify(i).ok)
  })
  ideal.vertices[0].u+=.05
  assert.equal(ideal.verify(2).ok,false)
})

test('128 seeded shirt poses complete three verified folds using feedback', () => {
  let retries=0, baselineWins=0
  for (let seed=1; seed<=128; seed++) {
    const trial=run(seed,'feedback')
    assert.equal(trial.status,'done',trial.problem)
    assert.ok(trial.fabric.verify(2).ok)
    assert.equal(trial.count,3)
    retries+=trial.retries
    const baseline=run(seed,'baseline')
    if (baseline.status==='done') baselineWins++
    else assert.ok(baseline.problem.includes('布边偏差'))
  }
  assert.ok(retries>0 && baselineWins>0 && baselineWins<128)
  const fast=run(4217,'feedback'), slow=run(4217,'feedback',.031)
  assert.deepEqual(fast.fabric.vertices,slow.fabric.vertices)
  assert.ok(Math.abs(fast.elapsed-slow.elapsed)<1e-7)
  assert.notEqual(new Garment(1).yaw,new Garment(2).yaw)
})
