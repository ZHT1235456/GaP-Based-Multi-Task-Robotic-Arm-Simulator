import { compileScript, scriptSource } from '../python.js'
import { TYPES } from '../../policy/catalog.js'

const ratio=(a,b)=>b?(a??0)/b:0
const kinds=['flange','block']
export const featureNames=[
  'completed_fraction','verified_fraction','wrong_bin_per_layout','retries_per_piece','prechecks_per_piece','recovery_edge',
  ...kinds.flatMap(k=>['requested','attempts_per_requested','misses_per_attempt','misses_per_requested','precheck'].map(f=>k+'_'+f)),
]

// Only the current graph and observations from its own run enter the network.
export function feedbackVector(design,run) {
  const gate=design.gate_expr?compileScript('gate',scriptSource('gate',design.gate_expr)):null
  const recovery=design.links.some(e=>e.from==='grasp' && e.exit==='missed' && e.to==='recover')
  const vector=[ratio(run.wins,run.total),ratio(run.placed,run.target),ratio(run.exits['verify.outside'],run.total),
    ratio(run.retries,run.target),ratio(run.proactiveScans,run.target),Number(recovery)]
  for(const kind of kinds) {
    const members=design.sortBy?Object.keys(TYPES).filter(k=>Boolean(TYPES[k].directional)===(kind==='block')):[kind]
    const sum=table=>members.reduce((n,k)=>n+(table?.[k]??0),0)
    const count=design.sortBy?sum(run.requestedByKind)/run.total:design.rules.find(r=>r.kind===kind)?.count??0
    const attempts=sum(run.attemptsByKind), misses=sum(run.missedKinds)
    vector.push(Math.min(count/3,1),ratio(attempts,count*run.total),ratio(misses,attempts),ratio(misses,count*run.total),
      Number(gate?.({part_kind:kind}).outcome==='refine'))
  }
  return vector
}
