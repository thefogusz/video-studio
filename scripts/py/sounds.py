"""Cut and level generated recordings.  python sounds.py jobs.json result.json

jobs: [{"file", "out", "from", "to", "kind": "hit" | "bed"}] seconds inside the file; "to" null means its end.
A hit is cut from just before its attack to where it has died away and brought to one peak; a bed loses the silence at
its ends and is brought to one loudness. result: per job {"seconds", "peak", "ok"}; ok false: there was nothing there.
"""
import sys

import numpy as np

from common import SR, db, envelope, gain, load, loudness, read_json, save, write_json


def main():
    result, cache = [], {}
    for j in read_json(sys.argv[1]):
        x = cache.setdefault(j["file"], None)
        if x is None:
            x = cache[j["file"]] = load(j["file"])
        x = x[int(max(0, j.get("from") or 0) * SR): int(j["to"] * SR) if j.get("to") else len(x)]
        e, n = envelope(x)
        top = float(db(e.max())) if len(x) else -240.0
        if top < -55:
            result.append({"seconds": 0, "peak": round(top, 1), "ok": False})
            continue
        loud = np.where(e > e.max() * gain(-40 if j["kind"] == "hit" else -26))[0]
        a, b = max(0, loud[0] * n - int(0.01 * SR)), min(len(x), (loud[-1] + 1) * n + int(0.06 * SR))
        x = x[a:b] - x[a:b].mean(axis=0)
        x *= gain(-3 - top) if j["kind"] == "hit" else min(gain(-24 - loudness(x)), gain(-1.5) / max(1e-9, np.abs(x).max()))
        for k, side in ((int(0.004 * SR), 1), (min(len(x) // 3, int(0.05 * SR)), -1)):
            x[::side][:k] *= np.linspace(0, 1, k)[:, None]
        save(j["out"], x)
        result.append({"seconds": round(len(x) / SR, 2), "peak": round(top, 1), "ok": True})
    write_json(sys.argv[2], result)


if __name__ == "__main__":
    main()
