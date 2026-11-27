import { BIN_IDS, COLORS, TYPES, classTable, standardGoal } from '../policy/catalog.js'
import { goalOf } from './design.js'
import { firstDesign } from './offline.js'
import { draftForGoal } from './sorting-ops.js'

const dictionaries=new Map([TYPES,COLORS].map(table=>{
  const words=new Map(Object.entries(table).flatMap(([kind,item])=>item.aliases.map(alias=>[alias,kind])))
  return [table,{words,pattern:[...words.keys()].sort((a,b)=>b.length-a.length).join('|')}]
}))
const namesIn=(text,table)=>{
  const {words,pattern}=dictionaries.get(table)
  return [...new Set([...text.matchAll(new RegExp(pattern,'gi'))].map(m=>words.get(m[0].toLowerCase())))]
}
const colorMode=/(?:按|依照|根据|依|依据)(?:照)?(?:工件的?)?(?:颜色|色彩|色系|色)|六色/
const shapeMode=/(?:按|依照|根据|依|依据)(?:照)?(?:工件的?)?(?:形状|外形|类型|类别|种类)|六种形状/
export function catalogBasis(text,preferred) {
  const colors=namesIn(text,COLORS),shapes=namesIn(text,TYPES)
  const color=colors.length>0||colorMode.test(text), shape=shapes.length>0||shapeMode.test(text)
  if(color && shape) throw Error('每次选择一种分类依据。请分别写按颜色或按形状的任务。')
  if(color) return 'color'
  if(shapeMode.test(text)||shapes.some(s=>!['flange','block'].includes(s))||/\b[C-F]\b/i.test(text)||preferred==='shape'&&shapes.length) return 'shape'
  return shapes.length?(preferred==='color'?'shape':preferred??'classic'):preferred??'classic'
}

function decodeOffline(text) {
  const explicitBins={}
  const design=firstDesign(text,explicitBins)
  return {design,explicitBins,interpretation:{retryPolicy:/不要重试|失败就停止/.test(text)?'single':design.links.some(e=>e.to==='recover')?'recover':'adaptive'}}
}

// Bind the current workcell symbols to the entity and box slots of the
// trained encoder, then restore their original identities in the graph IR.
function readClause(text,table,decode) {
  const names=namesIn(text,table),boxes=[...new Set((text.match(/\b[A-F]\b/gi)??[]).map(s=>s.toUpperCase()))]
  if(!names.length||names.length>2||boxes.length>2) throw Error('请分句写明每类工件的数量与目标盒')
  const slots=['flange','block'],codes=['A','B']
  const {words,pattern}=dictionaries.get(table)
  const implicit=new Set()
  let canonical=text.replace(new RegExp('('+pattern+')(?:的?(?:工件|零件))?','gi'),(_,word)=>TYPES[slots[names.indexOf(words.get(word.toLowerCase()))]].name)
    .replace(/\b[A-F]\b/gi,b=>codes[boxes.indexOf(b.toUpperCase())])
    .replace(/(?<!放|送|归)入(?=\s*[AB])/g,'放入')
  // Expand telegraphic instructions such as “齿轮入 C 盒” into complete
  // clauses before encoding. Keep the original default bin for each symbol.
  const short=/(^|[，,。；;])\s*(先|再|首先|然后)?\s*(?:只把|只将|只|把|将)?(?:分拣|分|取|抓)?\s*([一二两三123])?\s*(?:件|个|枚)?\s*(圆法兰|定位块)\s*(?:(?:放入|放进|送入|归入|入|到|放|进|→)\s*([AB])\s*(?:号)?(?:料盒|盒子?|箱)?)?\s*(?=[，,。；;]|$)/g
  let expanded=false
  canonical=canonical.replace(short,(_,sep,order,n,name,box)=>{
    const i=name==='圆法兰'?0:1
    if(!box) implicit.add(slots[i])
    expanded=true
    return sep+(order??'')+'把'+(n??'三')+'个'+name+'放进 '+(box??codes[i])+' 盒'
  })
  if(expanded && names.length===1 && !/其余|其他|不要动/.test(canonical)) canonical=canonical.replace(/[。；;，,\s]+$/,'')+'，其他工件不要动。'
  const {design,explicitBins,interpretation}=decode(canonical)
  const restore=slot=>names[slots.indexOf(slot)]
  const rules=design.rules.map(r=>{
    const kind=restore(r.kind)
    if(!kind) throw Error('未能确定这条指令的工件类别，请分别写明目标')
    const code=implicit.has(r.kind)?null:explicitBins?.[r.kind]
    return {kind,bin:code?boxes[codes.indexOf(code)]??table[kind].bin:table[kind].bin,count:r.count}
  })
  return {rules,priority:restore(design.priority)??'nearest',...interpretation}
}

