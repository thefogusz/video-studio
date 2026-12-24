"""When is each word of a voice line spoken?  python align.py jobs.json result.json

jobs: {"model": folder of the Thai model, "lang": "th", "whisper": "small", "lines": [{"id", "audio", "text"}]}
result, per line, seconds inside the audio file:
  in, out   where the voice starts and stops          chars  [[from, to, start, end], ...] spans of the shown text
  words     [[from, to], ...] word spans               score  0..1, how well the recording matches the text
  heard     what the recogniser heard, when it differs doubt  words it could not find in the sound
With "take": one recording of all the lines; each line is cut out to <out>/<id>.wav, and the result says from where,
which lines are "missing" in it, and what is "left" of it.
With "listen": a finished film; each line has "from" and "to" there, and the result is only what was heard and how
much of the script it matches.
Thai: forced alignment with OpenThai2.1 ASR Edge. Other languages: faster-whisper word times matched to the text.
"""
import re
import sys
from collections import namedtuple
from difflib import SequenceMatcher

import numpy as np

import thai
from common import SR, die, leave_silence, load, read_json, save, settle, voiced, whisper_model, write_json

RATE = 16000
Word = namedtuple("Word", "word start end")


def edges(loud, first, last):
    """Move the recogniser's first and last moment to where the voice really starts and dies away."""
    a, b = min(len(loud) - 1, int(first * 100)), min(len(loud) - 1, int(last * 100))
    lo, hi = max(0, a - 25), min(len(loud) - 1, b + 120)
    while a > lo and loud[a - 1]:
        a -= 1
    while a < b and not loud[a]:
        a += 1
    while b < hi and loud[b + 1]:
        b += 1
    while b > a and not loud[b]:
        b -= 1
    return a / 100, (b + 1) / 100


def spans(starts, positions, end, length):
    """Character spans of the shown text from the time of every spoken character."""
    out, k = [], 0
    for i in range(length):
        while k + 1 < len(positions) and positions[k + 1] <= i:
            k += 1
        t = starts[k] if positions[k] >= i or k + 1 >= len(positions) else \
            starts[k] + (starts[k + 1] - starts[k]) * (i - positions[k]) / max(1e-6, positions[k + 1] - positions[k])
        out.append(t)
    out.append(end)
    return [[i, i + 1, round(float(out[i]), 3), round(float(max(out[i], out[i + 1])), 3)] for i in range(length)]


def said_as(text):
    """A Thai text as it sounds: no spaces, numbers as words, the word again for ๆ."""
    return "".join(c for c, _ in thai.spoken(text)[0] if c != thai.ANY)


def clean(text):
    return re.sub(r"[\W_]+", "", text.lower())


def asked(lang, text):
    """What a recogniser may write for a line. A name is written as it sounds or as it is shown."""
    return [said_as(text)] if lang.startswith("th") else list(dict.fromkeys(clean(thai.MARKUP.sub(form, text)) for form in (r"\2", r"\1")))


def written(lang, heard):
    return said_as(heard) if lang.startswith("th") else clean(heard)


def alike(wants, got, least=0.0):
    """How alike two texts are, 0 to 1. least: below this the exact number does not matter."""
    tries = [SequenceMatcher(None, w, got, autojunk=False) for w in wants]
    return max((s.ratio() for s in tries if s.real_quick_ratio() >= least and s.quick_ratio() >= least), default=0.0)


def understood(lang, text, heard):
    """How much of a line comes through in what was heard, 0 to 1. Too much said counts against it as well."""
    return alike(asked(lang, text), written(lang, heard))


def sound(line):
    x = line["x"] if "x" in line else load(line["audio"], RATE, 1)[:, 0]
    if len(x) < RATE // 20:
        die(f'line "{line["id"]}": there is no sound in {line.get("audio", "its part of the take")}')
    return x


