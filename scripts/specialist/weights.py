import base64
import hashlib
import json
from pathlib import Path

import numpy as np


def publish(path: Path, state: dict, metadata: dict):
    arrays = {}
    digest = hashlib.sha256()
    for name, tensor in state.items():
        a = np.asarray(tensor.detach().cpu(), dtype="<f4", order="C")
        data = a.tobytes()
        digest.update(name.encode()+b"\0"+data)
        arrays[name] = {"shape":list(a.shape),"data":base64.b64encode(data).decode("ascii")}
    metadata = {**metadata,"parameters":sum(t.numel() for t in state.values()),
                "sha256":digest.hexdigest(),"weights":arrays}
    temporary=path.with_suffix(".tmp")
    temporary.write_text(json.dumps(metadata,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    temporary.replace(path)
