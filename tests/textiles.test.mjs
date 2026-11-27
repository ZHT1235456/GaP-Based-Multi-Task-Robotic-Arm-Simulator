import test from 'node:test'
import assert from 'node:assert/strict'
import { Garment } from '../src/policy/garment.js'
import { GARMENTS, garmentHem } from '../src/policy/garment-patterns.js'
import { garmentSewing } from '../src/policy/sewing.js'

test('patterns have repeatable relief, closed hems and attached garment construction',()=>{
  for(const kind of Object.keys(GARMENTS)) {
    const cloth=new Garment(42,kind),copy=new Garment(42,kind),other=new Garment(43,kind)
    assert.deepEqual(cloth.rest,copy.rest)
    assert.notDeepEqual(cloth.rest,other.rest)
    const heights=cloth.rest.map(v=>v.y).sort((a,b)=>a-b)
    assert.ok(heights[Math.floor(heights.length*.9)]-heights[Math.floor(heights.length*.1)]>.003,kind)
    const {edges,weight}=garmentHem(kind),degree=new Map()
    for(const [a,b] of edges) {
      for(const i of [a,b]) degree.set(i,(degree.get(i)??0)+1)
      assert.ok(weight[a]>.9 && weight[b]>.9)
    }
    assert.ok(degree.size>60 && [...degree.values()].every(v=>v===2),kind+' hem')
    const sewn=garmentSewing(cloth)
    assert.ok(sewn.groups.some(g=>g.type===(kind==='shirt'?'collar':['skirt','trousers'].includes(kind)?'band':'binding')))
    assert.ok(sewn.indices.every(i=>i>=0 && i<sewn.points.length))
    assert.equal(garmentSewing(cloth),sewn)
  }
})

test('lifting one trouser leg bends the fabric near the grip and leaves distant fabric lower',()=>{
  const cloth=new Garment(42,'trousers')
  cloth.begin(0,0);cloth.progress=.54
  const near=cloth.localPoint({u:-.085,v:.26}),free=cloth.localPoint({u:-.085,v:.05})
  assert.ok(near.y>free.y+.012)
  assert.ok(Math.abs(near.u-free.u)>.032)
  const support={u:.014,v:.26}
  assert.ok(cloth.localPoint(support).y>cloth.restPoint(support).y+.007)
})

test('cloth settles as the jaws open and the released mesh stays above the mat',()=>{
  for(const kind of Object.keys(GARMENTS)) {
    const cloth=new Garment(42,kind)
    for(const [i,fold] of cloth.folds.entries()) {
      cloth.begin(i,0)
      for(const progress of [.03,.28,.55,.83,1]) {
        cloth.progress=progress
        assert.ok(cloth.vertices.every((_,k)=>cloth.sampleVertex(k).y>=0),kind)
      }
      const held=cloth.vertices.map((_,k)=>cloth.sampleVertex(k))
      const grip=cloth.pickup(fold)
      cloth.settled=1
      const settled=cloth.vertices.map((_,k)=>cloth.sampleVertex(k))
      assert.ok(Math.max(...held.map((p,k)=>p.y-settled[k].y))>.0015)
      assert.ok(Math.abs(grip.y-cloth.pickup(fold).y)<1e-9)
      cloth.release()
      assert.deepEqual(cloth.vertices,settled)
      assert.ok(cloth.verify(i).ok)
    }
  }
})
