"""Train the entity-conditioned Chinese instruction encoder from scratch on CPU."""
import argparse
import copy
import json
import math
import time
from pathlib import Path

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

from corpus import ASSETS, DEFAULT, dataset, tokenize
from weights import publish

SIZES = [4,3,2,3,2]  # quantity, destination, priority, retry policy, supported
ENTITIES = ["flange","block"]


def focused(tokens, index):
    own=["@F","@K"][index]
    return ["@T" if t==own else "@O" if t in ("@F","@K") else t for t in tokens]


def encode(rows, vocab):
    index={s:i for i,s in enumerate(vocab)}
    texts, labels=[], []
    for row in rows:
        tokens=tokenize(row["text"])
        for i,k in enumerate(ENTITIES):
            texts.append([index.get(t,1) for t in focused(tokens,i)])
            count,box=row["rules"].get(k,[0,"default"])
            labels.append([count,["default","A","B"].index(box) if count else -100,
                           int(row["priority"]==k),row["retry"],1] if row["valid"] else [-100]*4+[0])
    x=torch.zeros((len(texts),max(map(len,texts))),dtype=torch.long)
    for i,t in enumerate(texts): x[i,:len(t)]=torch.tensor(t)
    return x,torch.tensor(labels,dtype=torch.long)


class Encoder(nn.Module):
    def __init__(self, vocab_size, target, separators):
        super().__init__()
        self.target=target
        self.separators=separators
        self.emb=nn.Embedding(vocab_size,16,padding_idx=0)
        self.c1=nn.Conv1d(18,32,5,padding=2)
        self.c2=nn.Conv1d(32,32,5,padding=4,dilation=2)
        self.c3=nn.Conv1d(32,32,3,padding=4,dilation=4)
        self.hidden=nn.Linear(64,48)
        self.head=nn.Linear(48,sum(SIZES))

    def forward(self,tokens):
        mask=(tokens!=0).unsqueeze(1)
        focus=(tokens==self.target).unsqueeze(1)
        # Mark relative scope. Token identities and semantic decisions remain learned.
        clauses=((tokens==self.separators[0]) | (tokens==self.separators[1])).long().cumsum(1)
        same=(clauses.unsqueeze(2)==clauses.unsqueeze(1))
        relevant=(same & focus).any(2).unsqueeze(1)*mask
        embedded=self.emb(tokens).transpose(1,2)
        embedded=torch.cat([embedded,focus.float(),relevant.float()],dim=1)
        h=F.relu(self.c1(embedded))*mask
        h=(h+F.relu(self.c2(h)))*mask
        h=(h+F.relu(self.c3(h)))*mask
        local=(h*focus).sum(2)/focus.sum(2).clamp_min(1)
        return self.head(F.relu(self.hidden(torch.cat([h.max(2).values,local],dim=1))))


def predictions(model,x):
    model.eval()
    with torch.no_grad():
        out=torch.cat([model(b) for b in x.split(256)])
        p=[s.softmax(1) for s in out.split(SIZES,dim=1)]
        return np.stack([h.argmax(1).numpy() for h in p],1).reshape(-1,2,5), np.stack(
            [h.max(1).values.numpy() for h in p],1).reshape(-1,2,5)


def evaluate(rows,pred,confidence,threshold):
    ok_total=accepted=correct=unsupported=rejected_bad=0
    for r,labels,scores in zip(rows,pred,confidence):
        bins={"A":0,"B":0}
        rules={}
        certain=True
        for i,k in enumerate(ENTITIES):
            count,box,prio,retry,support=map(int,labels[i])
            used=[0,2,3,4]+([1] if count else [])
            certain &= support==1 and min(scores[i,used])>=threshold
            if count:
                target=[DEFAULT[k],"A","B"][box]
                rules[k]=[count,target]
                bins[target]+=count
        first=[k for k,p in zip(ENTITIES,labels[:,2]) if p]
        certain &= (len(first)<=1 and bool(rules) and max(bins.values())<=3
                    and labels[0,3]==labels[1,3] and all(k in rules for k in first))
        if not r["valid"]:
            unsupported+=1
            rejected_bad+=int(not certain)
            continue
        ok_total+=1
        true_rules={k:[n,DEFAULT[k] if b=="default" else b] for k,(n,b) in r["rules"].items()}
        exact=(rules==true_rules and (first or ["nearest"])[0]==r["priority"] and labels[0,3]==r["retry"])
        accepted+=int(certain)
        correct+=int(certain and exact)
    return {"valid":ok_total,"accepted":accepted,"exact":correct,
            "unsupported":unsupported,"rejectedUnsupported":rejected_bad}


