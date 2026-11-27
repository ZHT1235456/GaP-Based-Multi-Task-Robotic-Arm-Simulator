import { readFileSync } from 'node:fs'
import { predictSlots, readInstruction, rankFeedbackVector, tokenize } from '../../src/generation/specialist/model.js'
import { editNames } from '../../src/generation/sorting-ops.js'

// Use the shipped JS inference, tokenizer, capability checks, and threshold.
function textMetrics(rows) {
  const score={valid:0,accepted:0,exact:0,unsupported:0,rejectedUnsupported:0}
  for(const row of rows) {
    let decoded
    try { decoded=readInstruction(row.text).interpretation } catch {}
    if(!row.valid) {
      score.unsupported++
      if(!decoded) score.rejectedUnsupported++
      continue
    }
    score.valid++
    if(!decoded) continue
    score.accepted++
    const correct=decoded.goal.rules.length===Object.keys(row.rules).length && decoded.goal.rules.every(({kind,bin,count})=>{
      const rule=row.rules[kind]
      return rule && count===rule[0] && bin===(rule[1]==='default'?{flange:'A',block:'B'}[kind]:rule[1])
    })
    if(correct && decoded.goal.priority===row.priority && decoded.retryPolicy===['adaptive','recover','single'][row.retry]) score.exact++
  }
  return score
}

const {sets,reference}=JSON.parse(readFileSync(process.argv[2],'utf8'))
const rollouts=JSON.parse(readFileSync(process.argv[3],'utf8'))
const feedback={episodes:0,top1:0,top2:0,top1Ties:0,top2Ties:0}
for(const row of rollouts.sets.test) {
  feedback.episodes++
  const [a,b]=rankFeedbackVector(row.x).map(item=>editNames.indexOf(item.action))
  feedback.top1+=Number(a===row.best)
  feedback.top2+=Number(a===row.best || b===row.best)
  feedback.top1Ties+=Number(row.ties.includes(a))
  feedback.top2Ties+=Number(row.ties.includes(a) || row.ties.includes(b))
}
let maxScoreDifference=0
for(const row of reference) {
  const heads=predictSlots(tokenize(row.text)).flat()
  heads.forEach(({score,label},i)=>{
    if(label!==row.labels[i]) throw Error('PyTorch and JS selected different slots')
    maxScoreDifference=Math.max(maxScoreDifference,Math.abs(score-row.scores[i]))
  })
}
if(maxScoreDifference>2e-5) throw Error('PyTorch and JS scores disagree')
console.log(JSON.stringify({text:Object.fromEntries(Object.entries(sets).map(([k,v])=>[k,textMetrics(v)])),feedback,
  parity:{instructions:reference.length,maxScoreDifference}}))
