"""Mix the film's sound.  python mix.py <project folder> [timeline]      (without one: build/timeline.json)

Every sound is placed on the same clock as the picture. Voice lines are brought to one loudness, effects sit under
them, beds and music step back while someone speaks, and the result is loudness-normalised with a true-peak limiter.

Writes build/mix.wav, build/stems/{voice,sfx,beds,music}.wav and build/mix.json (what was placed where, the levels,
and the problems found). Levels in timeline.json "mix" (LUFS unless said otherwise):
  voice -17   sfx -20   beds -34   music -26   duck -9 dB   target -14   peak -1.5 dBTP
"""
import os
import sys

import numpy as np
from scipy.signal import butter, sosfilt

from common import SR, apex, blocks, db, die, gain, limit, load, loudness, master, onset, read_json, rms, save, true_peak, write_json

LEVELS = {"voice": -17, "sfx": -20, "beds": -34, "music": -26, "duck": -9, "target": -14, "peak": -1.5}


def fade(x, a=0.0, b=0.0):
    x = x.copy()
    for n, edge in ((int(a * SR), "in"), (int(b * SR), "out")):
        n = min(n, len(x))
        if n:
            r = np.sin(np.linspace(0, np.pi / 2, n))[:, None] ** 2
            if edge == "in":
                x[:n] *= r
            else:
                x[-n:] *= r[::-1]
    return x


def add(track, x, at):
    """Put x into the track at a sample position, cutting what falls outside."""
    a, b = max(0, at), min(len(track), at + len(x))
    if b > a:
        track[a:b] += x[a - at:b - at]


def repitch(x, semitones):
    from scipy.signal import resample
    return resample(x, max(1, int(len(x) / 2 ** (semitones / 12))), axis=0)