def align_thai(asr, line, extra=()):
    from thai_asr import force_align
    x = sound(line)
    text, voice = thai.shown(line["text"]), voiced(x, RATE)
    said, foreign = thai.spoken(line["text"])
    if not said:
        die(f'line "{line["id"]}" has nothing to say')
    chars, positions = zip(*said)
    try:
        start, end, sure = force_align(asr, x, chars, voice)
    except ValueError as e:
        die(f'line "{line["id"]}": {e}')
    lo, hi = edges(voice, start[0], end)
    start[0] = lo
    out = {"in": round(lo, 3), "out": round(hi, 3), "chars": spans(start, positions, hi, len(text)), "words": thai.words(text, extra)}
    if line.get("only_times"):
        return out
    out["score"] = round(float(np.exp(np.clip(sure, -6, 0)).mean()), 3)
    pos = np.array(positions)
    doubt = []
    for a, b in out["words"]:
        s = sure[(pos >= a) & (pos < b)]
        if len(s) and s.mean() < -12:                             # right words reach -10 when swallowed, wrong ones -19
            doubt.append(text[a:b])
    heard = asr.text(x).replace(" ", "")
    if understood("th", line["text"], heard) < 0.85:
        out["heard"] = heard
    if doubt:
        out["doubt"] = doubt
    if foreign:
        out["foreign"] = foreign
    return out


