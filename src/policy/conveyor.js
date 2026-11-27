import { HOME, TYPES, fitsBin, measure, seededRandom } from './workcell.js'
import { toSe3 } from './graph.js'
import { binFor, classOf, classicKinds, expandedStock, shuffle, standardGoal } from './catalog.js'

export const BELT={start:-.69, sensor:-.19, end:.185, z:.17, width:.22, deck:.068}
export const BELT_SPEEDS=[45,85,140]
export const DEFAULT_LINE={speed:85,continuous:false}
export const FEED_RACK={x:-.56,z:.445,spacing:.124,capacity:6}
export function stagedParts(sim) {
  if(!sim.line||!sim.goal.sortBy) return new Map()
  const {x,z,spacing,capacity}=FEED_RACK
  return new Map(sim.parts.filter(p=>p.lineState==='waiting').slice(0,capacity).map((p,i)=>[p.id,
    {x:x+((capacity-1)/2-i)*spacing,z,y:.018+TYPES[p.type].height/2,yaw:p.yaw}]))
}
export const defaultLineGoal=standardGoal()
export const LINE_NODES={
  feed:{title:'等待来料',info:'上料器按任务备料，输送带将下一件送到光电定位点并停带',icon:'route'},
  observe:{title:'检测来料',info:'按光电传感器送来的工件编号读取类别和位姿',icon:'scan'},
  reject:{title:'放行漏分件',info:'松开定位点，让未抓取的工件随带进入末端回收口',icon:'box'},
  exchange:{title:'批次复核',info:'核对本批数量和实际入盒位置。连续供料时模拟更换空盒并开始下一批',icon:'checkBox'},
}
const epsilon=1e-8

export function lineSettings(value={}) {
  return {speed:BELT_SPEEDS.includes(value?.speed)?value.speed:DEFAULT_LINE.speed,continuous:value?.continuous===true}
}

export function lineRequest(text,station,options) {
  const keyword=/(?:流水线|输送线|传送带|输送带)/
  const useLine=station==='conveyor'||keyword.test(text)
  if(!useLine) return {station:'sorting',instruction:text}
  if(/不停带|不停机抓取|运动中抓取|边走边抓|不停顿/.test(text)) throw Error('当前流水线在光电定位点停带抓取，请使用定位分拣任务。')
  const settings=lineSettings(options)
  const speed=text.match(/(\d+(?:\.\d+)?)\s*(?:mm\s*\/\s*s|毫米\s*(?:\/|每)\s*秒)/i)
  if(speed) {
    if(!BELT_SPEEDS.includes(Number(speed[1]))) throw Error('可选带速为 45、85 或 140 mm/s')
    settings.speed=Number(speed[1])
  }
  const repeat=/连续(?:供料|运行|分拣|上料)|循环(?:供料|运行|分拣|上料)/
  if(repeat.test(text)) settings.continuous=true
  let instruction=text.replace(/(?:在|从)?(?:这条)?(?:流水线|输送线|传送带|输送带)(?:上面?的?|的)?/g,'')
    .replace(/连续(?:供料|运行|上料)|循环(?:供料|运行|上料)/g,'').replace(/(?:连续|循环)分拣/g,'分拣')
  if(speed) instruction=instruction.replace(/(?:带速|速度)?\s*\d+(?:\.\d+)?\s*(?:mm\s*\/\s*s|毫米\s*(?:\/|每)\s*秒)/ig,'')
  instruction=instruction.trim().replace(/^[，,。；;\s]+|[，,。；;\s]+$/g,'')
  if(/^(?:随机)?(?:工件)?(?:分拣|分类)?$/.test(instruction)) instruction='随机工件分拣'
  return {station:'conveyor',instruction,settings}
}

function manifest(seed,goal,batch) {
  const batchSeed=seed+Math.imul(batch-1,2654435761)
  const random=seededRandom(batchSeed)
  const counts=Object.fromEntries(goal.rules.map(r=>[r.kind,r.count]))
  // Sample the same stock before selecting a recipe, so changing the rule
  // order, requested bins or subset cannot change an individual part's pose.
  const items=goal.sortBy?expandedStock(seededRandom(batchSeed^0x61b1c8)):
    classicKinds.flatMap(type=>Array.from({length:3},(_,i)=>({type,id:TYPES[type].prefix+'-0'+(i+1),
      color:type==='flange'?'orange':'green',serial:i+1})))
  const seen={},selected=new Set()
  const stock=items.map(item=>{
    const kind=classOf(item,goal)
    seen[kind]=(seen[kind]??0)+1
    if(seen[kind]<=counts[kind]) selected.add(item.id)
    return {...item,x:BELT.start,z:BELT.z+(random()-.5)*.065,y:BELT.deck+TYPES[item.type].height/2,
    yaw:(random()-.5)*Math.PI,sorted:false,lineState:'waiting',
    }
  })
  const parts=shuffle(stock,random).filter(p=>selected.has(p.id))
  if(goal.priority!=='nearest') parts.sort((a,b)=>Number(classOf(b,goal)===goal.priority)-Number(classOf(a,goal)===goal.priority))
  let distance=0
  for(const part of parts) {
    part.entry=distance
    distance+=.195+random()*.045
  }
  return parts
}

