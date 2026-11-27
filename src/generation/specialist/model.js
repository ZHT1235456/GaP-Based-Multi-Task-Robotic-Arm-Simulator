import terms from './terms.json' with {type:'json'}
import textModel from './text.json' with {type:'json'}
import editModel from './edits.json' with {type:'json'}
import { goalOf } from '../design.js'
import { TYPES } from '../../policy/catalog.js'
import { draftForGoal, editDesign, editLabels, editNames } from '../sorting-ops.js'
import { feedbackVector, featureNames } from './feedback.js'
import { convolution, dense, softmax, unpack } from './layers.js'

const kinds=['flange','block'], markers=['@F','@K']
const wordMap=new Map(Object.entries(terms).flatMap(([tag,words])=>words.map(w=>[w.toLowerCase(),tag])))
const words=[...wordMap.keys()].sort((a,b)=>b.length-a.length)
const vocabulary=new Map(textModel.vocab.map((token,i)=>[token,i]))
const textWeights=unpack(textModel), editWeights=unpack(editModel)
if (featureNames.join()!==editModel.features.join() || editNames.join()!==editModel.actions.join()) {
  throw Error('反馈模型与工位输入版本不匹配')
}
export const modelInfo={
  name:'分拣专用小模型',revision:'v1',textHash:textModel.sha256,editHash:editModel.sha256,
  textParameters:textModel.parameters,editParameters:editModel.parameters,threshold:textModel.threshold,
  trainInstructions:textModel.trainExamples,trainEpisodes:editModel.episodes.train,
}

export function tokenize(text) {
  const normalized=text.normalize('NFKC').toLowerCase().replace(/\s/gu,'')
  const tokens=[]
  for(let i=0;i<normalized.length;) {
    const word=words.find(v=>normalized.startsWith(v,i))
    const character=word??String.fromCodePoint(normalized.codePointAt(i))
    tokens.push(wordMap.get(character)??character)
    i+=character.length
  }
  return tokens
}

function predictEntity(tokens,focus) {
  const ids=tokens.map(t=>vocabulary.get(t===focus?'@T':markers.includes(t)?'@O':t)??1)
  const {values:emb,shape:[,width]}=textWeights['emb.weight']
  let clause=0
  const clauses=tokens.map(t=>{if(t==='@sep'||t==='@next') clause++;return clause})
  const activeClauses=new Set(clauses.filter((_,i)=>tokens[i]===focus))
  const length=tokens.length,stride=width+2
  const inputs=new Float32Array(length*stride)
  for(let i=0;i<length;i++) {
    const start=ids[i]*width
    inputs.set(emb.subarray(start,start+width),i*stride)
    inputs[i*stride+width]=Number(tokens[i]===focus)
    inputs[i*stride+width+1]=Number(activeClauses.has(clauses[i]))
  }
  let h=convolution(textWeights,'c1',inputs,length,1,false)
  h=convolution(textWeights,'c2',h,length,2,true)
  h=convolution(textWeights,'c3',h,length,4,true)
  const channels=textWeights['c3.bias'].shape[0]
  const pooled=new Float32Array(channels*2)
  const n=Math.max(1,tokens.filter(t=>t===focus).length)
  for(let t=0;t<length;t++) for(let c=0;c<channels;c++) {
    const value=h[t*channels+c]
    pooled[c]=Math.max(pooled[c],value)
    if(tokens[t]===focus) pooled[channels+c]+=value/n
  }
  const logits=dense(textWeights,'head',dense(textWeights,'hidden',pooled,true))
  let pos=0
  return [4,3,2,3,2].map(size=>{
    const probabilities=softmax(logits.slice(pos,pos+size))
    pos+=size
    const score=Math.max(...probabilities)
    return {label:probabilities.indexOf(score),score}
  })
}

export function predictSlots(tokens) {
  return markers.map(marker=>predictEntity(tokens,marker))
}

