import { writeFileSync } from 'node:fs'
import { buildArtifact } from '../../src/generation/design.js'
import { compareTrials, rehearse } from '../../src/generation/rehearse.js'
import { draftForGoal, editDesign, editNames } from '../../src/generation/sorting-ops.js'
import { featureNames, feedbackVector } from '../../src/generation/specialist/feedback.js'
import { seededRandom } from '../../src/policy/workcell.js'

const output=process.argv[2]
if (!output) throw Error('Pass a destination for the rollout dataset')
const splits=[['train',900,100000],['validation',180,400000],['test',240,600000]]
const sets={}
for(const [split,count,start] of splits) {
  const rng=seededRandom(start),pick=xs=>xs[Math.floor(rng()*xs.length)]
  const rows=[]
  for(let i=0;i<count;i++) {
    const bin=pick(['A','B']),selection=pick([['flange'],['block'],['flange','block'],['flange','block']])
    const rules=selection.map((kind,j)=>({kind,count:pick([1,2,3]),bin:j?(bin==='A'?'B':'A'):bin}))
    if(rules.length===2 && rules[0].count+rules[1].count<=3 && rng()<.4) rules[1].bin=bin
    const goal={rules,priority:pick(['nearest',...selection])}
    const startAction=pick(['keep','keep','keep','keep','retry','retry','scan_block','scan_flange','scan_both'])
    const initial=editDesign(draftForGoal(goal),startAction)
    if(rng()<.19) {
      const wrong=rules.map(r=>({...r,bin:r.bin==='A'?'B':'A'}))
      initial.bin_expr=draftForGoal({...goal,rules:wrong}).bin_expr
    }
    const sensor={xyGrid:pick([.008,.015,.020,.020,.024,.03,.039,.052,.065]),yawGrid:pick([9,16,22,30,45,45,60])*Math.PI/180}
    // Offline training never uses any layout seed accepted by the user interface.
    const seeds=Array.from({length:8},(_,j)=>1000000+start+i*10+j)
    const cache=new Map()
    function measure(design) {
      const key=JSON.stringify([design.links,design.bin_expr,design.gate_expr])
      if(!cache.has(key)) cache.set(key,rehearse(buildArtifact(design,'rollout'),seeds,sensor))
      return cache.get(key)
    }
    const base=measure(initial)
    const scores=editNames.map(action=>measure(editDesign(initial,action)))
    const best=scores.reduce((winner,run,j)=>compareTrials(run,scores[winner])>0?j:winner,0)
    // Retain ties for evaluation. For supervision prefer no change in a tie.
    rows.push({x:feedbackVector(initial,base),best,ties:scores.flatMap((r,j)=>compareTrials(r,scores[best])===0?[j]:[])})
  }
  sets[split]=rows
  console.log(split,rows.length,editNames.map((_,i)=>rows.filter(r=>r.best===i).length).join(' / '))
}
writeFileSync(output,JSON.stringify({features:featureNames,actions:editNames,sets,layoutsPerEpisode:8,splitStarts:splits.map(s=>1000000+s[2])}))
