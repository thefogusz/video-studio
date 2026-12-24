"""Thai text for the aligner and the captions: how a line is spoken, and where its words are."""
import math
import re

# [[GameSlash|เกมสแลช]]: shown as the first, spoken as the second
MARKUP = re.compile(r"\[\[([^|\]]+)\|([^\]]+)\]\]")
ANY = "\u2605"
THAI = re.compile(r"[\u0e00-\u0e7f]")
OTHER = re.compile(r"\d[\d,.]*\d|\d|[A-Za-z][A-Za-z0-9'’-]*|\s+|[^\u0e00-\u0e7f\sA-Za-z\d]")
SYMBOLS = {"%": "เปอร์เซ็นต์", "&": "และ", "+": "บวก", "=": "เท่ากับ", "฿": "บาท", "$": "ดอลลาร์", "°": "องศา", "×": "คูณ"}
LETTERS = dict(zip("ABCDEFGHIJKLMNOPQRSTUVWXYZ", ("เอ บี ซี ดี อี เอฟ จี เอช ไอ เจ เค แอล เอ็ม เอ็น โอ พี คิว อาร์ เอส ที ยู วี ดับเบิลยู เอ็กซ์ วาย แซด").split()))


def shown(text):
    return MARKUP.sub(r"\1", text)


_dictionary = None


def whole(text, i, j):
    """Is text[i:j] a word of its own? "Go" is no name in "Google"."""
    return not any(0 < k < len(text) and re.match("[A-Za-z0-9]{2}", text[k - 1:k + 1]) for k in (i, j))


def split(text, extra=()):
    """Cut Thai text into words: as few as possible, and between equal cuts the one with the more common words.
    PyThaiNLP's newmm takes the first equal cut it meets, so it reads "บอกว่า" as "บอ|กว่า" and tears a caption there.
    extra: names and new words the dictionary does not have."""
    global _dictionary
    from pythainlp.tokenize.tcc import tcc_pos
    if _dictionary is None:
        from pythainlp.corpus import thai_words, tnc
        counts = tnc.unigram_word_freqs()
        total = sum(counts.values())
        _dictionary = {w: 8 - 0.5 * math.log((counts.get(w, 0) + 0.5) / total) for w in thai_words()}
    longest, n = 40, len(text)
    ends = {0, *tcc_pos(text)}                                     # never inside a consonant and its vowel or tone mark
    best, back = [0.0] + [math.inf] * n, [0] * (n + 1)
    for i in range(n):
        if best[i] == math.inf:
            continue
        # a name, which may hold anything (โควิด-19, PlayStation 5), costs less than its parts
        steps = [(i + len(w), 8.0 if THAI.match(w) else 0.5) for w in extra if w and text.startswith(w, i) and whole(text, i, i + len(w))]
        other = OTHER.match(text, i)
        if other:                                                  # a number, a foreign word, spaces or one symbol
            steps.append((other.end(), 1.0))
        else:
            for j in range(i + 1, min(n, i + longest) + 1):
                if not THAI.match(text[j - 1]):
                    break
                if j in ends:
                    steps.append((j, _dictionary.get(text[i:j], 40.0 + 4 * (j - i))))
        for j, c in steps:
            if best[i] + c < best[j]:
                best[j], back[j] = best[i] + c, i
    out, j = [], n
    while j:
        out.append(text[back[j]:j])
        j = back[j]
    return out[::-1]


def words(text, extra=()):
    """Word spans [start, end] of the shown text."""
    out, at = [], 0
    for w in split(text, extra):
        if w.strip():
            out.append([at, at + len(w)])
        at += len(w)
    return out


def spoken(text):
    """How the line sounds: a list of (character, position in the shown text). Numbers become words, ๆ repeats the
    word before it, capitals are spelled out. Positions are fractions inside a number or a [[shown|spoken]] pair.
    A foreign word it cannot read becomes ANY, which matches whatever is heard there; those words are returned too."""
    from pythainlp.util import num_to_thaiword
    out, unknown, at, i = [], [], 0, 0

    def put(chars, a, b):
        chars = [c for c in chars if not c.isspace()]
        out.extend((c, a + (b - a) * k / len(chars)) for k, c in enumerate(chars))

    def number(s):
        s = s.replace(",", "")
        whole, _, rest = s.partition(".")
        return num_to_thaiword(int(whole)) + ("จุด" + "".join(num_to_thaiword(int(d)) for d in rest) if rest else "")

    while i < len(text):
        m = MARKUP.match(text, i)
        if m:
            put([c for c, _ in spoken(m.group(2))[0]], at, at + len(m.group(1)))
            at += len(m.group(1))
            i = m.end()
            continue
        m = re.compile(r"(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?").match(text, i)      # 12,500 is one number, 1,2,3 are three
        if m:
            s = m.group()
            put(number(s), at, at + len(s))
            at += len(s)
            i += len(s)
            continue
        m = re.compile(r"[A-Za-z][A-Za-z'’-]*").match(text, i)
        if m:
            s = m.group()
            if s.isupper() and len(s) <= 5:
                put("".join(LETTERS[c] for c in s if c in LETTERS), at, at + len(s))
            else:
                unknown.append(s)
                out.append((ANY, float(at)))
            at += len(s)
            i += len(s)
            continue
        c = text[i]
        if c == "ๆ":
            before = shown(text[:i]).rstrip()
            last = split(before)[-1] if before else ""
            put(last, at, at + 1)
        elif c in SYMBOLS:
            put(SYMBOLS[c], at, at + 1)
        elif THAI.match(c) and c != "ฯ":
            out.append((c, float(at)))
        at += 1
        i += 1
    return out, unknown
