"""Write down what is said and when.  python transcribe.py job.json result.json

job: {"audio", "lang": "th" | "en" ... | "auto", "model", "whisper", "cache", "words": extra dictionary words}
result: {"lang", "seconds", "lines": [{"start", "end", "words": [[text, start, end], ...]}], "unclear": [[from, to], ...]}
unclear: sound as loud as speech in which no word was recognised (a filler, a cough, music, a word the model missed).
Thai: OpenThai2.1 ASR Edge writes the text, its CTC head gives the times. Other languages: faster-whisper. "auto" lets
Whisper name the language first.
"""
import os
import sys
import time

import numpy as np

from common import gain, load, read_json, settle, voiced, whisper_model, write_json

RATE, HOP = 16000, 320                                             # 20 ms blocks
LONGEST = 24.0                                                     # seconds the Thai model reads at once


def progress(total):
    """Say how far it is every ten seconds: a long recording takes minutes."""
    last = time.time()

    def tell(at):
        nonlocal last
        if time.time() - last > 10:
            last = time.time()
            print(f"  {at:.0f} of {total:.0f} s read", file=sys.stderr, flush=True)
    return tell


def level(x):
    n = len(x) // HOP
    return np.sqrt((x[: n * HOP].reshape(-1, HOP) ** 2).mean(1) + 1e-12)


def runs(on):
    """[[first, past last], ...] of the True stretches."""
    edge = np.flatnonzero(np.diff(np.r_[0, on.astype(int), 0]))
    return [[int(a), int(b)] for a, b in zip(edge[::2], edge[1::2])]


def talking(e):
    """Stretches loud enough to be speech, closed over pauses shorter than 0.3 s. In blocks."""
    floor, top = np.quantile(e, 0.1), np.quantile(e, 0.95)
    on = e > max(top * gain(-30), min(floor * 2.5, top * gain(-12)))
    out = []
    for a, b in runs(on):
        if out and a - out[-1][1] < 15:
            out[-1][1] = b
        else:
            out.append([a, b])
    return [[max(0, a - 5), min(len(e), b + 8)] for a, b in out if b - a >= 4]


def pieces(e, spans):
    """Join stretches into pieces the model can read at once, and cut longer ones at their quietest place."""
    most, out = int(LONGEST * RATE / HOP), []
    for a, b in spans:
        while b - a > most:
            lo, hi = a + most // 2, a + most
            cut = lo + 2 + int(np.argmin(np.convolve(e[lo:hi], np.ones(5) / 5, "valid")))
            out.append([a, cut])
            a = cut
        if out and b - out[-1][0] <= most and a - out[-1][1] < 50:
            out[-1][1] = b
        else:
            out.append([a, b])
    return out


def thai(job, x):
    from thai import ANY, spoken, words
    from thai_asr import ThaiASR, force_align
    asr, e, found, tell = ThaiASR(job["model"]), level(x), [], progress(len(x) / RATE)
    for a, b in pieces(e, talking(e)):
        tell(a * HOP / RATE)
        part, at = x[a * HOP: b * HOP], a * HOP / RATE
        text = asr.text(part).strip()
        said, _ = spoken(text)
        chars, positions = zip(*said) if said else ((), ())
        if not [c for c in chars if c != ANY]:
            continue
        try:
            start, end, _ = force_align(asr, part, chars, voiced(part, RATE))
        except ValueError:
            continue
        pos = np.array(positions)
        for s, t in words(text, tuple(job.get("words", ()))):
            inside = np.flatnonzero((pos >= s) & (pos < t))
            if len(inside):
                last = inside[-1] + 1
                found.append([text[s:t], at + float(start[inside[0]]), at + (float(start[last]) if last < len(start) else end)])
    # A word ends where its sound dies away, not where the next one begins.
    for w in found:
        i, j = int(w[1] * RATE / HOP), max(int(w[1] * RATE / HOP) + 2, int(w[2] * RATE / HOP))
        part = e[i:j]
        if len(part) > 6:
            loud = np.flatnonzero(part > part.max() * gain(-30))
            w[2] = min(w[2], (i + loud[-1] + 2) * HOP / RATE)
    return "th", found, e


def whisper(job, x):
    model, sound, lang = whisper_model(job.get("whisper", "small"), job.get("cache")), x.astype(np.float32), job["lang"][:2]
    if job["lang"] == "auto":
        lang = model.detect_language(sound, vad_filter=True)[0]
        if lang == "th" and os.path.exists(os.path.join(job["model"], "ctc.onnx")):       # better at Thai, and many times as fast
            return thai(job, x)
    segments, info = model.transcribe(sound, language=lang, word_timestamps=True, vad_filter=True, beam_size=5)
    found, tell = [], progress(len(x) / RATE)
    for s in segments:                                             # it works while they are taken
        found += [[w.word.strip(), float(w.start), float(w.end)] for w in s.words if w.word.strip()]
        tell(s.end)
    return info.language, found, level(x)


def main():
    job = read_json(sys.argv[1])
    x = load(job["audio"], RATE, 1, clock=True)[:, 0]
    lang, found, e = (thai if job["lang"].startswith("th") else whisper)(job, x)
    for w, times in zip(found, settle(found, voiced(x, RATE))):
        w[1:] = times
    lines = []
    for w, a, b in found:
        w = [w, round(a, 3), round(max(b, a + 0.02), 3)]
        gap = a - lines[-1]["end"] if lines else 0
        if not lines or gap >= 0.7 or (gap >= 0.25 and b - lines[-1]["start"] > 7) or (lines[-1]["words"][-1][0][-1] in ".!?…" and lang != "th"):
            lines.append({"start": w[1], "end": w[2], "words": [w]})
        else:
            lines[-1]["words"].append(w)
            lines[-1]["end"] = w[2]
    covered = np.zeros(len(e), bool)
    for _, a, b in found:
        covered[max(0, int((a - 0.08) * RATE / HOP)): int((b + 0.12) * RATE / HOP) + 1] = True
    loud = np.zeros(len(e), bool)
    for a, b in talking(e):
        loud[a + 5: b - 8] = True
    unclear = [[round(a * HOP / RATE, 2), round(b * HOP / RATE, 2)] for a, b in runs(loud & ~covered) if (b - a) * HOP / RATE >= 0.2]
    write_json(sys.argv[2], {"lang": lang, "seconds": round(len(x) / RATE, 3), "lines": lines, "unclear": unclear})


if __name__ == "__main__":
    main()
