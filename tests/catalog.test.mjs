import test from 'node:test'
import assert from 'node:assert/strict'
import { BIN_IDS, COLORS, TYPES, binFor, classOf, standardGoal } from '../src/policy/catalog.js'
import { BASE, BENCH, BIN, BINS, destination, fitsBin, isReachable, makeLayout } from '../src/policy/workcell.js'
import { ConveyorLine, stagedParts } from '../src/policy/conveyor.js'
import { Simulation } from '../src/policy/simulation.js'
import { dataEdges } from '../src/policy/graph.js'
import { buildArtifact, restoreArtifact } from '../src/generation/design.js'
import { draftForGoal } from '../src/generation/sorting-ops.js'
import { catalogBasis, readCatalog } from '../src/generation/catalog-language.js'
import { generateTask } from '../src/generation/rehearse.js'
import { readInstruction } from '../src/generation/specialist/model.js'

test('six-by-six stock varies independently while both recipes share the exact same physical layout',()=>{
  for(let seed=1;seed<=48;seed++) {
    const parts=makeLayout(seed,'shape')
    assert.deepEqual(parts,makeLayout(seed,'color'))
    assert.equal(new Set(parts.map(p=>p.id)).size,18)
    for(const [field,table,other] of [['type',TYPES,'color'],['color',COLORS,'type']]) for(const key of Object.keys(table)) {
      const members=parts.filter(p=>p[field]===key)
      assert.equal(members.length,3)
      assert.equal(new Set(members.map(p=>p[other])).size,3)
    }
    for(const p of parts) {
      assert.ok(Math.abs(p.x)+.055<BENCH.width/2 && Math.abs(p.z)+.055<BENCH.depth/2)
      assert.ok(Math.hypot(p.x-BASE.x,p.z-BASE.z)>.19 && isReachable(p))
      assert.ok(parts.every(q=>q===p||Math.hypot(p.x-q.x,p.z-q.z)>.113))
    }
    const line=basis=>new ConveyorLine(seed,standardGoal(basis)).parts
    assert.deepEqual(line('shape'),line('color'))
  }
  for(const bin of Object.values(BINS)) assert.ok(Math.abs(bin.x)+BIN.width/2<BENCH.width/2 && Math.abs(bin.z)+BIN.depth/2<BENCH.depth/2)
})

test('both stations route all 18 observed shapes or colors through the executable classifier and verify all six trays',()=>{
  for(const station of ['conveyor','sorting']) for(const sortBy of ['shape','color']) for(let seed=1;seed<=48;seed++) {
    const s=new Simulation(seed,'feedback',station,null,null,{sortBy})
    const port=sortBy==='shape'?'part_kind':'part_color'
    assert.ok(dataEdges(s.graph).some(w=>w.from==='observe'&&w.to==='classify'&&w.port===port))
    s.start();s.tick(450)
    assert.equal(s.status,'done',s.problem)
    assert.equal(s.count,18)
    assert.deepEqual([...new Set(s.parts.map(p=>p.placedBin))].sort(),BIN_IDS)
    for(const p of s.parts) {
      const target=binFor(p,s.goal)
      assert.equal(p.placedBin,target)
      assert.ok(fitsBin(p,s.parts,target))
    }
    for(const row of s.trace.filter(r=>r.from==='classify')) {
      const physical=s.parts.find(p=>p.id===row.target.split(' · ')[0])
      assert.deepEqual(row.inputs[port],{source:'observe',value:classOf(physical,s.goal)})
      assert.equal(row.outputs.bin_id,binFor(physical,s.goal))
    }
  }
})

