import test from 'node:test'
import assert from 'node:assert/strict'
import { GARMENTS, garmentTopology } from '../src/policy/garment-patterns.js'
import { Garment, MAT_TOP } from '../src/policy/garment.js'
import { Simulation } from '../src/policy/simulation.js'

const kinds=Object.keys(GARMENTS)
const cross=(a,b,c)=>(b.u-a.u)*(c.v-a.v)-(b.v-a.v)*(c.u-a.u)
const counts={tshirt:3,shirt:5,tank:2,trousers:3,skirt:3}
const trial=(kind,seed,mode='feedback')=>new Simulation(seed,mode,'folding',null,null,{garmentKind:kind})

test('cloth meshes cover their cut patterns, keep cutouts open and share vertices along seams',()=>{
  for(const [kind,spec] of Object.entries(GARMENTS)) {
    if(!spec.outline) continue
    const {vertices,indices}=garmentTopology(kind)
    const adjacent=vertices.map(()=>new Set())
    let area=0
    const covers=(u,v)=>{
      for(let i=0;i<indices.length;i+=3) {
        const [a,b,c]=indices.slice(i,i+3).map(n=>vertices[n])
        if([cross(a,b,{u,v}),cross(b,c,{u,v}),cross(c,a,{u,v})].every(x=>x<=1e-9)) return true
      }
      return false
    }
    for(let i=0;i<indices.length;i+=3) {
      const [a,b,c]=indices.slice(i,i+3)
      const faceArea=-cross(vertices[a],vertices[b],vertices[c])/2
      assert.ok(faceArea>0)
      area+=faceArea
      adjacent[a].add(b);adjacent[b].add(c);adjacent[c].add(a)
    }
    const seen=new Set([0]),queue=[0]
    for(let i=0;i<queue.length;i++) for(const n of adjacent[queue[i]]) {
      if(!seen.has(n)) {seen.add(n);queue.push(n)}
    }
    assert.equal(seen.size,vertices.length,kind)
    const twiceArea=spec.outline.reduce((sum,[x,y],i)=>{
      const [u,v]=spec.outline[(i+1)%spec.outline.length]
      return sum+x*v-u*y
    },0)
    assert.ok(Math.abs(area-Math.abs(twiceArea)/2)<1e-8,kind)
    for(const {grip} of spec.folds) assert.ok(covers(grip.u,grip.v),kind+' grip')
    if(kind==='trousers') {
      assert.ok(!covers(0,.2))
      assert.ok(covers(.09,.2) && covers(-.09,.2))
    }
    if(kind==='tank') {
      assert.ok(!covers(0,-.21) && !covers(.125,-.18))
      assert.ok(covers(.085,-.21) && covers(0,-.13))
    }
  }
})

test('each pattern grips the moving material, lifts it, and rejects incomplete or raised folds',()=>{
  for(const kind of kinds) {
    const cloth=new Garment(42,kind)
    for(const [i,fold] of cloth.folds.entries()) {
      const before=cloth.pickup(fold)
      cloth.begin(i,0)
      cloth.progress=.51
      const lifted=cloth.pickup(fold)
      assert.ok(lifted.y>before.y+.035,kind+' '+fold.id)
      assert.ok(cloth.vertices.some((v,k)=>cloth.sampleVertex(k).y>v.y+.04))
      assert.equal(cloth.verify(i).ok,false)
      cloth.progress=1
      cloth.release()
      assert.ok(cloth.verify(i).ok,kind+' '+fold.id)
      assert.ok(cloth.world(cloth.vertices[0]).y>=MAT_TOP)
    }
    cloth.vertices[0].y+=.05
    assert.equal(cloth.verify(cloth.folds.length-1).ok,false,kind)
  }
})

test('the selected garment drives the graph, measured exits, progress, recovery and replay',()=>{
  for(const kind of kinds) {
    let recovered=0,aborted=0
    for(let i=1;i<=128;i++) {
      const seed=1+i*733
      const s=trial(kind,seed)
      const {folds}=GARMENTS[kind]
      assert.deepEqual(s.graph.meta.fold_steps,folds.map(f=>f.id))
      assert.equal(s.graph.meta.garment_kind,kind)
      assert.equal(s.total,counts[kind])
      s.start();s.tick(160)
      assert.equal(s.status,'done',kind+' '+s.problem)
      assert.equal(s.count,s.total)
      assert.deepEqual(s.trace.filter(row=>row.from==='verify' && row.exit==='matched').map(row=>row.target),folds.map(f=>f.title))
      recovered+=s.retries
      const base=trial(kind,seed,'baseline')
      base.start();base.tick(160)
      if(base.status==='failed') {assert.match(base.problem,/布边偏差/);aborted++}
    }
    assert.ok(recovered>0 && aborted>0,kind)
    const one=trial(kind,4217),stepped=trial(kind,4217)
    one.start();one.tick(160)
    do {stepped.step()} while(stepped.status==='paused')
    assert.deepEqual(stepped.fabric.vertices,one.fabric.vertices,kind)
    assert.deepEqual(stepped.trace,one.trace,kind)
  }
  assert.equal(new Simulation(1,'feedback','folding').fabric.kind,'tshirt')
})