def loop(x, n, cross=1.5):
    """Extend a bed to n samples with equal-power crossfades."""
    c = min(int(cross * SR), len(x) // 3)
    if len(x) >= n or c < SR // 20:
        return x[:n] if len(x) >= n else np.tile(x, (n // len(x) + 1, 1))[:n]
    r = np.sin(np.linspace(0, np.pi / 2, c))[:, None]
    out = x
    while len(out) < n:
        out = np.vstack([out[:-c], out[-c:] * r[::-1] + x[:c] * r, x[c:]])
    return out[:n]


def talking(lines, n, bridge=0.35, before=0.08, after=0.15, attack=0.12, release=0.4):
    """0..1 curve: 1 while someone speaks. Short pauses are bridged so the music does not pump."""
    spans = []
    for a, b in sorted((l["start"], l["end"]) for l in lines if l.get("file")):
        if spans and a - spans[-1][1] < bridge + before + after:
            spans[-1][1] = max(spans[-1][1], b)
        else:
            spans.append([a, b])
    g = np.zeros(n)
    for a, b in spans:
        a, b = a - before - attack, b + after + release
        i, j = max(0, int(a * SR)), min(n, int(b * SR) + 1)
        t = np.arange(i, max(i, j)) / SR
        g[i:i + len(t)] = np.maximum(g[i:i + len(t)], np.clip(np.minimum((t - a) / attack, (b - t) / release), 0, 1))
    return g * g * (3 - 2 * g)


def strength(x):
    """The loudest 0.1 s, in LUFS. A sound shorter than that is measured with silence after it, as it is heard."""
    return float(blocks(np.pad(x, ((0, max(0, SR // 10 - len(x))), (0, 0))), 0.1, 0.02).max())


def main():
    here = os.path.abspath(sys.argv[1])
    film = read_json(sys.argv[2] if len(sys.argv) > 2 else os.path.join(here, "build", "timeline.json"))
    level, n = {**LEVELS, **film.get("mix", {})}, int(round(film["duration"] * SR))
    unknown = set(film.get("mix", {})) - set(LEVELS)
    if unknown:
        die(f'unknown mix setting {", ".join(sorted(unknown))}. Known: {", ".join(LEVELS)}')
    tracks = {k: np.zeros((n, 2)) for k in ("voice", "sfx", "beds", "music")}
    placed, problems, cache = [], [], {}

    def read(file):
        if file not in cache:
            full = os.path.join(here, file)
            cache[file] = load(full) if os.path.exists(full) else None
            if cache[file] is None:
                problems.append(f"missing file: {file}")
        return cache[file]

    rumble = butter(2, 75, "highpass", fs=SR, output="sos")
    for l in film["lines"]:
        x = read(l["file"]) if l.get("file") else None
        if x is None:
            continue
        loud = loudness(x)
        if loud < -55:
            problems.append(f'voice line "{l["id"]}" is silent')
            continue
        need = level["voice"] - loud
        if need > 25:
            problems.append(f'voice line "{l["id"]}" is recorded so quietly ({loud:.0f} LUFS) that it stays {need - 24:.0f} dB below the others: record it louder')
        if l["end"] > film["duration"] + 0.02:
            problems.append(f'voice line "{l["id"]}" ends {l["end"] - film["duration"]:.1f} s after the film: give the film a later end')
        d = float(np.clip(need, -20, 24)) + l["gain"]
        add(tracks["voice"], fade(sosfilt(rumble, x, axis=0), 0.005, 0.02) * gain(d), int(round(l["fileStart"] * SR)))
        placed.append({"track": "voice", "id": l["id"], "t": l["start"], "end": l["end"], "gain": round(d, 1)})

    # A sound's own moment lands on the cue: the attack of a hit, the crest of a whoosh, or its start or end.
    used = {}
    for c in film["sfx"]:
        x = read(c["file"]) if c.get("file") else None
        if x is None:
            if not c.get("file"):
                problems.append(f'effect "{c["id"]}" has no file')
            continue
        if c.get("cut"):
            x = fade(x[: int(c["cut"] * SR)], 0, 0.03)
        if strength(x) < -60 or db(np.abs(x).max()) < -50:
            problems.append(f'effect "{c["id"]}" is silent: {c["file"]}')
            continue
        k = used[c["file"]] = used.get(c["file"], -1) + 1
        turn = c.get("pitch", 0) + (0, 0.7, -0.6, 1.1, -1.0)[k % 5] * (c.get("vary", True) is not False)     # the same recording never plays twice alike
        x = repitch(x, turn) if turn else x
        where = {"onset": onset, "peak": apex, "start": lambda _: 0.0, "end": lambda y: len(y) / SR}.get(c["align"])
        if not where:
            die(f'effect "{c["id"]}": align is onset, peak, start or end, not "{c["align"]}"')
        lead = where(x)
        if c["align"] == "onset" and lead > 0.02:                                            # silence before the attack is dead time
            cut = int((lead - 0.01) * SR)
            if rms(x[:cut]) < gain(-30) * np.abs(x).max():
                x, lead = x[cut:], lead - cut / SR
        a = int(round((c["t"] - lead) * SR))
        if a >= n or a + len(x) <= 0:
            problems.append(f'effect "{c["id"]}" is not heard: it plays {"after the end" if a > 0 else "before the start"} of the film')
            continue
        d = level["sfx"] - strength(x) + 3 + c["gain"]
        add(tracks["sfx"], fade(x, 0.002, 0.01) * gain(d), a)
        placed.append({"track": "sfx", "id": c["id"], "file": c["file"], "t": round(c["t"], 4), "from": round(c["t"] - lead, 4), "gain": round(d, 1)})

    for kind, word in (("beds", "bed"), ("music", "music")):
        for b in film[kind]:
            x = read(b["file"]) if b.get("file") else None
            if x is None:
                if not b.get("file"):
                    problems.append(f'{word} "{b["id"]}" has no file')
                continue
            a, e = int(round(b["start"] * SR)), min(n, int(round(b["end"] * SR)))
            if e <= a:
                problems.append(f'{word} "{b["id"]}" is not heard: it ends at {b["end"]:.2f} s and starts at {b["start"]:.2f} s')
                continue
            x = x[int(b.get("skip", 0) * SR):]
            if not len(x):
                problems.append(f'{word} "{b["id"]}" is not heard: "skip" leaves nothing of {b["file"]}')
                continue
            goes_on = kind == "beds" or b.get("loop") or len(x) > e - a      # otherwise it ends by itself, in its own way
            if kind == "beds" or b.get("loop"):
                x = loop(x, e - a)
            elif len(x) < e - a - SR // 2:
                problems.append(f'music "{b["id"]}" ends {(e - a - len(x)) / SR:.1f} s before its place does')
            x = x[: e - a]
            loud = loudness(x)                                                               # of what is heard: a song may begin quietly
            if loud < -65:
                problems.append(f'{word} "{b["id"]}" is silent: {b["file"]}')
                continue
            d = level[kind] - loud + b["gain"]
            add(tracks[kind], fade(x, b.get("in", 0.4 if kind == "beds" else 0.02), b.get("out", 0.8 if goes_on else 0.03)) * gain(d), a)
            placed.append({"track": kind, "id": b["id"], "t": b["start"], "end": b["end"], "gain": round(d, 1)})

    speech = talking(film["lines"], n)
    if speech.any():
        tracks["music"] *= gain(level["duck"] * speech)[:, None]
        tracks["beds"] *= gain(level["duck"] / 3 * speech)[:, None]
        if tracks["music"].any():                                                            # and make room where consonants live
            band = sosfilt(butter(2, [1400, 3600], "bandpass", fs=SR, output="sos"), tracks["music"], axis=0)
            tracks["music"] -= band * (0.4 * speech)[:, None]
    if not any(t.any() for t in tracks.values()):
        die("the timeline has no sound to mix" + "".join(f"\n  {p}" for p in problems))

    mix = sum(tracks.values())
    out, d = master(mix, level["target"], level["peak"])
    out = fade(out, 0.003, 0.02)

    # Can the voice be heard? Line by line, against everything else at that moment, in the band that carries speech.
    voiced = butter(2, [300, 4000], "bandpass", fs=SR, output="sos")
    v, rest = sosfilt(voiced, tracks["voice"].mean(1)), sosfilt(voiced, (mix - tracks["voice"]).mean(1))
    clarity = {}
    for l in film["lines"]:
        a, b = max(0, int(l["start"] * SR)), min(n, int(l["end"] * SR))
        if l.get("file") and rms(v[a:b]) > 0:
            block = SR // 20
            m = (b - a) // block * block
            if not m:
                continue
            e = np.sqrt((v[a:a + m].reshape(-1, block) ** 2).mean(1))
            r = np.sqrt((rest[a:a + m].reshape(-1, block) ** 2).mean(1))
            on = e > e.max() * gain(-20)
            clarity[l["id"]] = min(60.0, round(float(db(np.sqrt((e[on] ** 2).mean())) - db(np.sqrt((r[on] ** 2).mean()))), 1))
            if clarity[l["id"]] < 9:
                problems.append(f'voice line "{l["id"]}" stands only {clarity[l["id"]]} dB above the rest (9 or more is clear)')
    shots = {}
    for s in film["shots"]:
        a, b = int(s["start"] * SR), int(s["end"] * SR)
        shots[s["id"]] = {k: round(float(db(rms(t[a:b]))), 1) for k, t in tracks.items() if t[a:b].any()}

    os.makedirs(os.path.join(here, "build", "stems"), exist_ok=True)
    save(os.path.join(here, "build", "mix.wav"), out)
    for k, t in tracks.items():
        path = os.path.join(here, "build", "stems", f"{k}.wav")
        if t.any():
            save(path, limit(t * gain(d), -0.5))
        elif os.path.exists(path):
            os.remove(path)
    reached = loudness(out)
    if reached < level["target"] - 1:
        problems.append(f'the mix stays at {reached:.1f} LUFS, {level["target"]} was asked: short loud peaks leave no more room. Music or a bed under them fills it')
    report = {"seconds": n / SR, "loudness": round(reached, 1), "true_peak": round(true_peak(out), 1), "levels": level, "placed": placed,
              "clarity": clarity, "shots": shots, "speech": round(float((speech > 0.5).mean()), 2), "problems": problems}
    write_json(os.path.join(here, "build", "mix.json"), report)
    print(f'mix: {report["seconds"]:.2f} s, {report["loudness"]} LUFS, {report["true_peak"]} dBTP, {len(placed)} sound{"" if len(placed) == 1 else "s"}')
    for p in problems:
        print("  ! " + p)


if __name__ == "__main__":
    main()
