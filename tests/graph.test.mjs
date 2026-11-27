import test from 'node:test'
import assert from 'node:assert/strict'
import { acceptsPort, controlEdges, dataEdges, planarPose, toSe3 } from '../src/policy/graph.js'
import { Simulation } from '../src/policy/simulation.js'
import { angleDifference } from '../src/policy/workcell.js'

test('both workcells record the exact control edges and the latest producer of each typed input', () => {
  for (const task of ['sorting','folding']) for (const mode of ['feedback','baseline']) {
    const s=new Simulation(1,mode,task)
    const wires=dataEdges(s.graph), routes=controlEdges(s.graph)
    assert.deepEqual(wires.map(e=>[e.from,e.to,e.port]),[
      ['observe','plan','target_pose'],
      ...(mode==='feedback' ? [['recover','plan','target_pose']] : []),
      ['grasp','transfer','grip_offset'],
    ])
    s.start()
    s.tick(200)
    const published=new Map()
    let node='START', time=0
    for (const row of s.trace) {
      assert.equal(row.from,node)
      assert.ok(row.time>=time)
      assert.ok(routes.some(e=>e.from===node && e.to===row.to && e.exit===row.exit))
      const inputs=s.graph.subgraphs[s.graph.nodes[node]?.ref]?.inputs ?? {}
      assert.deepEqual(Object.keys(row.inputs),Object.keys(inputs))
      for (const [port,packet] of Object.entries(row.inputs)) {
        assert.deepEqual(packet,published.get(port))
        assert.ok(acceptsPort(inputs[port],packet.value))
        assert.ok(wires.some(e=>e.from===packet.source && e.to===node && e.port===port))
      }
      for (const [port,value] of Object.entries(row.outputs)) published.set(port,{source:node,value})
      node=row.to
      time=row.time
    }
    assert.equal(node,s.status==='done'?'done':'abort')
  }
})

test('a failed pinch selects recovery and the new target pose changes the next approach', () => {
  const s=new Simulation(1,'feedback','folding')
  s.step()
  const firstPose=s.currentInputs.target_pose
  assert.equal(firstPose.source,'observe')
  s.step()
  s.step()
  let row=s.trace.at(-1)
  assert.deepEqual([row.from,row.exit,row.to],['grasp','missed','recover'])
  assert.equal(row.checks[0].value.toFixed(2),'8.64')
  assert.equal(row.checks[0].max,8)
  s.step()
  const improved=s.currentInputs.target_pose
  assert.equal(improved.source,'recover')
  assert.notDeepEqual(improved.value,firstPose.value)
  s.step()
  const pose=planarPose(improved.value)
  for (const axis of ['x','y','z']) assert.ok(Math.abs(s.tool[axis]-pose[axis])<1e-12)
  assert.ok(Math.abs(angleDifference(s.tool.yaw,pose.yaw))<1e-12)
  s.step()
  row=s.trace.at(-1)
  assert.deepEqual([row.from,row.exit,row.to],['grasp','held','transfer'])
  assert.equal(row.checks[0].value.toFixed(2),'1.13')
  assert.deepEqual(s.currentInputs.grip_offset,{source:'grasp',value:row.outputs.grip_offset})
  const baseline=new Simulation(1,'baseline','folding')
  baseline.start()
  baseline.tick(200)
  assert.equal(baseline.trace.at(-1).to,'abort')
  assert.deepEqual(baseline.trace.at(-1).checks,s.trace[3].checks)
})

test('one step finishes a partially executed node and matches continuous playback through the terminal', () => {
  const continuous=new Simulation(1,'feedback','folding')
  continuous.start()
  continuous.tick(200)
  const manual=new Simulation(1,'feedback','folding')
  manual.start()
  manual.tick(.18)
  manual.pause()
  while (manual.active) {
    const before=manual.trace.length
    manual.step()
    assert.equal(manual.trace.length,before+1)
    assert.ok(['paused','done'].includes(manual.status))
    const elapsed=manual.elapsed
    manual.tick(5)
    assert.equal(manual.elapsed,elapsed)
  }
  assert.deepEqual(manual.trace,continuous.trace)
  assert.equal(manual.count,3)
  manual.step()
  assert.deepEqual(manual.trace,continuous.trace)
  const stopped=new Simulation(1)
  stopped.step()
  stopped.stop()
  const length=stopped.trace.length
  stopped.step()
  assert.equal(stopped.trace.length,length)
  assert.equal(stopped.status,'stopped')
})

test('approach follows its bound port and terminates through declared exits on invalid sensor data', () => {
  const unreachable=toSe3({x:8,y:.1,z:2,yaw:0})
  for (const [target_pose,exit] of [[unreachable,'unreachable'],[{x:0,y:0,z:0},'fault']]) {
    const s=new Simulation(1,'feedback','folding')
    s.skills={...s.skills,'fabric.locate_edge':()=>()=>({outcome:'found',target_pose})}
    s.step()
    s.step()
    assert.equal(s.status,'failed')
    assert.equal(s.trace.at(-1).exit,exit)
    assert.equal(s.node,'abort')
  }
})
