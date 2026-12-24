"""Compose a film's music in code, on the film's own clock.  python score.py job.json out.wav

job: {"seconds": film length, "score": {...}} with every time in seconds. Fields of a score:
  mood      curious, warm, tense, playful, drive, wonder: tempo range, chords and players
  sections  [{"at": 0, "level": 1}, ...]  level 0 silence, 1 pad alone, 2 + keys, 3 + bass and light drums, 4 everything
  end       when the last chord is struck; it rings until the film ends. A film whose last section is silent has no
            last chord unless "end" asks for one
  bpm, chords (["Dm9", "Bb", ...], one a bar), melody (["A4 . . C5 . . E5 .", ...], one string a bar), seed

The tempo bends a little between sections, so that every section starts exactly on a downbeat.
"""
import re
import sys

import numpy as np
from scipy.signal import butter, fftconvolve, lfilter, sosfilt

from common import SR, die, gain, limit, loudness, read_json, save

STEP = {n: i for i, n in enumerate("C C# D D# E F F# G G# A A# B".split())}
STEP.update({"Cb": -1, "Db": 1, "Eb": 3, "Fb": 4, "E#": 5, "Gb": 6, "Ab": 8, "Bb": 10, "B#": 12})
SHAPES = {"": (0, 4, 7), "m": (0, 3, 7), "7": (0, 4, 7, 10), "m7": (0, 3, 7, 10), "maj7": (0, 4, 7, 11), "9": (0, 4, 7, 10, 14), "m9": (0, 3, 7, 10, 14),
          "maj9": (0, 4, 7, 11, 14), "add9": (0, 4, 7, 14), "madd9": (0, 3, 7, 14), "sus2": (0, 2, 7), "sus4": (0, 5, 7), "7sus4": (0, 5, 7, 10), "6": (0, 4, 7, 9), "m6": (0, 3, 7, 9), "dim": (0, 3, 6), "5": (0, 7, 12)}
# bpm range, one chord a bar, last chord, who plays the figure, its rhythm in eighths (index into the chord, . = rest), drums in eighths
MOODS = {
    "curious": ((88, 108), ["Dm9", "Fadd9", "C", "G"], "Dm9", "pluck", "0 . 2 . 1 3 . 2", ("k . . . k . . .", ". . s . . . s .", "h h h h h h h h")),
    "warm": ((66, 84), ["Fmaj7", "Am7", "Bbmaj7", "C7sus4"], "Fadd9", "keys", "0 2 3 . 4 3 2 .", ("k . . . . . k .", ". . . . s . . .", ". h . h . h . h")),
    "tense": ((60, 78), ["Cm", "Cm9", "Abmaj7", "G7sus4"], "Cm", "tick", "0 . 0 . 0 . 0 0", ("k . . . k . . .", ". . . . . . . .", ". . . . . . . .")),
    "playful": ((104, 126), ["C6", "Am7", "Fmaj7", "G7sus4"], "C6", "pluck", "0 . 2 1 . 3 2 .", ("k . . . k . . .", ". . c . . . c .", "h . h h h . h h")),
    "drive": ((118, 138), ["Am", "F", "C", "G"], "Am", "pulse", "0 1 2 1 3 1 2 1", ("k . k . k . k .", ". . c . . . c .", ". h . h . h . h")),
    "wonder": ((60, 78), ["Fmaj9", "Gadd9", "Em7", "Am9"], "Fmaj9", "bell", "0 . 3 . 2 . 4 .", ("k . . . . . . .", ". . . . . . . .", ". . . . . . . .")),
}

THIN = {"curious": 0.6, "playful": 0.4, "drive": 0.55}            # moods in which the figure leads, not the pad


def hz(m):
    return 440 * 2 ** ((m - 69) / 12)


def note(name):
    m = re.fullmatch(r"([A-G](?:#|b)?)(-?\d)", name)
    if not m:
        die(f'"{name}" is not a note: write C4, F#5, Bb3')
    return STEP[m[1]] + 12 * (int(m[2]) + 1)