def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--epochs",type=int,default=24)
    ap.add_argument("--train-size",type=int,default=20000)
    ap.add_argument("--eval-out",type=Path)
    args=ap.parse_args()
    start=time.time()
    torch.set_num_threads(3)
    torch.manual_seed(4627)
    torch.use_deterministic_algorithms(True)
    seen=set()
    train=dataset("train",args.train_size,seen)
    val=dataset("validation",1100,seen)
    test=dataset("test",1100,seen)
    vocab=["@pad","@unknown"]+sorted(set(t for r in train for i in range(2) for t in focused(tokenize(r["text"]),i)))
    x,y=encode(train,vocab)
    vx,_=encode(val,vocab)
    tx,_=encode(test,vocab)
    net=Encoder(len(vocab),vocab.index("@T"),[vocab.index("@sep"),vocab.index("@next")])
    incidental=torch.tensor([not (s.startswith("@") or s in ("a","b")) for s in vocab])
    optimizer=torch.optim.AdamW(net.parameters(),lr=.0025,weight_decay=.004)
    best=None; best_score=-1; best_epoch=0
    print(f"text rows {len(train)} + {len(val)} + {len(test)}, vocabulary {len(vocab)}, training on CPU",flush=True)
    lengths=(x!=0).sum(1)
    for epoch in range(args.epochs):
        net.train()
        optimizer.param_groups[0]["lr"]=.0003+.0022*(1+math.cos(math.pi*epoch/args.epochs))/2
        for ix in torch.randperm(len(y)).split(160):
            batch=x[ix,:lengths[ix].max()]
            noise=(torch.rand(batch.shape)<.22) & incidental[batch]
            batch=batch.masked_fill(noise,1)
            logits=net(batch)
            heads=logits.split(SIZES,dim=1)
            loss=sum(F.cross_entropy(h,y[ix,i],ignore_index=-100) for i,h in enumerate(heads))
            optimizer.zero_grad()
            loss.backward()
            torch.nn.utils.clip_grad_norm_(net.parameters(),4)
            optimizer.step()
        pred,conf=predictions(net,vx)
        m=evaluate(val,pred,conf,.5)
        score=(m["exact"]+m["rejectedUnsupported"])/len(val)
        if score>best_score:
            best_score,best,best_epoch=score,copy.deepcopy(net.state_dict()),epoch+1
        if epoch==0 or (epoch+1)%3==0:
            print(f"epoch {epoch+1}: validation exact incl rejection {score:.4f}, {time.time()-start:.0f}s",flush=True)
        if epoch+1>=14 and epoch+1-best_epoch>=6: break
    net.load_state_dict(best)
    vp,vc=predictions(net,vx)
    candidates=[.58,.66,.74,.82,.88,.93,.96]
    def calibration(t):
        m=evaluate(val,vp,vc,t)
        false=m["accepted"]-m["exact"]+m["unsupported"]-m["rejectedUnsupported"]
        return m["exact"]-7*false
    threshold=max(candidates,key=calibration)
    tp,tc=predictions(net,tx)
    stats=evaluate(test,tp,tc,threshold)
    metadata={"version":1,"architecture":"target-conditioned-char-cnn","vocab":vocab,
              "threshold":threshold,"maxTokens":96,"trainExamples":len(train),"validationExamples":len(val),
              "testExamples":len(test),"test":stats,"bestEpoch":best_epoch,"seed":4627}
    publish(ASSETS/"text.json",best,metadata)
    if args.eval_out:
        args.eval_out.write_text(json.dumps(test,ensure_ascii=False),encoding="utf-8")
    print("published text",stats,"threshold",threshold,"elapsed",round(time.time()-start,1),flush=True)


if __name__=="__main__": main()