def tokens(text, words):
    """The words that are spoken, each with the number of its shown word: [[1984|nineteen eighty four]] is one word on
    the screen and three in the sound. words: [from, to] spans of the shown text."""
    out, at = [], 0
    for m in re.finditer(thai.MARKUP.pattern + r"|(?:(?!\[\[)\S)+|\s+|\S", text):
        seen, said = (m[1], m[2]) if m[1] else (m[0], m[0])
        inside = [k for k, (a, b) in enumerate(words) if a < at + len(seen) and b > at]
        said = [w for w in map(clean, said.split()) if w]
        out += [(w, inside[i * len(inside) // len(said)]) for i, w in enumerate(said) if inside]
        at += len(seen)
    return out


def ways(line, words):
    """The words to look for: as the script says they sound, and as they are written. A recogniser may use either."""
    text = thai.shown(line["text"])
    return tokens(line["text"], words), [(clean(text[a:b]), k) for k, (a, b) in enumerate(words) if clean(text[a:b])]


def matches(line, words, heard):
    """{number of a shown word: [first, last] heard word that is it}, in order."""
    spelt, hit = [clean(w.word) for w in heard], {}
    for want in ways(line, words):                                 # the second way only fills what the first left open
        old = dict(hit)
        for i, j, n in SequenceMatcher(None, [w for w, _ in want], spelt, autojunk=False).get_matching_blocks():
            for q in range(n):
                k, h = want[i + q][1], j + q
                if k not in old and all(b[1] < h if a < k else b[0] > h for a, b in old.items()):
                    hit[k] = [hit[k][0], h] if k in hit else [h, h]
    return hit


def not_heard(line, words, heard):
    """The shown words of which less than half the letters are in what was heard. A number does not count: 7 is seven."""
    got, share = clean(heard), [0.0] * len(words)
    for way in ways(line, words):
        want, at = "".join(w for w, _ in way), 0
        blocks = SequenceMatcher(None, want, got, autojunk=False).get_matching_blocks()
        there = np.zeros(len(want), bool)
        for i, _, n in blocks:
            there[i:i + n] = True
        letters, found = [0] * len(words), [0] * len(words)
        for w, k in way:
            before = max((j + n for i, j, n in blocks if n and i + n <= at), default=0)
            after = min((j for i, j, n in blocks if n and i >= at + len(w)), default=len(got))
            number = re.search(r"\d", w + got[before:after])
            letters[k] += len(w)
            found[k] += len(w) if number else int(there[at:at + len(w)].sum())
            at += len(w)
        share = [max(s, f / n if n else 1) for s, f, n in zip(share, found, letters)]
    text = thai.shown(line["text"])
    return [text[a:b].strip(".,;:!?\"“”()") for (a, b), s in zip(words, share) if s < 0.5]


def read(model, x, lang, hint=None):
    """What Whisper hears: [Word, ...]."""
    found, _ = model.transcribe(x.astype(np.float32), language=lang, word_timestamps=True, initial_prompt=hint, beam_size=5)
    heard = [(w.word, w.start, w.end) for s in found for w in s.words]
    return [Word(w[0], *times) for w, times in zip(heard, settle(heard, voiced(x, RATE)))]


def align_whisper(model, line, lang, names=()):
    x, text = sound(line), thai.shown(line["text"])
    voice = voiced(x, RATE)
    known = [re.escape(w) + r"\S*" for w in sorted(names, key=len, reverse=True) if " " in w.strip()]      # a name of two words is one
    words = [[m.start(), m.end()] for m in re.finditer("|".join([*(rf"(?<!\S){w}" for w in known), r"\S+"]), text)]
    said = {k for _, k in tokens(line["text"], words)}            # all but signs and emoji
    if not said:
        die(f'line "{line["id"]}" has nothing to say')

    # Whisper that has been told the script "hears" it in noise too. So what counts as heard is what it writes without
    # the script, which then only helps to find the times of words that were missed.
    first = heard = line["heard"] if "heard" in line else read(model, x, lang)
    hit = matches(line, words, heard)
    if len(hit) < len(said) and not line.get("only_times"):
        told = read(model, x, lang, thai.MARKUP.sub(r"\2", line["text"]))
        again = matches(line, words, told)
        if len(again) > len(hit):
            heard, hit = told, again
    if heard:
        lo, hi = edges(voice, heard[0].start, heard[-1].end)
    else:                                                          # no words: spread the script over whatever sound there is
        on = np.flatnonzero(voice)
        lo, hi = (on[0] / 100, (on[-1] + 1) / 100) if len(on) else (0.0, len(x) / RATE)
    times = [[heard[hit[k][0]].start, heard[hit[k][1]].end] if k in hit else None for k in range(len(words))]
    known = [(-1, lo)] + [(i, t) for i, t in enumerate(times) if t] + [(len(words), hi)]
    for (i, p), (j, q) in zip(known, known[1:]):                # share a gap between the words that were not matched
        s, e = (p if i < 0 else p[1]), (q if j == len(words) else q[0])
        e = max(s, e)
        for k in range(i + 1, j):
            times[k] = [s + (e - s) * (k - i - 1) / (j - i - 1), s + (e - s) * (k - i) / (j - i - 1)]
    starts = [max(lo, s) for s in leave_silence([t[0] for t in times], hi, voice)]
    if hit.get(0, [0])[0] == 0:                                  # unless something else is said before it
        starts[0] = lo
    chars = [[a, b, round(float(s), 3), round(float(max(s, t[1])), 3)] for (a, b), s, t in zip(words, starts, times)]
    out = {"in": round(lo, 3), "out": round(hi, 3), "chars": chars, "words": words}
    if line.get("only_times"):
        return out
    plain = " ".join(w.word.strip() for w in first)
    out["score"] = round(understood(lang, line["text"], plain), 3)
    doubt = not_heard(line, words, plain)
    if out["score"] < 0.8:
        out["heard"] = plain
    elif doubt:
        out["doubt"] = doubt
    return out


def stretches(voice, cuts=()):
    """[[from, to], ...] seconds: what is said between silences of 0.25 s or more, parted at the cuts as well."""
    out, edge = [], np.flatnonzero(np.diff(np.r_[0, voice.astype(int), 0]))
    for a, b in zip(edge[::2], edge[1::2]):
        if out and a - out[-1][1] < 25:
            out[-1][1] = b
        else:
            out.append([a, b])
    for c in (int(c * 100) for c in cuts):
        for k, (a, b) in enumerate(out):
            if a + 15 < c < b - 15:
                out[k:k + 1] = [a, c], [c, b]
                break
    return [[float(a) / 100, float(b) / 100] for a, b in out]


def give(wants, parts, enough=0.55):
    """Give every line the run of parts that says it, in order: how good the whole is, and [first, past last] for each
    line or None. A line may be missing, a part left over, and of two readings the later one counts."""
    n, m, fit, top = len(wants), len(parts), {}, {}
    for i, want in enumerate(wants):
        for j in range(m):
            got = ""
            for q in range(j, m if parts[j] else 0):
                got += parts[q]
                if len(got) > 3 * max(map(len, want)):
                    break
                f = alike(want, got, enough) if parts[q] else 0
                if f >= enough:                                    # other lines of a script reach 0.6, the right one starts at 0.85
                    fit.setdefault((i, j), []).append((f, q + 1))
                    top[j, q + 1] = max(f, top.get((j, q + 1), 0))
    best, way = np.zeros((n + 1, m + 1)), {}
    for i in reversed(range(n)):
        for j in reversed(range(m + 1)):
            best[i, j], way[i, j] = best[i + 1, j], None           # the line is missing
            if j < m and best[i, j + 1] >= best[i, j]:
                best[i, j], way[i, j] = best[i, j + 1], -1         # the part is not used, or it is said again later
            for f, q in fit.get((i, j), ()):
                good = (f - 0.5) * len(wants[i][0]) + best[i + 1, q]
                if good > best[i, j] and f > top[j, q] - 0.1:      # unless it is clearly another line
                    best[i, j], way[i, j] = good, q
    out, j = [], 0
    for i in range(n):
        while way[i, j] == -1:
            j += 1
        out.append([j, way[i, j]] if way[i, j] else None)
        j = way[i, j] or j
    end = m
    for i in reversed(range(n)):                                   # said again further on, nearly as well: take the last time
        if out[i]:
            j, q = out[i]
            had = max(f for f, e in fit[i, j] if e == q)
            later = [(a, b, f) for a in range(q, end) for f, b in fit.get((i, a), ()) if b <= end and f > max(had, top[a, b]) - 0.1]
            if later:
                a, b, _ = max(later)
                j, q, _ = max((x for x in later if x[0] < b and x[1] > a), key=lambda x: x[2])
                out[i] = [j, q]
            end = j
    return best[0, 0], out


def split_take(job, align, hear, words=None):
    """One recording of the whole script: find each line in it and cut it out. Of a line that was started or said more
    than once, the last time counts. words: what Whisper hears in the whole of it."""
    lines, x, small = job["lines"], load(job["take"], SR, 2), load(job["take"], RATE, 1)[:, 0]
    voice, lang, memo = voiced(small, RATE), job["lang"], {}
    known, wants = words(small) if words else [], [asked(lang, l["text"]) for l in lines]

    def listen_to(a, b):
        return hear(small[int(max(0, a - 0.05) * RATE):int((b + 0.05) * RATE)]) if b - a > 0.2 else ""

    def said(a, b):
        if (a, b) not in memo:
            memo[a, b] = " ".join(w.word.strip() for w in known if a - 0.1 < (w.start + w.end) / 2 < b + 0.1) or listen_to(a, b)
        return memo[a, b]

    def search(cuts=()):
        parts = stretches(voice, cuts)
        texts = [said(a, b) for a, b in parts]
        return *give(wants, [written(lang, s) for s in texts]), parts, texts

    good, runs, parts, texts = search()
    spare = set(range(len(parts))) - {k for r in runs if r for k in range(*r)}
    if words and spare:                                            # Whisper writes a line that was started twice only once: listen to what is left on its own
        for k in spare:
            memo[tuple(parts[k])] = listen_to(*parts[k])
        good, runs, parts, texts = search()
    if None in runs:                                               # lines read without a pause between them: part the sound where the aligner puts them
        every, at, first = align({"id": "take", "x": small, "text": "\n".join(l["text"] for l in lines), "only_times": True, **({"heard": known} if words else {})}), 0, []
        for l in lines:
            n = len(thai.shown(l["text"]))
            first += [c[2] for c in every["chars"] if at <= c[0] < at + n][:1]
            at += n + 1
        other = search(first)
        if other[0] > good:
            good, runs, parts, texts = other
    out, left, used = {}, [], 0
    for l, want, run in zip(lines, wants, runs):
        if not run:
            continue
        j, q = run
        if words and q - j > 1:                                    # Whisper writes a line that was started twice only once: listen to it from every start
            fit = [alike(want, written(lang, listen_to(parts[k][0], parts[q - 1][1]))) for k in range(j, q)]
            j += max(k for k, f in enumerate(fit) if f >= max(fit) - 0.02)
        before = [written(lang, s) for s in texts[used:j]]
        lo = max(parts[j][0] - 0.08, parts[j - 1][1] if j else 0)
        hi = min(parts[q - 1][1] + 0.15, parts[q][0] if q < len(parts) else len(small) / RATE)
        save(f'{job["out"]}/{l["id"]}.wav', x[int(lo * SR):int(hi * SR)])
        out[l["id"]] = {"from": round(lo, 2), "to": round(hi, 2), "again": any(alike([w[:len(s) + 2] for w in want], s) > 0.6 for s in before if s)}
        left += [[*parts[k], texts[k]] for k in range(used, j)]
        used = q
    left += [[*p, s] for p, s in zip(parts[used:], texts[used:])]
    if not out:
        die(f'none of the lines were found in {job["take"]}')
    return {"lines": out, "missing": [l["id"] for l in lines if l["id"] not in out], "left": [[round(a, 2), round(b, 2), s] for a, b, s in left if s]}


def listen(job, hear):
    """Can the voice be understood in the finished mix? Write down what is heard and compare it with the script."""
    x, out = load(job["listen"], RATE, 1, clock=True)[:, 0], {}
    for l in job["lines"]:
        part = x[int(max(0, l["from"] - 0.1) * RATE): int((l["to"] + 0.1) * RATE)]
        heard = hear(part) if len(part) >= RATE // 10 else ""      # the file may end before the timeline does
        out[l["id"]] = {"match": round(understood(job["lang"], l["text"], heard), 2), "heard": heard}
    return out


def for_javascript(text, line):
    """The places in the text as JavaScript counts them: most emoji are two characters there."""
    at = [0]
    for c in text:
        at.append(at[-1] + 1 + (ord(c) > 0xFFFF))
    return {**line, "chars": [[at[a], at[b], *t] for a, b, *t in line["chars"]], "words": [[at[a], at[b]] for a, b in line["words"]]}


def main():
    job = read_json(sys.argv[1])
    names = tuple(job.get("words", ()))
    if job["lang"].startswith("th"):
        from thai_asr import ThaiASR
        asr = ThaiASR(job["model"])
        align, hear = lambda line: align_thai(asr, line, names), asr.text
    else:
        model, lang = whisper_model(job.get("whisper", "small"), job.get("cache")), job["lang"][:2]
        align = lambda line: align_whisper(model, line, lang, names)
        hear = lambda x: " ".join(s.text.strip() for s in model.transcribe(x.astype(np.float32), language=lang)[0])
    if job.get("listen"):
        done = listen(job, hear)
    elif job.get("take"):
        done = split_take(job, align, hear, None if job["lang"].startswith("th") else lambda x: read(model, x, lang))
    else:
        done = {l["id"]: for_javascript(thai.shown(l["text"]), align(l)) for l in job["lines"]}
    write_json(sys.argv[2], done)


if __name__ == "__main__":
    main()
