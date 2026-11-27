"""Audit the bundled weights against PyTorch and the shipping JS decision path."""
import argparse
import base64
import hashlib
import json
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import torch

from corpus import ASSETS, ROOT, dataset
from train_text import Encoder, encode, evaluate, predictions


def load_checkpoint(name):
    metadata = json.loads((ASSETS / name).read_text(encoding="utf-8"))
    digest = hashlib.sha256()
    tensors = {}
    for key, spec in metadata["weights"].items():
        raw = base64.b64decode(spec["data"], validate=True)
        digest.update(key.encode() + b"\0" + raw)
        arr = np.frombuffer(raw, dtype="<f4").reshape(spec["shape"]).copy()
        tensors[key] = torch.from_numpy(arr)
    assert digest.hexdigest() == metadata["sha256"]
    assert sum(v.numel() for v in tensors.values()) == metadata["parameters"]
    return metadata, tensors


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", type=Path, help="Optional cached rollouts.mjs result")
    args = ap.parse_args()
    torch.set_num_threads(2)
    model, state = load_checkpoint("text.json")
    edits, _ = load_checkpoint("edits.json")
    vocab = model["vocab"]
    net = Encoder(len(vocab), vocab.index("@T"), [vocab.index("@sep"), vocab.index("@next")])
    net.load_state_dict(state)
    seen = set()
    dataset("train", model["trainExamples"], seen)
    dataset("validation", model["validationExamples"], seen)
    sets = {"test": dataset("test", model["testExamples"], seen), "blind": dataset("blind", 1600, seen)}
    x, _ = encode(sets["test"], vocab)
    pred, conf = predictions(net, x)
    assert evaluate(sets["test"], pred, conf, model["threshold"]) == model["test"]
    reference = [{"text": row["text"], "labels": p.flatten().tolist(), "scores": c.flatten().tolist()}
                 for row, p, c in zip(sets["test"][::7], pred[::7], conf[::7])]
    with tempfile.TemporaryDirectory() as directory:
        phrases = Path(directory) / "phrases.json"
        phrases.write_text(json.dumps({"sets": sets, "reference": reference}, ensure_ascii=False), encoding="utf-8")
        episodes = args.data or Path(directory) / "episodes.json"
        if args.data is None:
            subprocess.run(["node", "scripts/specialist/rollouts.mjs", str(episodes)], cwd=ROOT, check=True)
        raw = subprocess.check_output(["node", "scripts/specialist/evaluate.mjs", str(phrases), str(episodes)], cwd=ROOT)
    result = json.loads(raw)
    assert all(edits["test"][k] == v for k, v in result["feedback"].items())
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
