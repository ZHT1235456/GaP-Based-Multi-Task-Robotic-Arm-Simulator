"""Manufacture labeled utterances from physical task goals, never from a parser."""
import json
import random
import re
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "src/generation/specialist"
TERMS = json.loads((ASSETS / "terms.json").read_text(encoding="utf-8"))
LEXICON = sorted(((word.lower(), tag) for tag, words in TERMS.items() for word in words),
                 key=lambda item: -len(item[0]))
PATTERN = re.compile("|".join(re.escape(w) for w, _ in LEXICON) + "|.", re.S)
LOOKUP = dict(LEXICON)
NAMES = {"flange": TERMS["@F"][:-2], "block": TERMS["@K"][:-2]}
DEFAULT = {"flange": "A", "block": "B"}
CLAUSES = {
    "train": ["把{qn}{k}{v}{b}", "{qn}{k}{v}{b}", "{k}取{n}，送入{b}",
              "{b}装{qn}{k}", "往{b}放{qn}{k}", "将{qn}{k}分配至{b}",
              "{k}需要{n}，目的地是{b}", "拿{qn}{k}去{b}",
              "请用{b}收{qn}{k}", "{qn}{k}归{b}", "选{qn}{k}移入{b}",
              "让{b}负责接收{qn}{k}", "把{b}用来装{qn}{k}", "在{b}内放{qn}{k}",
              "挑{qn}{k}送去{b}", "{k}拣出{n}，然后送往{b}", "将{b}作为{qn}{k}的目的地",
              "{k}取{n}放入{b}", "要在{b}一侧收下{qn}{k}"],
    "validation": ["让{qn}{k}{v}{b}", "{b}这边收{qn}{k}", "取出{qn}{k}放进{b}"],
    "test": ["请把{qn}{k}收纳到{b}", "给{b}配{qn}{k}", "{k}拿{n}放到{b}",
             "{b}里装上{qn}{k}"],
    "blind": ["请让{qn}{k}进入{b}", "{b}里收下{qn}{k}", "从桌面拿起{qn}{k}送往{b}",
              "{k}选{n}归入{b}"],
}
GENERIC = {
    "train": ["把工件按类别分拣", "按默认规则处理随机工件", "随机工件分拣", "法兰和定位块按默认料盒分类",
              "请分拣所有随机摆放的工件", "按默认料盒给零件归类", "把桌面上的工件分拣入盒", "处理这批随机摆放的零件，分类"],
    "validation": ["桌面工件按默认去向分类", "把这些随机零件按类别放好"],
    "test": ["把这批工件按默认料盒分拣好", "将随机摆放的两类零件分类入盒"],
    "blind": ["请给桌面上的随机零件按类归放", "把这批散放的工件分拣到各自的盒子"],
}
BAD_ACTIONS = {
    "train": ["钻孔","焊接","涂漆","加热","折叠","称重","切割","拧螺丝","打标","磨平","喷漆","检测电压"],
    "validation": ["焊牢","磨削","安装轴承","消毒"],
    "test": ["铆接","打磨","拧紧螺母","给零件充电"],
    "blind": ["锯断","开槽","挤压成型","印上编号"],
}


def tokenize(text):
    text = "".join(unicodedata.normalize("NFKC", text).lower().split())
    return [LOOKUP.get(m[0], m[0]) for m in PATTERN.finditer(text)]


def clause(rng, split, kind, count, box):
    name = rng.choice(NAMES[kind])
    if rng.random()<.14: name=rng.choice(["桌面上的","散放的","随机摆放的","这批","台面上的"])+name
    n = rng.choice({1:["一","1"], 2:["两","二","2"], 3:["三","3"]}[count]) + rng.choice(["件","个","枚"])
    qn = rng.choice([n, n, "", "所有", "全部的"]) if count == 3 else n
    if box is None:
        return rng.choice(["分拣{qn}{k}", "取{qn}{k}按默认料盒放置", "{qn}{k}按常规分拣"]).format(qn=qn, k=name)
    b = rng.choice([box+"盒", box+"号料盒", "料盒"+box, box+"箱", box+" 盒"])
    return rng.choice(CLAUSES[split]).format(qn=qn, n=n, k=name, b=b, v=rng.choice(TERMS["@move"][:25]))


