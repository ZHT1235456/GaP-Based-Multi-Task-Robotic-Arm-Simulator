"""Fit an edit ranker to paired counterfactual workcell runs."""
import argparse
import copy
import json
from pathlib import Path
import subprocess
import tempfile

import torch
from torch import nn

from corpus import ASSETS, ROOT
from weights import publish


class Ranker(nn.Module):
    def __init__(self, inputs, actions):
        super().__init__()
        self.hidden = nn.Linear(inputs, 32)
        self.head = nn.Linear(32, actions)

    def forward(self, x):
        return self.head(self.hidden(x).relu())


def evaluate(net, rows):
    with torch.no_grad():
        order = net(torch.tensor([r["x"] for r in rows])).argsort(1, descending=True).tolist()
    return {
        "episodes": len(rows),
        "top1": sum(k[0] == r["best"] for k, r in zip(order, rows)),
        "top2": sum(r["best"] in k[:2] for k, r in zip(order, rows)),
        "top1Ties": sum(k[0] in r["ties"] for k, r in zip(order, rows)),
        "top2Ties": sum(any(j in r["ties"] for j in k[:2]) for k, r in zip(order, rows)),
    }


def train(data):
    torch.set_num_threads(1)
    torch.manual_seed(7231)
    torch.use_deterministic_algorithms(True)
    rows = data["sets"]["train"]
    x = torch.tensor([r["x"] for r in rows])
    y = torch.tensor([r["best"] for r in rows])
    counts = y.bincount(minlength=len(data["actions"]))
    net = Ranker(x.shape[1], len(data["actions"]))
    loss = nn.CrossEntropyLoss(weight=(len(rows) / counts.clamp_min(1)).pow(.25))
    optimizer = torch.optim.AdamW(net.parameters(), lr=.004, weight_decay=.008)
    checkpoint = None
    best = (-1, -1)
    for epoch in range(180):
        for ix in torch.randperm(len(rows)).split(64):
            optimizer.zero_grad()
            loss(net(x[ix]), y[ix]).backward()
            optimizer.step()
        scores = evaluate(net, data["sets"]["validation"])
        key = (scores["top1"], scores["top2"])
        if key > best:
            best, checkpoint = key, copy.deepcopy(net.state_dict())
            best_epoch = epoch + 1
    net.load_state_dict(checkpoint)
    test_rows = data["sets"]["test"]
    metrics = evaluate(net, test_rows)
    majority = int(counts.argmax())
    metrics["trainMajorityOnTest"] = sum(r["best"] == majority for r in test_rows)
    metadata = {
        "version": 1, "architecture": "feedback-mlp", "features": data["features"],
        "actions": data["actions"], "layoutsPerEpisode": data["layoutsPerEpisode"],
        "splitStarts": data["splitStarts"], "episodes": {k: len(v) for k, v in data["sets"].items()},
        "trainActionCounts": counts.tolist(), "seed": 7231, "bestEpoch": best_epoch, "test": metrics,
    }
    publish(ASSETS / "edits.json", checkpoint, metadata)
    print("Published feedback ranker", metrics)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, help="Reuse the JSON produced by rollouts.mjs")
    args = parser.parse_args()
    if args.data:
        train(json.loads(args.data.read_text(encoding="utf-8")))
    else:
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "episodes.json"
            subprocess.run(["node", "scripts/specialist/rollouts.mjs", str(path)], cwd=ROOT, check=True)
            train(json.loads(path.read_text(encoding="utf-8")))
