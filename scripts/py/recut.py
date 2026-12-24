"""Cut the sound of a take.  python recut.py job.json result.json

job "find": {"audio", "pause", "gaps": [[from, to], ...], "words": [[from, to], ...]}: every silence of at least "pause"
  seconds, the silent part of every gap, and for each word the quiet moment just before and after it (null when it is
  joined to its neighbour).
job "cut": {"audio", "out", "fps", "ranges": [[first frame, past last frame], ...], "target": -14}: the kept ranges joined
  into one WAV, each exactly as long as its frames, with 8 ms fades at the joins, at one loudness.
"""
import sys

import numpy as np

from common import SR, db, gain, load, loudness, master, read_json, save, write_json

STEP = SR // 200                                                   # 5 ms


def find(job, x):
    n = len(x) // STEP
    e = np.sqrt((x[: n * STEP].mean(1).reshape(-1, STEP) ** 2).mean(1) + 1e-14)
    top, floor = np.quantile(e, 0.95), np.quantile(e, 0.05)
    quiet = e < max(top * gain(-30), floor * 2)
    at = lambda t: int(np.clip(round(t * SR / STEP), 0, n))
    edge, silences = np.flatnonzero(np.diff(np.r_[0, quiet.astype(int), 0])), []
    for a, b in zip(edge[::2], edge[1::2]):                        # a click between two silences does not end them
        if silences and a - silences[-1][1] <= 5 and min(b - a, silences[-1][1] - silences[-1][0]) >= 20:
            silences[-1][1] = b
        else:
            silences.append([a, b])
    silences = [[round(float(a) * STEP / SR, 3), round(float(b) * STEP / SR, 3)] for a, b in silences if (b - a) * STEP / SR >= job["pause"]]
    gaps = []
    for a, b in job["gaps"]:
        i, j, best, start = at(a - 0.15), at(b + 0.1), (0, 0), None
        for k in range(i, j + 1):                                  # longest quiet run around the gap
            if k < j and quiet[k]:
                start = k if start is None else start
            elif start is not None:
                if k - start > best[1] - best[0]:
                    best = (start, k)
                start = None
        gaps.append([round(best[0] * STEP / SR, 3), round(best[1] * STEP / SR, 3)] if best[1] else None)
    words = []
    for a, b in job["words"]:
        sides = []
        for t, lo, hi in ((a, -0.12, 0.04), (b, -0.04, 0.15)):
            i, j = at(t + lo), max(at(t + lo) + 1, at(t + hi))
            k = i + int(np.argmin(e[i:j])) if j > i and i < n else None
            sides.append(round(k * STEP / SR, 3) if k is not None and e[k] < top * gain(-24) else None)
        words.append(sides)
    return {"silences": silences, "gaps": gaps, "words": words}


def cut(job, x):
    fps, parts = job["fps"], []
    ramp = np.sin(np.linspace(0, np.pi / 2, int(0.008 * SR)))[:, None] ** 2
    for first, last in job["ranges"]:
        a, b = round(first * SR / fps), round(last * SR / fps)
        p = x[a:b].copy()
        p = np.pad(p, ((0, b - a - len(p)), (0, 0)))               # the sound may end before the picture
        p[: len(ramp)] *= ramp
        p[-len(ramp):] *= ramp[::-1]
        parts.append(p)
    y = np.concatenate(parts)
    before = loudness(y)
    if before > -60:
        y, _ = master(y, job.get("target", -14), most=30)
    save(job["out"], y)
    return {"seconds": len(y) / SR, "loudness": round(loudness(y), 1), "before": round(before, 1), "peak": round(float(db(np.abs(y).max())), 1)}


if __name__ == "__main__":
    job = read_json(sys.argv[1])
    write_json(sys.argv[2], (cut if "ranges" in job else find)(job, load(job["audio"], clock=True)))