def make_example(rng, split):
    kinds = rng.sample(["flange","block"], rng.choice([1,2,2]))
    counts = {k:rng.randint(1,3) for k in kinds}
    boxes = {k:rng.choice(["A","B",None]) for k in kinds}
    rules = {k:[counts[k],boxes[k] or "default"] for k in kinds}
    occupied = {b:sum(counts[k] for k in kinds if (boxes[k] or DEFAULT[k]) == b) for b in "AB"}
    if max(occupied.values()) > 3:
        return None
    sep = rng.choice(["，","；",",","。"])
    clauses = [clause(rng,split,k,counts[k],boxes[k]) for k in kinds]
    first = "nearest"
    if len(kinds)==2:
        arrangement = rng.randrange(7)
        if arrangement <= 2:
            first = kinds[0]
            text = rng.choice(["先","首先","优先处理"]) + clauses[0] + rng.choice([sep,sep,""]) + rng.choice(["再","然后","随后"]) + clauses[1]
        elif arrangement == 3:
            first = rng.choice(kinds)
            text = sep.join(clauses)+sep+rng.choice(NAMES[first])+"优先"
        elif arrangement == 4 and all(boxes.values()):
            lhs = [(rng.choice(["","所有","三件"]) if counts[k]==3 else str(counts[k])+"件")+rng.choice(NAMES[k]) for k in kinds]
            text = rng.choice(["把","将","请把",""]) + rng.choice(["和","与","、"]).join(lhs) + rng.choice(["分别放入","分别送进","分别归入"]) + boxes[kinds[0]]+"盒和"+boxes[kinds[1]]+"盒"
        else:
            text = sep.join(clauses)
    else:
        text = rng.choice(["", "只", "仅", "只需要"]) + clauses[0]
        if rng.random()<.47:
            other = "flange" if kinds[0]=="block" else "block"
            name = rng.choice(NAMES[other])
            hold = rng.choice([name+"保持原位", "不要动"+name, "其余工件不动"])
            text = (hold+sep+text) if rng.random()<.35 else (text+sep+hold)
    if rng.random()<.055:
        if split=="train" and rng.random()<.65:
            objects=rng.choice(["这批","随机摆放的","桌上的","随机","这些","台面上的",""])+rng.choice(["工件","零件"])
            verb=rng.choice(["分拣","分类","按默认料盒分拣","按类别归类"])
            text=rng.choice(["把"+objects+verb+"好","给"+objects+verb,verb+objects,objects+verb])
        else: text=rng.choice(GENERIC[split])
        first="nearest"
        rules={k:[3,"default"] for k in DEFAULT}
    retry = int(rng.random()<.14)
    if retry:
        text += sep+rng.choice(["抓偏了就重抓","失败后重试","没抓稳就再试一次","夹持失败时重新抓取"])
    elif rng.random()<.08:
        retry=2
        text+=sep+rng.choice(TERMS["@noretry"])
    if rng.random()<.35:
        text=rng.choice(["请","这次","在桌面上","请机械臂","任务是","麻烦","我想让机械臂","请帮我","优先做"]) + text
    if rng.random()<.16:
        text+=sep+rng.choice(["其余工件保持原位","其他不动","完成后结束"])
    valid = int(rng.random()>.16)
    if not valid:
        action=rng.choice(BAD_ACTIONS[split])
        text=rng.choice([text+sep+"然后"+action,"请"+action+rng.choice(NAMES[rng.choice(kinds)]),
                         text+sep+"按重量排序", "把四件定位块放入A盒","圆法兰放入C盒",
                         "把齿轮和螺栓装进B盒",text+sep+"还要对所有工件"+action,
                         "今天的会议什么时候开始","把红色的放入A盒，蓝色的放进B盒","把圆法兰堆叠起来",
                         "不要把"+rng.choice(NAMES[rng.choice(kinds)])+"放入"+rng.choice(["A","B"])+"盒",
                         text+sep+"再操作相机"+action, "把"+rng.choice(["轴承","齿轮","螺母","衣服"])+"送入"+rng.choice(["A","B"])+"盒"])
    return {"text":text,"rules":rules,"priority":first,"retry":retry,"valid":valid}


def dataset(split, size, excluded):
    rng=random.Random({"train":5139,"validation":8243,"test":30451,"blind":79141}[split])
    rows=[]
    while len(rows)<size:
        row=make_example(rng,split)
        if row is None: continue
        tokens=tokenize(row["text"])
        key=tuple(tokens)
        if key in excluded or len(tokens)>85: continue
        excluded.add(key)
        rows.append(row)
    return rows