const uncertain='小模型未能确定完整目标。请分句写明工件类别、数量、目标盒和先后顺序。'
function checkWorkcell(text,tokens) {
  const normalized=text.normalize('NFKC').toLowerCase().replace(/\s/gu,'')
  if(!tokens.length || tokens.length>textModel.maxTokens) throw Error('请将任务写成一条简短的分拣指令')
  if(/折叠|叠衣|t恤|衣服/.test(normalized)) throw Error('短袖折叠可以在工作台试跑。这个模型目前生成工件分拣任务。')
  if(/螺丝|螺栓|齿轮|轴承|焊接|钻孔|切割|称重|重量|颜色|红色|蓝色|堆叠/.test(normalized)) {
    throw Error('这项要求超出当前分拣工位的工件、传感器或操作范围。')
  }
  if(/(?:[c-z](?:号)?(?:盒|箱)|(?:盒|箱)[c-z])/.test(normalized) ||
     /(?:\d{2,}|[04-9四五六七八九十零半])(?:件|枚|个|只|块|台|圆法兰|定位块)/u.test(normalized)) {
    throw Error('当前工位有圆法兰和定位块各 3 件，可使用 A 盒和 B 盒')
  }
  const genericSorting=tokens.includes('@parts') && (tokens.includes('@sort') || normalized.includes('默认'))
  if(!tokens.some(t=>markers.includes(t)) && !genericSorting) throw Error(uncertain)
}

export function readInstruction(text) {
  const tokens=tokenize(text)
  checkWorkcell(text,tokens)
  const rules=[], preferred=[], retries=[], scores=[]
  const predictions=predictSlots(tokens)
  for(let i=0;i<kinds.length;i++) {
    const [count,box,first,retry,supported]=predictions[i]
    if(!supported.label) throw Error('小模型只支持这个工位的按类分拣、指定数量、入盒和顺序要求。请重新描述任务。')
    scores.push(count.score,first.score,retry.score,supported.score)
    retries.push(retry.label)
    if(count.label) {
      scores.push(box.score)
      rules.push({kind:kinds[i],count:count.label,bin:[i?'B':'A','A','B'][box.label]})
    }
    if(first.label) preferred.push(kinds[i])
  }
  const score=Math.min(...scores)
  if(score<textModel.threshold || preferred.length>1 || retries[0]!==retries[1] || !rules.length) throw Error(uncertain)
  const goal=goalOf({rules,priority:preferred[0]??'nearest'})
  const retryPolicy=['adaptive','recover','single'][retries[0]]
  const design=draftForGoal(goal,retryPolicy==='recover')
  design.reason=retryPolicy==='single'?'指令要求单次抓取，夹持失败时停止。':
    retryPolicy==='recover'?'按指令在夹持失败后近距复测并重抓。':'按模型读出的工件、数量和目标盒建立初始图。'
  return {design,interpretation:{goal,retryPolicy,minimumScore:score},
    explicitBins:Object.fromEntries(kinds.map((kind,i)=>[kind,[null,'A','B'][predictions[i][1].label]]))}
}

export function rankFeedbackVector(features) {
  const logits=dense(editWeights,'head',dense(editWeights,'hidden',features,true))
  return softmax(logits).map((score,i)=>({action:editNames[i],label:editLabels[editNames[i]],score}))
    .sort((a,b)=>b.score-a.score)
}

export function suggestEdits(design,feedback,retryPolicy) {
  const ranking=rankFeedbackVector(feedbackVector(design,feedback))
  if(design.sortBy) for(const item of ranking) item.label=({scan_block:'定向工件预先复测',scan_flange:'其余形状预先复测',scan_both:'全部工件预先复测'})[item.action]??item.label
  const eligible=ranking.filter(({action})=>{
    if(retryPolicy==='single' && !['keep','fix_bins'].includes(action)) return false
    if(action==='scan_block' || action==='scan_flange') return design.sortBy
      ? Object.keys(feedback.requestedByKind).some(k=>Boolean(TYPES[k].directional)===(action==='scan_block'))
      : design.rules.some(r=>r.kind===action.slice(5))
    return true
  })
  return {ranking,candidates:eligible.slice(0,2).filter(item=>item.action!=='keep')
    .map(item=>({design:editDesign(design,item.action),proposal:item}))}
}
