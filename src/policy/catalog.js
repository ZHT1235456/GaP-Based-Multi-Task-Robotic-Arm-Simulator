export const TYPES={
  flange:{name:'圆法兰',prefix:'F',bin:'A',width:.082,depth:.082,height:.034,round:true,aliases:['圆形法兰盘','圆法兰盘','圆法兰','法兰盘','法兰件','法兰','圆环','圆形工件','flanges','flange']},
  block:{name:'定位块',prefix:'B',bin:'B',width:.087,depth:.052,height:.043,directional:true,aliases:['方形定位块','定位方块','定位块','定位件','方形块','方形工件','方块','blocks','block']},
  nut:{name:'六角螺母',prefix:'N',bin:'C',width:.080,depth:.070,height:.039,aliases:['六角螺母','六角螺帽','六角件','螺母','螺帽','nuts','nut']},
  gear:{name:'齿轮',prefix:'G',bin:'D',width:.086,depth:.086,height:.026,round:true,aliases:['直齿轮','小齿轮','齿轮','gears','gear']},
  triangle:{name:'三角板',prefix:'T',bin:'E',width:.084,depth:.068,height:.030,directional:true,aliases:['三角形板','三角形工件','三角形','三角板','三角件','三角块','triangles','triangle']},
  sleeve:{name:'轴套',prefix:'S',bin:'F',width:.066,depth:.066,height:.058,round:true,aliases:['圆柱轴套','圆柱套','套筒','衬套','轴套','sleeves','sleeve']},
}
export const COLORS={
  orange:{name:'橙色',hex:'#e78028',bin:'A',aliases:['橙色','橘色','橙','橘','orange']},
  green:{name:'绿色',hex:'#199867',bin:'B',aliases:['青绿色','青绿','绿色','绿','green']},
  yellow:{name:'黄色',hex:'#eabd27',bin:'C',aliases:['金黄色','黄色','金黄','黄','yellow']},
  blue:{name:'蓝色',hex:'#3076d4',bin:'D',aliases:['蓝色','蓝','blue']},
  purple:{name:'紫色',hex:'#9d5dd4',bin:'E',aliases:['紫色','紫','purple']},
  red:{name:'红色',hex:'#d94757',bin:'F',aliases:['红色','红','red']},
}
export const classicKinds=['flange','block']
export const BIN_IDS=Object.values(COLORS).map(color=>color.bin)
export const basisNames={shape:'按形状',color:'按颜色',classic:'经典双类'}
export const classTable=basis=>basis==='color'?COLORS:TYPES
export const classOf=(p,goal)=>goal?.sortBy==='color'?p.color:p.type
export const binFor=(p,goal)=>goal.rules.find(r=>r.kind===classOf(p,goal))?.bin
const radial=(sides,r)=>Array.from({length:sides},(_,i)=>[r*Math.cos(2*Math.PI*i/sides),r*Math.sin(2*Math.PI*i/sides)])
const outlines={
  flange:{outer:radial(64,.041),holes:[[0,0,.013],...radial(4,.027).map(([x,y])=>[x,y,.0047])]},
  block:{outer:[[-.0355,-.026],[.0355,-.026],[.0435,-.018],[.0435,.018],[.0355,.026],[-.0355,.026],[-.0435,.018],[-.0435,-.018]],holes:[[-.024,0,.0062],[.024,0,.0062]]},
  nut:{outer:radial(6,.040),holes:[[0,0,.0195]]},
  gear:{outer:Array.from({length:48},(_,i)=>{
    const a=i*Math.PI/24,r=[.034,.043,.043,.034][i%4]
    return [r*Math.cos(a),r*Math.sin(a)]
  }),holes:[[0,0,.012]]},
  triangle:{outer:[[-.042,-.032],[.042,-.032],[.002,.036],[-.002,.036]],holes:[[-.025,-.021,.005],[.025,-.021,.005],[0,.015,.005]]},
  sleeve:{outer:radial(64,.033),holes:[[0,0,.014]]},
}
export const outlineOf=type=>outlines[type]
export function standardGoal(basis='classic') {
  const table=classTable(basis)
  const keys=basis==='classic'?classicKinds:Object.keys(table)
  return {rules:keys.map(kind=>({kind,bin:table[kind].bin,count:3})),priority:'nearest',...(basis==='classic'?{}:{sortBy:basis})}
}
export function shuffle(items,random) {
  for(let i=items.length-1;i>0;i--) {
    const j=Math.floor(random()*(i+1))
    ;[items[i],items[j]]=[items[j],items[i]]
  }
  return items
}

// A seeded Latin rectangle gives every color three different shapes and
// every shape three different colors, with exactly three parts per class.
export function expandedStock(random) {
  const palette=shuffle(Object.keys(COLORS),random)
  const shifts=shuffle(palette.map((_,i)=>i),random).slice(0,3)
  return Object.keys(TYPES).flatMap((type,i)=>shifts.map((n,j)=>({
    type,color:palette[(i+n)%palette.length],serial:j+1,id:TYPES[type].prefix+'-0'+(j+1),
  })))
}