def chord(name, low=52):
    """Voicing around the middle of the keyboard: the chord tones packed upward from `low`, plus the bass note."""
    m = re.fullmatch(r"([A-G](?:#|b)?)([^/]*)(?:/([A-G](?:#|b)?))?", name)
    if not m or m[2] not in SHAPES:
        die(f'cannot read the chord "{name}". Endings: {", ".join(k or "(major)" for k in SHAPES)}')
    root = STEP[m[1]]
    tones = sorted({low + (root + s - low) % 12 for s in SHAPES[m[2]]})
    bass = 36 + (STEP[m[3] or m[1]] - 36) % 12
    return tones, bass if bass >= 38 else bass + (12 if bass < 36 else 0)


def lay_beats(starts, end, lo, hi, fixed=None, silent=()):
    """Beat times such that every start is a downbeat. Between two starts the tempo is even; the base tempo is the one
    that needs the least bending and leaves whole bars. silent: which sections play nothing, so their tempo is free."""
    marks = [float(x) for x in (*starts, end)]
    spans = [b - a for a, b in zip(marks, marks[1:])]
    best = None
    for bpm in [fixed] if fixed else np.arange(lo, hi + 0.01, 0.25):
        counts = [max(1, round(s * bpm / 60)) for s in spans]
        bend = [0 if i in silent else abs(n * 60 / s / bpm - 1) for i, (n, s) in enumerate(zip(counts, spans))]
        cost = sum(12 * b + (0 if n % 4 == 0 or i in silent else 0.25 if n % 2 == 0 else 0.6) for i, (b, n) in enumerate(zip(bend, counts))) + 20 * max(0, max(bend) - 0.05)
        if best is None or cost < best[0]:
            best = cost, bpm, counts
    _, bpm, counts = best
    beats = []
    for i, (a, s, n) in enumerate(zip(marks, spans, counts)):
        beats += [{"t": a + s * k / n, "len": s / n, "section": i, "beat": k % 4, "bar": k // 4} for k in range(n)]
    return beats, float(bpm)


# --- players: each returns one stereo note ---------------------------------------------------------------------------
class Band:
    def __init__(self, seed):
        self.rng, self.seen = np.random.default_rng(seed), {}

    def play(self, who, *a):
        key = (who, *[round(x, 3) if isinstance(x, float) else x for x in a])
        if key not in self.seen:
            x = getattr(self, who)(*a)
            self.seen[key] = x if x.ndim == 2 else np.stack([x, x], 1)
        return self.seen[key]

    def pad(self, m, sec):
        n = int((sec + 1.4) * SR)
        t, out = np.arange(n) / SR, np.zeros((n, 2))
        for d, side in ((-0.06, 0.2), (0.0, 0.5), (0.07, 0.8)):
            f, x = hz(m + d), np.zeros(n)
            for k in range(1, 9):
                x += np.sin(2 * np.pi * f * k * t + self.rng.uniform(0, 6.28)) / k * np.exp(-((f * k / 1100) ** 1.2))
            out += np.stack([x * (1 - side), x * side], 1)
        env = np.minimum(1, t / 0.5) ** 1.5 * np.clip((sec + 1.4 - t) / 1.4, 0, 1) ** 1.5
        return out * env[:, None] * 0.16

    def keys(self, m, vel=0.7):
        f, sec = hz(m), min(4.0, 3.2 * (220 / hz(m)) ** 0.4)
        t, x = np.arange(int(sec * SR)) / SR, 0
        for k in range(1, 10):
            fk = f * k * np.sqrt(1 + 0.0005 * k * k)
            if fk < 9000:
                x = x + np.sin(2 * np.pi * fk * t + k) * k ** (-1.5 + 0.5 * vel) * np.exp(-t * (1.1 + 0.55 * k) * (f / 220) ** 0.5)
        hammer = lowpass(self.rng.normal(0, 1, len(t)), 900) * np.exp(-t * 70)
        x = (x + 0.25 * hammer) * np.minimum(1, t / 0.004) * np.minimum(1, (sec - t) / 0.3)
        side = np.clip(0.5 + (m - 62) / 60, 0.3, 0.7)
        return np.stack([x * np.sqrt(1 - side), x * np.sqrt(side)], 1) * 0.34 * (0.4 + 0.6 * vel)

    def pluck(self, m, vel=0.7):
        f, sec = hz(m), 1.4
        n, d = int(sec * SR), SR / f
        k = int(d - 0.05)                                                        # the loop: a delay of k and k+1 samples, mixed for the exact pitch
        burst = np.zeros(n)
        burst[:k] = lowpass(self.rng.uniform(-1, 1, k + 200), 2200 + 3500 * vel)[200:]
        a = np.zeros(k + 2)                                                       # a string: a delay, a soft loss, a fractional length
        a[0], frac, loss = 1, d - k, 0.994 - 0.0012 * (f / 220)
        a[k], a[k + 1] = -loss * (1 - frac), -loss * frac
        x = lfilter([1], a, burst) * np.exp(-np.arange(n) / SR * 2.2)
        x = x * np.minimum(1, (n - np.arange(n)) / 3000)
        side = 0.35 if m % 2 else 0.65
        return np.stack([x * np.sqrt(1 - side), x * np.sqrt(side)], 1) * 0.5 * (0.5 + 0.5 * vel) / max(1e-6, np.abs(x).max())

    def bell(self, m, vel=0.6):
        f, t = hz(m + 12), np.arange(int(3.2 * SR)) / SR
        x = sum(a * np.sin(2 * np.pi * f * r * t) * np.exp(-t * d) for r, a, d in ((1, 1, 1.7), (2.0, 0.4, 2.6), (3.01, 0.18, 4.5), (4.2, 0.08, 9)))
        x *= np.minimum(1, t / 0.003) * np.minimum(1, (3.2 - t) / 0.3)
        return np.stack([x * 0.8, np.roll(x, 200) * 0.6], 1) * 0.2 * vel

    def tick(self, m, vel=0.6):
        t = np.arange(int(0.12 * SR)) / SR
        return (np.sin(2 * np.pi * hz(m + 24) * t) * 0.3 + highpass(self.rng.normal(0, 0.4, len(t)), 3000) * 0.5) * np.exp(-t * 90) * 0.35 * vel

    def pulse(self, m, vel=0.6):
        t = np.arange(int(0.28 * SR)) / SR
        x = sum(np.sin(2 * np.pi * hz(m) * k * t) / k * np.exp(-((hz(m) * k / 2400) ** 2)) for k in range(1, 14, 1) if hz(m) * k < 12000)
        return x * np.exp(-t * 11) * np.minimum(1, t / 0.003) * 0.3 * vel

    def bass(self, m, sec):
        n = int((sec + 0.08) * SR)
        t = np.arange(n) / SR
        x = np.sin(2 * np.pi * hz(m) * t) + 0.35 * np.sin(4 * np.pi * hz(m) * t) * np.exp(-t * 2) + 0.18 * np.sin(6 * np.pi * hz(m) * t) * np.exp(-t * 5)
        return np.tanh(x * 1.3) * np.minimum(1, t / 0.008) * np.clip((sec + 0.08 - t) / 0.08, 0, 1) * np.exp(-t * 0.7) * 0.42

    def k(self, vel=1.0):
        t = np.arange(int(0.3 * SR)) / SR
        x = np.sin(2 * np.pi * np.cumsum(48 + 130 * np.exp(-t * 38)) / SR) * np.exp(-t * 11)
        return np.tanh(1.7 * x) * 0.62 * vel * np.minimum(1, (0.3 - t) / 0.02)

    def s(self, vel=1.0):
        t = np.arange(int(0.2 * SR)) / SR
        return (highpass(self.rng.normal(0, 1, len(t)), 1800) * np.exp(-t * 26) * 0.2 + np.sin(2 * np.pi * 190 * t) * np.exp(-t * 32) * 0.22) * vel

    def c(self, vel=1.0):
        t = np.arange(int(0.22 * SR)) / SR
        e = sum(np.where(t >= d, np.exp(-np.maximum(t - d, 0) * r), 0) for d, r in ((0, 260), (0.011, 260), (0.022, 24)))
        return sosfilt(butter(2, [900, 5200], "bandpass", fs=SR, output="sos"), self.rng.normal(0, 1, len(t))) * e * 0.22 * vel

    def h(self, vel=1.0):
        t = np.arange(int(0.07 * SR)) / SR
        x = highpass(self.rng.normal(0, 1, len(t)), 7000) * np.exp(-t * 75) * 0.12 * vel
        return np.stack([x * 0.6, x], 1)


def lowpass(x, f):
    return sosfilt(butter(2, f, fs=SR, output="sos"), x)


def highpass(x, f):
    return sosfilt(butter(2, f, "highpass", fs=SR, output="sos"), x)


def hall(x, rng, seconds=1.8):
    n = int(seconds * SR)
    out = np.zeros_like(x)
    for c in (0, 1):
        tail = sosfilt(butter(1, [300, 5000], "bandpass", fs=SR, output="sos"), rng.normal(0, 1, n)) * np.exp(-6.9 * np.arange(n) / n)
        tail[: int(0.012 * SR)] = 0
        out[:, c] = fftconvolve(x[:, c], tail / np.sqrt((tail ** 2).sum()))[: len(x)]
    return out


def compose(score, seconds):
    known = {"mood", "sections", "end", "bpm", "chords", "melody", "seed", "last"}
    if set(score) - known:
        die(f'unknown score setting {", ".join(sorted(set(score) - known))}. Known: {", ".join(sorted(known))}')
    mood = score.get("mood", "curious")
    if mood not in MOODS:
        die(f'there is no mood "{mood}". There are: {", ".join(MOODS)}')
    (lo, hi), chords, last, player, figure, drums = MOODS[mood]
    chords, last = score.get("chords") or chords, score.get("last") or (score["chords"][0] if score.get("chords") else last)
    sections = sorted(score.get("sections") or [{"at": 0, "level": 2}], key=lambda s: s["at"])
    for s, after in zip(sections, sections[1:]):
        if after["at"] - s["at"] < 0.05:
            print(f'two sections of the music start at {after["at"]:.2f} s: the later one in the list counts', file=sys.stderr)
    sections = [s for s, after in zip(sections, [*sections[1:], None]) if not after or after["at"] - s["at"] >= 0.05]
    hush = len(sections) > 1 and "end" not in score and sections[-1].get("level", 2) == 0
    end = sections[-1]["at"] if hush else min(score.get("end", max(sections[-1]["at"] + 1, seconds - 2.5)), seconds - 0.3)
    if not hush and seconds - end < 1.2:
        print(f"the last chord has only {seconds - end:.1f} s to ring: give the film a longer tail or an earlier \"end\"", file=sys.stderr)
    sections = [s for s in sections if s["at"] < end - 0.2]
    if not sections:
        die("the last chord comes before the first section")
    beats, bpm = lay_beats([s["at"] for s in sections], end, lo, hi, score.get("bpm"), [i for i, s in enumerate(sections) if s.get("level", 2) == 0])
    band, n = Band(score.get("seed", 1)), int(seconds * SR)
    dry, wet, low = np.zeros((n, 2)), np.zeros((n, 2)), np.zeros((n, 2))

    def add(track, t, x, g=1.0, stop=None):
        a = max(0, int(t * SR))
        b = min(n, a + len(x), int(stop * SR) + 960 if stop else n)
        if b <= a:
            return
        y = x[: b - a] * g
        if stop and b == int(stop * SR) + 960:
            y = y * np.minimum(1, np.arange(len(y))[::-1] / 960)[:, None]
        track[a:b] += y

    # A level of 0 is a real stop: nothing rings into it.
    silences = [(s["at"], (sections[i + 1]["at"] if i + 1 < len(sections) else end)) for i, s in enumerate(sections) if s.get("level", 2) == 0]
    silences += [(end, seconds)] if hush else []
    figure, bar_of = figure.split(), 0
    kick, snare, hats = [d.split() for d in drums]
    melody = [m.split() for m in score.get("melody", [])]
    for i, b in enumerate(beats):
        if i and b["beat"] == 0:
            bar_of += 1
        level = sections[b["section"]].get("level", 2)
        if not level:
            continue
        stop = next((a for a, _ in silences if a > b["t"]), None)
        if stop and stop - b["t"] > 6:
            stop = None
        tones, root = chord(chords[b["bar"] % len(chords)])
        left = sum(1 for x in beats[i:i + 4 - b["beat"]] if x["section"] == b["section"] and x["bar"] == b["bar"])
        if b["beat"] == 0:                                                        # the chord, for as long as this bar lasts
            for m in tones:
                add(wet, b["t"], band.play("pad", m, float(left * b["len"])), (0.6 if level == 1 else 0.45) * THIN.get(mood, 1), stop)
            if level >= 3 and mood != "drive":
                add(low, b["t"], band.play("bass", root, float(min(left, 2) * b["len"])), 0.8, stop)
        if level >= 3 and mood != "drive" and b["beat"] == 2:
            add(low, b["t"], band.play("bass", root, float(b["len"] * 1.4)), 0.55, stop)
        for e in (0, 1):                                                          # two eighths
            k, t = b["beat"] * 2 + e, b["t"] + e * b["len"] / 2
            if level >= 2 and figure[k] != ".":
                j = int(figure[k])
                m = tones[j % len(tones)] + 12 * (j // len(tones)) + (12 if player in ("pluck", "pulse") else 0)
                vel = (0.85 if k == 0 else 0.6) + 0.1 * (level - 2) + float(band.rng.choice((-0.06, 0, 0.06)))
                add(wet if player in ("bell", "keys") else dry, t, band.play(player, m, round(vel, 2)), 1.0, stop)
                if player in ("pluck", "tick", "pulse"):
                    add(wet, t, band.play(player, m, round(vel, 2)), 0.35, stop)
            if level >= 3 and mood == "drive":
                add(low, t, band.play("bass", root + (12 if k == 7 else 0), float(b["len"] * 0.42)), 0.8, stop)
            soft = 0.6 if level == 3 else 1.0
            for part, row in (("k", kick), ("c" if "c" in snare else "s", snare), ("h", hats)):
                if level >= (3 if part != "k" or mood != "warm" else 4) and row[k] != ".":
                    add(low if part == "k" else dry, t, band.play(part, soft), 1.0, stop)
        if melody and level >= 3:
            line = melody[b["bar"] % len(melody)]
            per = len(line) / 4
            for j in range(int(b["beat"] * per), int((b["beat"] + 1) * per)):
                if line[j] != ".":
                    add(wet, b["t"] + (j / per - b["beat"]) * b["len"], band.play("bell" if mood in ("wonder", "curious") else "keys", note(line[j]), 0.9), 1.1, stop)
    # the last chord: everyone together, then only the ring
    tones, root = chord(last)
    ring = seconds - end
    if not hush:
        for m in tones:
            add(wet, end, band.play("pad", m, float(max(0.2, ring - 1.4))), 1.0)
            add(wet, end, band.play("keys", m, 0.7), 0.7)
        add(wet, end, band.play("bell", tones[-1] + 12, 0.8), 0.8)
        add(low, end, band.play("bass", root, float(max(0.3, ring * 0.7))), 0.9)

    rng = np.random.default_rng(99)
    mix = highpass_stereo(wet + dry, 110) + 0.32 * hall(wet, rng) + 0.12 * hall(dry, rng, 0.9) + low
    for a, b in silences:
        i, j = int(a * SR), int(b * SR)
        mix[i:min(n, i + 2400)] *= np.linspace(1, 0, min(n, i + 2400) - i)[:, None]
        mix[i + 2400:j] = 0
    mix[-int(0.25 * SR):] *= np.linspace(1, 0, int(0.25 * SR))[:, None]
    return limit(mix * gain(-18 - loudness(mix)), -1.5), bpm, [b for b in beats if sections[b["section"]].get("level", 2)]


def highpass_stereo(x, f):
    return sosfilt(butter(2, f, "highpass", fs=SR, output="sos"), x, axis=0)


if __name__ == "__main__":
    job = read_json(sys.argv[1])
    x, bpm, beats = compose(job["score"], job["seconds"])
    save(sys.argv[2], x)
    tempi = sorted({round(60 / b["len"], 1) for b in beats}) or [round(bpm, 1)]
    print(f'music: {job["score"].get("mood", "curious")}, {job["seconds"]:.2f} s, {tempi[0]:g}{f"-{tempi[-1]:g}" if len(tempi) > 1 else ""} bpm, {len(beats)} beats')
