import { parser } from '@lezer/python'
import { BIN_IDS, COLORS, TYPES } from '../policy/catalog.js'

// These workcell scripts are pure decisions over a finite set of sensor values.
// Interpret their Python expression tree without granting host or filesystem access.
function expression(source,input) {
  if (typeof source!=='string' || source.length>500 || /[\r\n]/.test(source)) throw Error('Python 表达式应为一行，最长 500 字符')
  const root=parser.parse(source).topNode
  if (root.firstChild?.name!=='ExpressionStatement' || root.firstChild.nextSibling) throw Error('需要单个 Python 表达式')
  function compile(node) {
    const children=[]
    for (let c=node.firstChild;c;c=c.nextSibling) children.push(c)
    const token=source.slice(node.from,node.to)
    switch(node.name) {
      case 'String': {
        const m=/^(['"])([A-Za-z_0-9]+)\1$/.exec(token)
        if (!m) break
        return ()=>m[2]
      }
      case 'Boolean': return ()=>token==='True'
      case 'VariableName':
        if (token===input) return kind=>kind
        break
      case 'ParenthesizedExpression':
        if (children.length===3 && children[2].name===')') return compile(children[1])
        break
      case 'ConditionalExpression': {
        if (children.length!==5 || children[1].name!=='if' || children[3].name!=='else') break
        const yes=compile(children[0]), test=compile(children[2]), no=compile(children[4])
        return kind=>test(kind) ? yes(kind) : no(kind)
      }
      case 'UnaryExpression':
        if (children.length===2 && children[0].name==='not') {
          const value=compile(children[1])
          return kind=>!value(kind)
        }
        break
      case 'BinaryExpression': {
        if (children.length!==3) break
        const a=compile(children[0]), b=compile(children[2])
        const op=source.slice(children[1].from,children[1].to)
        if (op==='==') return kind=>a(kind)===b(kind)
        if (op==='!=') return kind=>a(kind)!==b(kind)
        if (op==='and') return kind=>a(kind)&&b(kind)
        if (op==='or') return kind=>a(kind)||b(kind)
        break
      }
    }
    throw Error('分拣 Python 节点无法执行此语法：'+token.slice(0,65))
  }
  const stmt=root.firstChild
  if (!stmt.firstChild || stmt.firstChild.nextSibling) throw Error('无效的 Python 表达式')
  return compile(stmt.firstChild)
}

export const scriptPath = {classify:'scripts/choose_bin.py',gate:'scripts/check_pose.py'}
const fields = {classify:'bin_id',gate:'outcome'}

export function scriptSource(role, expr, input='part_kind') {
  const field=fields[role], isBin=role==='classify'
  if (!field) throw Error('未知脚本节点')
  return ['from typing import TypedDict','','','class Result(TypedDict):','    outcome: str',
    ...(isBin?['    bin_id: str']:[]),'','','def run(ctx, '+input+': str) -> Result:',
    '    '+field+' = '+expr,
    isBin?'    return {"outcome": "routed", "bin_id": bin_id}':'    return {"outcome": outcome}',''].join('\n')
}

export function compileScript(role,source) {
  const prefix='    '+fields[role]+' = '
  const expr=source.split('\n').find(line=>line.startsWith(prefix))?.slice(prefix.length)
  const input=role==='classify'&&source.includes('def run(ctx, part_color: str)')?'part_color':'part_kind'
  if (!expr || source!==scriptSource(role,expr,input)) throw Error('脚本与分拣节点的输入输出接口不一致')
  const evaluate=expression(expr,input)
  const isBin=role==='classify', allowed=isBin?BIN_IDS:['direct','refine']
  const run=args=>{
    const value=evaluate(args[input])
    if (!allowed.includes(value)) throw Error('脚本返回了未知值 '+String(value))
    return isBin ? {outcome:'routed',bin_id:value} : {outcome:value}
  }
  for(const value of Object.keys(input==='part_color'?COLORS:TYPES)) run({[input]:value})
  return run
}
