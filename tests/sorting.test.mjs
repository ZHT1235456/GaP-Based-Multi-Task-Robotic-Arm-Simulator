import test from 'node:test'
import assert from 'node:assert/strict'
import { Simulation, policyFor } from '../src/policy/simulation.js'
import { BASE, BINS, TYPES, destination, fitsBin, isReachable, makeLayout } from '../src/policy/workcell.js'

function run(seed, mode, step = 180) {
  const trial = new Simulation(seed, mode)
  trial.start()
  for (let i=0; i<300/step && trial.active; i++) trial.tick(step)
  return trial
}

test('layouts are repeatable, separated, and reachable at pickup and placement', () => {
  for (let seed=1; seed<=128; seed++) {
    const parts = makeLayout(seed)
    assert.deepEqual(parts, makeLayout(seed))
    for (const [i,part] of parts.entries()) {
      assert.ok(Math.hypot(part.x-BASE.x, part.z-BASE.z) > .19)
      assert.ok(isReachable(part))
      assert.ok(isReachable({ ...destination(part,parts), y:.185 }))
      for (const other of parts.slice(i+1)) assert.ok(Math.hypot(part.x-other.x,part.z-other.z) > .10)
    }
  }
  assert.notDeepEqual(makeLayout(42),makeLayout(43))
})

test('both policies route every declared outcome to a reachable skill or terminal', () => {
  for (const mode of ['baseline','feedback']) {
    const graph=policyFor(mode), reached=new Set(), stack=[graph.edges[0][1]]
    while (stack.length) {
      const id=stack.pop()
      if (reached.has(id)) continue
      reached.add(id)
      const node=graph.nodes[id]
      if (node.type === 'end') continue
      const sub=graph.subgraphs[node.ref], choices=graph.conditional_edges[id].mapping
      for (const exit of [...sub.exit.success_values,sub.on_error]) {
        assert.ok(graph.nodes[choices[exit]])
        stack.push(choices[exit])
      }
    }
    assert.deepEqual([...reached].sort(),Object.keys(graph.nodes).sort())
  }
})

test('feedback sorts all six by measured containment across 128 different layouts', () => {
  let recoveries=0, baselineWins=0
  for (let seed=1; seed<=128; seed++) {
    const trial=run(seed,'feedback')
    assert.equal(trial.status,'done',trial.problem)
    assert.equal(trial.count,6)
    assert.ok(trial.parts.every(p => fitsBin(p,trial.parts)))
    recoveries += trial.retries
    const baseline=run(seed,'baseline')
    if (baseline.status==='done') baselineWins++
    else {
      assert.equal(baseline.status,'failed')
      assert.ok(baseline.problem.includes('偏差'))
    }
    assert.equal(baseline.retries,0)
  }
  assert.ok(recoveries>0)
  assert.ok(baselineWins>0 && baselineWins<128)
})

test('changing animation time steps preserves outcomes; paused or stopped runs do not advance', () => {
  const slow=run(4217,'feedback',.037), fast=run(4217,'feedback')
  assert.equal(slow.status,'done')
  assert.equal(slow.retries,fast.retries)
  assert.ok(Math.abs(slow.elapsed-fast.elapsed)<1e-7)
  const trial=new Simulation(4217)
  trial.start()
  trial.tick(4.1)
  trial.pause()
  const snapshot=JSON.stringify([trial.tool,trial.parts,trial.elapsed,trial.events])
  trial.tick(20)
  assert.equal(JSON.stringify([trial.tool,trial.parts,trial.elapsed,trial.events]),snapshot)
  trial.resume()
  trial.tick(1)
  assert.ok(trial.elapsed>5)
  trial.stop()
  const end=trial.elapsed
  trial.tick(200)
  assert.equal(trial.status,'stopped')
  assert.equal(trial.elapsed,end)
})

test('verification rejects wrong bins, rim overhang, stacked parts, and overlapping slots', () => {
  const parts=makeLayout(102)
  const p=parts[0]
  Object.assign(p,destination(p,parts))
  assert.ok(fitsBin(p,parts))
  assert.equal(fitsBin({...p,...BINS.B},parts),false)
  assert.equal(fitsBin({...p,x:BINS.A.x+.13},parts),false)
  assert.equal(fitsBin({...p,y:p.y+TYPES[p.type].height},parts),false)
  assert.equal(fitsBin(p,[p,{...p,sorted:true}]),false)
})