export function readCatalog(input,basis,decode=decodeOffline) {
  const table=classTable(basis)
  const text=input.normalize('NFKC').replace(colorMode,'').replace(shapeMode,'')
    .replace(/(?:六种颜色|六种形状|六类)(?:的)?/g,'').trim()
  if(/\b[G-Z]\b\s*(?:号)?[盒箱]|[盒箱]\s*\b[G-Z]\b|称重|重量|螺栓|螺丝|轴承|钻孔|焊|切割|堆叠|叠衣|折叠|按大小|尺寸|黑色|白色|粉色|棕色|银色|灰色|青色|透明/.test(text)) throw Error('指令包含工位当前无法识别的工件、属性或操作')
  const names=namesIn(text,table)
  let goal,retryPolicy,minimumScore
  if(!names.length) {
    const generic=text.replace(/(?:每类|各类|每种|各种)\s*(?:各)?[三3]\s*(?:件|个)/g,'')
      .replace(/各\s*[三3]\s*(?:件|个)/g,'')
    if(/\b[A-Z]\b|[0-9一二三四五六七八九十]\s*(?:件|个|枚)|除外|跳过/.test(generic)) throw Error('请明确数量或目标盒对应的工件类别')
    const retry=generic.match(/(?:抓偏|抓取失败|失败).{0,8}(?:重抓|重试|停止)|不要重试|失败就停止/)
    const stripped=generic.replace(retry?.[0]??'','').replace(/(?:放入|放进|送入|到|至)对应的?(?:料盒|盒子?)|优先做|请|帮我|把|将|所有|全部|整批|这些|的|随机|摆放|桌上|台上|工位上|桌面上?|工件|零部件|零件|分拣|分类|分别|整理|入盒|[，,。；;、\s]/g,'')
    if(stripped||!/(?:分拣|分类|整理|入盒|对应料盒)/.test(generic)) throw Error('请写明分拣要求，例如“按颜色分拣所有工件”')
    const parsed=decode('随机工件分拣'+(retry?'，'+retry[0]:''))
    ;({retryPolicy,minimumScore}=parsed.interpretation)
    goal=goalOf(standardGoal(basis))
  } else {
    const boxes=new Set(text.match(/\b[A-F]\b/gi))
    const chunks=names.length<=2 && boxes.size<=2?[text]:text.split(/[,，。；;\n]|然后|随后|再把|再将/).filter(v=>v.trim())
    const clauses=[],extra=[]
    for(const chunk of chunks) {
      if(namesIn(chunk,table).length) clauses.push(chunk)
      else if(/其余|其他|剩余|重试|重抓|抓偏|失败/.test(chunk)) extra.push(chunk)
      else throw Error('请分别写明每类工件及目标盒')
    }
    const readings=clauses.map(chunk=>readClause([chunk,...extra].join('，'),table,decode))
    const first=readings.map(c=>c.priority).filter(c=>c!=='nearest')
    if(new Set(first).size>1) throw Error('请指定唯一优先处理的类别')
    goal=goalOf({rules:readings.flatMap(c=>c.rules),priority:first[0]??'nearest',sortBy:basis})
    retryPolicy=readings[0].retryPolicy
    if(readings.some(c=>c.retryPolicy!==retryPolicy)) throw Error('请给整项任务指定一致的重试策略')
    if(readings.every(c=>Number.isFinite(c.minimumScore))) minimumScore=Math.min(...readings.map(c=>c.minimumScore))
  }
  return {design:draftForGoal(goal,retryPolicy==='recover'),interpretation:{goal,retryPolicy,minimumScore}}
}
