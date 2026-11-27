import { goalOf, kindNames } from './design.js'
import {binExpression, draftForGoal, editDesign} from './sorting-ops.js'
import { TYPES } from '../policy/catalog.js'

const aliases = {flange:'圆法兰|法兰盘|法兰|圆环|圆形工件|flanges?',block:'定位块|方块|方形工件|方形块|blocks?'}
const anyKind='(?:'+Object.values(aliases).join('|')+')'
const wordKind=word=>Object.keys(aliases).find(k=>new RegExp('^(?:'+aliases[k]+')$','i').test(word))
const numeral=v=>({'一':1,'二':2,'两':2,'三':3,'四':4,'五':5,'六':6})[v] ?? Number(v)
const bins=part=>[...part.matchAll(/(?:料盒|盒子?|bin|box|料框|料箱|箱子?)\s*([AB])\b|\b([AB])\s*(?:号)?(?:料盒|盒子?|bin|box|料框|料箱|箱子?)|(?:放进|放入|送入|放到|归入|归|去|到|进|→|->)\s*([AB])(?=\s|$|[盒箱筐])/gi)].map(m=>(m[1]||m[2]||m[3]).toUpperCase())
const defaultRule=k=>({kind:k,bin:k==='flange'?'A':'B',count:3})

export function parseSorting(text,sourceBins) {
  const s=text.normalize('NFKC').trim()
  if(!s || s.length>1200) throw Error('请输入 1–1200 字的分拣任务')
  if(/焊|钻|切割|涂|叠|衣|温度|颜色|红色|蓝色|按重量|称重|堆叠|螺丝|螺栓|齿轮|[C-Z]\s*[号]?[盒箱]/.test(s)) throw Error('这项要求超出当前分拣工位的工件、料盒或技能')
  const rules=new Map(), explicitBins=new Map(), explicitCounts=new Map(), excluded=new Set()
  let priority='nearest'
  const preferred=s.match(new RegExp('(?:优先(?:处理|分拣|抓取|抓)?|先(?:将|把|处理|分拣|抓取|抓|捡)?)\\s*(?:[一二两三123][个件块枚]?)?\\s*('+anyKind+')|('+anyKind+')\\s*(?:优先|first)','i'))
  if(preferred) priority=wordKind(preferred[1]||preferred[2])
  for(const chunk of s.split(/[,，。；;、\n]|然后|随后|再把|再将|\band then\b/i)) {
    if(/(?:其余|剩余|剩下|其他).*(?:不动|不要动|原位|不处理|不抓)/.test(chunk)) continue
    const mentions=[...chunk.matchAll(new RegExp(anyKind,'gi'))]
    const orderedBins=chunk.includes('分别')?bins(chunk):[]
    if(orderedBins.length && orderedBins.length!==mentions.length) throw Error('请分别写明每类工件和对应料盒')
    for(const [i,m] of mentions.entries()) {
      const k=wordKind(m[0]), upto=mentions[i+1]?.index ?? chunk.length
      const prior=chunk.slice(i?mentions[i-1].index+mentions[i-1][0].length:0,m.index)
      const after=chunk.slice(m.index+m[0].length,upto)
      if(/(?:不(?:要)?(?:动|抓|取|碰|分拣|处理)|忽略|跳过)\s*$/.test(prior) || /^\s*(?:都)?(?:不动|不要动|不处理|保持原位)/.test(after)) {
        excluded.add(k)
        continue
      }
      const n=prior.match(/([一二两三四五六]|\d+)\s*(?:个|件|枚|块|只)?\s*$/) || after.match(/^\s*(?:共|取|只取|只放|选)?\s*([一二两三四五六]|\d+)\s*(?:个|件|枚|块|只)/)
      const forward=orderedBins.length?[orderedBins[i]]:bins(after)
      const box=forward[0] ?? (!i && /(?:装|放|收|存|接收|用于)/.test(prior)?bins(prior).at(-1):null)
      if(forward.length>1 || (box && explicitBins.has(k) && explicitBins.get(k)!==box)) throw Error('请明确'+kindNames[k]+'的唯一目标盒')
      if(n && explicitCounts.has(k) && explicitCounts.get(k)!==numeral(n[1])) throw Error('请明确'+kindNames[k]+'的数量')
      if(box) explicitBins.set(k,box)
      if(n) explicitCounts.set(k,numeral(n[1]))
      rules.set(k,{...defaultRule(k),bin:explicitBins.get(k)??defaultRule(k).bin,count:explicitCounts.get(k)??3})
    }
  }
  if(!rules.size) {
    if(!/(?:分拣|分类|sort)/i.test(s) || !/(?:工件|零件|随机|parts|pieces)/i.test(s) || bins(s).length) {
      throw Error('请说明圆法兰或定位块的分拣目标。自由表述也可以切换到模型生成')
    }
    for(const k of Object.keys(aliases)) if(!excluded.has(k)) rules.set(k,defaultRule(k))
  }
  if([...rules.keys()].some(k=>excluded.has(k))) throw Error('同一种工件同时被要求移动和保持原位')
  if(sourceBins) Object.assign(sourceBins,Object.fromEntries(explicitBins))
  return goalOf({rules:[...rules.values()],priority})
}

export function firstDesign(text,sourceBins) {
  return draftForGoal(parseSorting(text,sourceBins),/(?:失败|抓偏|偏差).{0,8}(?:重试|复测|重抓)/.test(text))
}

export function revisions(design,feedback) {
  const candidates=[]
  if(feedback.exits['verify.outside'] && design.bin_expr!==binExpression(design)) candidates.push(editDesign(design,'fix_bins'))
  const missed=Object.entries(feedback.missedKinds).filter(([,n])=>n>0).map(([kind])=>kind)
  if (!missed.length) return candidates
  if(design.links.find(e=>e.from==='grasp' && e.exit==='missed').to!=='recover') candidates.push(editDesign(design,'retry'))
  if(!design.links.some(e=>e.from==='gate')) {
    const groups=new Set(missed.map(k=>TYPES[k].directional?'block':'flange'))
    candidates.push(editDesign(design,groups.size===2?'scan_both':'scan_'+[...groups][0]))
  }
  return candidates
}