test('color checks its assigned actual bin and rejects a physically valid placement in a different one',()=>{
  const goal={sortBy:'color',priority:'nearest',rules:[{kind:'blue',bin:'E',count:1}]}
  const design=draftForGoal(goal,true)
  design.bin_expr='"A"'
  const artifact=buildArtifact(design,'一个蓝色工件放入 E 盒')
  const s=new Simulation(7,'generated','sorting',artifact)
  s.start();s.tick(100)
  assert.equal(s.target.color,'blue')
  assert.equal(s.target.placedBin,'A')
  assert.ok(fitsBin(s.target,s.parts,'A'))
  assert.equal(s.trace.at(-1).exit,'outside')
  assert.equal(s.count,0)
  assert.ok(isReachable(destination(s.target,s.parts,'F')))
})

test('local task input recognizes new symbols, quantities, shorthand and six explicit destinations',()=>{
  const list='橙色放 A 盒，绿色放 B 盒，黄色放 C 盒，蓝色放 D 盒，紫色放 E 盒，红色放 F 盒'
  for(const decoder of [readInstruction,undefined]) {
    const read=t=>readCatalog(t,catalogBasis(t,'shape'),decoder).interpretation.goal
    const six=read(list)
    assert.equal(six.sortBy,'color')
    for(const r of six.rules) assert.deepEqual(r,{kind:r.kind,bin:COLORS[r.kind].bin,count:3})
    assert.equal(six.rules.length,6)
    assert.equal(read('按颜色把工件分拣到对应的料盒').rules.length,6)
    assert.deepEqual(read('齿轮入 C 盒').rules,[{kind:'gear',bin:'C',count:3}])
    assert.equal(read('先分红色，再分蓝色').priority,'red')
    assert.throws(()=>read('把四个齿轮放入 D 盒'),/3 件/)
    assert.throws(()=>read('红色齿轮入 D 盒'),/分类依据/)
  }
})

test('authored color subsets survive training, export, restore and verification, preserving non-targets and priority',async()=>{
  for(const station of ['conveyor','sorting']) {
    const taskText='先把两个红色工件放进 E 盒，再把一个蓝色工件放进 A 盒，其余工件保持原位。'
    const report=await generateTask({provider:'specialist',taskText,seed:42,station})
    const best=report.versions[report.selected]
    assert.equal(best.test.wins,16)
    assert.equal(best.test.placed,48)
    const artifact=restoreArtifact(JSON.parse(JSON.stringify(best.artifact)))
    assert.match(artifact.scripts['scripts/choose_bin.py'],/def run\(ctx, part_color: str\)/)
    assert.deepEqual(artifact.goal,{sortBy:'color',priority:'red',rules:[{kind:'blue',bin:'A',count:1},{kind:'red',bin:'E',count:2}]})
    const sim=new Simulation(73,'generated',station,artifact)
    const before=structuredClone(sim.parts)
    sim.start();sim.tick(160)
    assert.equal(sim.status,'done')
    assert.deepEqual(sim.trace.filter(r=>r.exit==='inside').map(r=>r.color),['red','red','blue'])
    for(const [i,p] of sim.parts.entries()) {
      if(p.sorted) assert.ok(fitsBin(p,sim.parts,p.color==='red'?'E':'A'))
      else assert.deepEqual(p,before[i])
    }
  }
})

test('continuous expanded stock stages real upcoming parts and swaps all six full bins at a batch boundary',()=>{
  const sim=new Simulation(82,'feedback','conveyor',null,null,{sortBy:'color',continuous:true,speed:140})
  const staged=stagedParts(sim)
  assert.equal(staged.size,6)
  assert.ok([...staged.keys()].every(id=>sim.parts.find(p=>p.id===id)?.lineState==='waiting'))
  const oldColors=sim.parts.map(p=>[p.id,p.color])
  sim.start()
  while(sim.line.batch===1 && sim.elapsed<400) sim.tick(1)
  assert.equal(sim.line.batch,2)
  assert.equal(sim.line.previous.placed,18)
  assert.equal(sim.line.previous.missed,0)
  assert.equal(sim.parts.filter(p=>p.sorted).length,0)
  assert.notDeepEqual(sim.parts.map(p=>[p.id,p.color]),oldColors)
})
