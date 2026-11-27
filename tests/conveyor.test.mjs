import test from 'node:test'
import assert from 'node:assert/strict'
import { Simulation } from '../src/policy/simulation.js'
import { BELT, BELT_SPEEDS, ConveyorLine, defaultLineGoal, lineRequest } from '../src/policy/conveyor.js'
import { dataEdges } from '../src/policy/graph.js'
import { fitsBin, TYPES } from '../src/policy/workcell.js'
import { restoreArtifact } from '../src/generation/design.js'
import { generateTask } from '../src/generation/rehearse.js'

test('equivalent recipes share a seeded arrival stream and subsets retain the same parts',()=>{
  const ordinary=new ConveyorLine(621)
  const reverse=new ConveyorLine(621,{priority:'nearest',rules:[...defaultLineGoal.rules].reverse()})
  assert.deepEqual(ordinary.parts,reverse.parts)
  const small=new ConveyorLine(621,{priority:'nearest',rules:[{kind:'block',count:1,bin:'A'},{kind:'flange',count:2,bin:'B'}]})
  const ids=small.parts.map(p=>p.id)
  const geometry=p=>[p.id,p.yaw,p.z]
  assert.deepEqual(small.parts.map(geometry),ordinary.parts.filter(p=>ids.includes(p.id)).map(geometry))
})

test('the belt indexes from the inlet, holds for the gripper and advances during the transfer',()=>{
  const s=new Simulation(2,'feedback','conveyor')
  const part=s.parts[0]
  assert.equal(s.line.fed,1)
  s.start()
  s.tick(1)
  assert.ok(Math.abs(part.x-BELT.start-.085)<1e-9)
  s.pause()
  s.tick(12)
  assert.ok(Math.abs(part.x-BELT.start-.085)<1e-9)
  s.step()
  assert.equal(s.node,'observe')
  assert.equal(s.line.atSensor,true)
  assert.ok(Math.abs(part.x-BELT.sensor)<1e-9)
  assert.deepEqual(s.currentInputs.part_id,{source:'feed',value:part.id})
  assert.ok(dataEdges(s.graph).some(e=>e.from==='feed'&&e.to==='observe'&&e.port==='part_id'))
  const atGate=s.line.travel
  for(let i=0;i<12 && s.node!=='transfer';i++) s.step()
  assert.equal(s.node,'transfer')
  assert.ok(Math.abs(s.line.travel-atGate)<1e-9)
  assert.equal(part.lineState,'held')
  s.resume()
  s.tick(s.queue[0].duration)
  assert.equal(part.lineState,'carried')
  s.tick(.1)
  assert.ok(s.line.travel>atGate && !part.sorted)
})

test('single batch counts geometry and the reject outlet and is invariant to playback time steps',()=>{
  for(const speed of BELT_SPEEDS) {
    const result=(mode,dt)=>{
      const s=new Simulation(2,mode,'conveyor',null,null,{speed})
      s.start()
      while(s.active && s.elapsed<160) s.tick(dt)
      return s
    }
    const baseline=result('baseline',120)
    assert.equal(baseline.status,'failed')
    assert.equal(baseline.line.missed,2)
    assert.equal(baseline.trace.filter(r=>r.from==='reject'&&r.exit==='passed').length,2)
    assert.equal(baseline.trace.at(-1).exit,'short')
    assert.equal(baseline.count+baseline.line.missed,6)
    for(const p of baseline.parts.filter(p=>p.lineState==='rejected')) assert.ok(p.x>=BELT.end-1e-8)
    const a=result('feedback',120), b=result('feedback',1/57)
    assert.equal(a.status,'done')
    assert.equal(a.line.missed,0)
    assert.deepEqual(a.trace.map(t=>[t.from,t.exit,t.target]),b.trace.map(t=>[t.from,t.exit,t.target]))
    assert.ok(Math.abs(a.elapsed-b.elapsed)<1e-6)
    for(const p of a.parts) assert.ok(p.sorted && fitsBin(p,a.parts,TYPES[p.type].bin))
  }
})

test('continuous feed replaces full bins, uses new batches, preserves totals and stops the clock',()=>{
  const s=new Simulation(7,'baseline','conveyor',null,null,{continuous:true,speed:140})
  const first=s.parts.map(p=>[p.id,p.yaw])
  s.start()
  s.tick(1250)
  assert.ok(s.line.batch>25 && s.status==='running')
  assert.notDeepEqual(first,s.parts.map(p=>[p.id,p.yaw]))
  assert.equal(s.parts.length,6)
  assert.equal(s.line.previous.placed+s.line.previous.missed,(s.line.batch-1)*6)
  assert.ok(s.line.totals.missed>0 && s.line.totals.placed>0)
  assert.ok(s.traceOffset>0 && s.trace.length<400 && s.events.length<600)
  s.stop()
  const totals=s.line.totals, elapsed=s.elapsed, distance=s.line.travel
  s.tick(100)
  assert.deepEqual(s.line.totals,totals)
  assert.equal(s.elapsed,elapsed)
  assert.equal(s.line.travel,distance)
})

test('specialist authors the real conveyor graph, validates individual batches and restores the same recipe',async()=>{
  const report=await generateTask({taskText:'在流水线上先把两个定位块放进 A 盒，再把一个圆法兰放进 B 盒，其余工件保持原位。',seed:1,
    provider:'specialist',lineOptions:{continuous:true,speed:140}})
  const first=report.versions[0],best=report.versions[report.selected]
  assert.equal(best.artifact.station,'conveyor')
  assert.deepEqual(best.artifact.lineOptions,{speed:140,continuous:true})
  assert.equal(best.train.wins,20)
  assert.equal(best.test.wins,16)
  assert.ok(first.test.wins<best.test.wins)
  assert.ok(best.test.seeds.every(seed=>!best.train.seeds.includes(seed)))
  const artifact=restoreArtifact(JSON.parse(JSON.stringify(best.artifact)))
  assert.deepEqual(artifact.graph,best.artifact.graph)
  assert.equal(artifact.graph.edges[0][1],'feed')
  assert.equal(artifact.graph.conditional_edges.verify.mapping.inside,'feed')
  assert.ok(artifact.graph.nodes.classify && artifact.scripts['scripts/choose_bin.py'])
  const s=new Simulation(87,'generated','conveyor',artifact,null,{continuous:false})
  s.start();s.tick(240)
  assert.equal(s.count,3)
  assert.equal(s.status,'done')
  assert.deepEqual(s.trace.filter(r=>r.exit==='inside').map(r=>r.kind),['block','block','flange'])
  for(const p of s.parts) assert.ok(fitsBin(p,s.parts,p.type==='block'?'A':'B'))
  assert.throws(()=>lineRequest('输送带不停带抓取定位块','sorting'),/定位分拣/)
  assert.throws(()=>lineRequest('带速 600 mm/s，输送带分拣','sorting'),/可选带速/)
})