// Positions depend on encoder travel, independent of the rendering frame interval.
export class ConveyorLine {
  constructor(seed,goal=defaultLineGoal,settings={}) {
    this.seed=seed
    this.goal=goal
    this.settings=lineSettings(settings)
    this.batch=1
    this.previous={fed:0,placed:0,missed:0}
    this.load()
  }
  load() {
    this.travel=this.goal.sortBy ? .44 : 0
    this.parts=manifest(this.seed,this.goal,this.batch)
    this.advance(0)
  }
  get next() {return this.parts.find(p=>p.lineState==='waiting'||p.lineState==='belt')}
  get atSensor() {const p=this.next;return Boolean(p && p.x>=BELT.sensor-epsilon)}
  get held() {return this.parts.some(p=>p.lineState==='held')}
  get fed() {return this.parts.filter(p=>p.lineState!=='waiting').length}
  get placed() {return this.parts.filter(p=>p.sorted).length}
  get missed() {return this.parts.filter(p=>p.lineState==='rejected').length}
  get totals() {return {fed:this.previous.fed+this.fed,placed:this.previous.placed+this.placed,missed:this.previous.missed+this.missed}}
  remainingTravel() {
    if(this.held) return 0
    const next=this.next
    if(next) return Math.max(0,next.entry+BELT.sensor-BELT.start-this.travel)
    return this.parts.reduce((distance,p)=>p.lineState==='rejecting'?Math.max(distance,p.entry+BELT.end-BELT.start-this.travel):distance,0)
  }
  advance(seconds) {
    this.travel+=Math.min(this.remainingTravel(),seconds*this.settings.speed/1000)
    for(const part of this.parts) {
      if(part.lineState==='waiting' && this.travel>=part.entry-epsilon) part.lineState='belt'
      if(part.lineState!=='belt' && part.lineState!=='rejecting') continue
      part.x=BELT.start+this.travel-part.entry
      if(part.lineState==='rejecting' && part.x>=BELT.end-epsilon) part.lineState='rejected'
    }
  }
  verified() {
    return this.parts.every(p=>p.sorted && fitsBin(p,this.parts,binFor(p,this.goal)))
  }
  exchange() {
    this.previous=this.totals
    this.batch++
    this.load()
  }
}

export const lineSkills={
  'line.feed'(s) {
    const line=s.line
    s.target=null
    s.problem=''
    s.wait(Math.max(.035,line.remainingTravel()/(line.settings.speed/1000)))
    return ()=>{
      if(!line.next) return {outcome:'empty',part_id:''}
      if(!line.atSensor) throw Error('工件尚未到达光电定位点')
      s.target=line.next
      s.note('feed',s.target.id+' 触发光电传感器，输送带定位停止')
      return {outcome:'arrived',part_id:s.target.id}
    }
  },
  'line.inspect'(s,{part_id}) {
    if(!s.line.atSensor || s.line.next?.id!==part_id) throw Error('检测编号与定位点的实物不一致')
    s.target=s.line.next
    s.attempts=0
    s.wait(.30)
    return ()=>({outcome:'found',target_pose:toSe3(measure(s.target,false,s.sensor)),part_kind:s.target.type,part_color:s.target.color})
  },
  'line.reject'(s) {
    if(s.target.lineState!=='belt') throw Error('回收口只能接收带上尚未抓取的工件')
    s.move({gap:HOME.gap,y:Math.max(s.tool.y,.17)})
    return ()=>{
      s.target.lineState='rejecting'
      s.note('reject',s.target.id+' 放行至输送带末端回收口','warning')
      return {outcome:'passed'}
    }
  },
  'line.exchange'(s) {
    const line=s.line
    const ok=line.verified()
    s.move(HOME)
    if(line.settings.continuous) s.wait(1.1)
    return ()=>{
      s.problem=ok?'':'第 '+line.batch+' 批有 '+line.missed+' 件漏分'
      s.note('exchange','第 '+line.batch+' 批复核，入盒 '+line.placed+' 件，漏分 '+line.missed+' 件',ok?'success':'warning')
      if(!line.settings.continuous) return {outcome:ok?'complete':'short'}
      line.exchange()
      s.parts=line.parts
      s.note('exchange','空盒就位，开始第 '+line.batch+' 批供料')
      s.trimContinuousHistory()
      return {outcome:'again'}
    }
  },
}

// Adapt a freshly built sorting workflow. The executor, graph inspector and ZIP
// all consume this same graph, including the feeder's actual part_id connection.
export function conveyorGraph(graph,goal=defaultLineGoal,options={}) {
  graph.meta={...graph.meta,name:'conveyor_sorting',station:'conveyor',workcell_goal:structuredClone(goal),line_settings:lineSettings(options)}
  graph.edges=[['START','feed']]
  function stage(id,tool,mapping,outputs) {
    graph.nodes[id]={type:'subgraph',ref:id}
    graph.subgraphs[id]={skill:'conveyor-'+id,nodes:{call:{type:'tool',tool}},edges:[['START','call'],['call','END']],
      ...(outputs?{outputs}:{}),exit:{router_field:'outcome',success_values:Object.keys(mapping)},on_error:'fault'}
    graph.conditional_edges[id]={router_field:'exit',mapping:{...mapping,fault:'abort'}}
  }
  stage('feed','line.feed',{arrived:'observe',empty:'exchange'},{part_id:{$ref:'call.part_id'}})
  stage('reject','line.reject',{passed:'feed'})
  stage('exchange','line.exchange',{complete:'done',short:'abort',again:'feed'})
  const look=graph.subgraphs[graph.nodes.observe.ref]
  look.inputs={part_id:'str'}
  look.nodes.call={type:'tool',tool:'line.inspect',inputs:{part_id:{$ref:'in.part_id'}}}
  look.exit.success_values=['found']
  const route=id=>graph.conditional_edges[id].mapping
  delete route('observe').clear
  route('verify').inside='feed'
  route('plan').unreachable='reject'
  if(route('grasp').missed==='abort') route('grasp').missed='reject'
  if(graph.nodes.recover) route('recover').exhausted='reject'
  return graph
}
