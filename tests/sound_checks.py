"""Run by sound.test.mjs in the tool environment. Every check prints one line; the last line counts them."""
import importlib.util
import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts", "py"))
from common import SR, apex, db, limit, load, loudness, master, onset, peaks, settle, true_peak, voiced  # noqa: E402

done = 0


def check(name, ok, detail=""):
    global done
    if not ok:
        sys.exit(f"FAILED: {name} {detail}")
    done += 1
    print("ok", name, detail)


def tone(hz, level, seconds=5, sides=(1, 1)):
    t = np.arange(int(seconds * SR)) / SR
    return (10 ** (level / 20) * np.sin(2 * np.pi * hz * t))[:, None] * np.array(sides, float)


# ITU-R BS.1770: a 997 Hz sine at full scale in one channel reads -3.01 LUFS. EBU Tech 3341, case 1: a stereo 1 kHz sine at -23 dBFS reads -23.
check("loudness, one channel", abs(loudness(tone(997, 0, sides=(1, 0))) + 3.01) < 0.05)
check("loudness, stereo", abs(loudness(tone(1000, -23, 20)) + 23) < 0.1)
quiet = np.vstack([tone(1000, -36, 10), tone(1000, -23, 60), tone(1000, -36, 10)])       # case 3: the gate leaves the quiet parts out
check("loudness, gate", abs(loudness(quiet) + 23) < 0.1, f"{loudness(quiet):.2f}")
t = np.arange(SR) / SR
between = np.sin(2 * np.pi * SR / 4 * t + np.pi / 4)[:, None] * 0.5 * np.ones(2)          # samples miss the crest by 3 dB
check("true peak between samples", abs(true_peak(between) - db(0.5)) < 0.3, f"{true_peak(between):.2f} dBTP, samples say {db(np.abs(between).max()):.2f}")

check("true peak of a long sound", abs(true_peak(tone(997, -6, 25)) + 6) < 0.05, f"{true_peak(tone(997, -6, 25)):.2f}")

rng = np.random.default_rng(3)
long, SR_10 = rng.normal(0, 0.1, (SR * 21, 2)), SR * 10                                   # looked through in pieces of ten seconds
from scipy.signal import resample_poly  # noqa: E402
around = slice(SR_10 - 500, SR_10 + 500)
once = np.abs(resample_poly(long[SR_10 - 1000:SR_10 + 1000], 4, 1, axis=0)).max(1).reshape(-1, 4).max(1)[500:1500]
check("the pieces join without a seam", np.allclose(peaks(long)[around], once, atol=1e-6))

loud = rng.normal(0, 0.12, (SR * 6, 2))
loud[SR * 2:SR * 2 + 300] *= 7
out = limit(loud, -1.5)
check("limiter holds the ceiling", true_peak(out) < -1.4, f"{true_peak(limit(loud, -1.5)):.2f}")
check("limiter leaves the rest alone", np.allclose(out[SR * 4:], loud[SR * 4:], atol=1e-3))
done_mix, added = master(loud * 0.05, -14, -1.5)
check("master reaches its loudness", abs(loudness(done_mix) + 14) < 0.3 and true_peak(done_mix) < -1.3, f"{loudness(done_mix):.2f} LUFS, {true_peak(done_mix):.2f} dBTP")

hit = np.zeros((SR, 2))
hit[int(0.3 * SR):int(0.3 * SR) + 2000] = 0.5
check("onset", abs(onset(hit) - 0.3) < 0.006)
swell = np.sin(np.pi * np.clip(np.arange(SR) / SR / 0.8, 0, 1))[:, None] ** 4 * rng.normal(0, 0.2, (SR, 2))
check("apex of a whoosh", abs(apex(swell) - 0.4) < 0.06, f"{apex(swell):.2f}")

from recut import find  # noqa: E402

talk = np.zeros((SR * 4, 2))
for a, b in ((0.5, 1.2), (2.0, 2.6), (2.75, 3.5)):                                        # two words, 0.8 s of nothing, two words close together
    talk[int(a * SR):int(b * SR)] = rng.normal(0, 0.1, (int(b * SR) - int(a * SR), 2))
talk[int(1.6 * SR):int(1.604 * SR)] = 0.2                                                 # a click in the pause
found = find({"pause": 0.5, "gaps": [], "words": []}, talk)["silences"]
check("a long pause is found whole, a short one is not", [[round(x, 1) for x in s] for s in found] == [[0.0, 0.5], [1.2, 2.0], [3.5, 4.0]], str(found))

from score import chord, compose, lay_beats, note  # noqa: E402

check("notes", (note("C4"), note("A4"), note("Bb3"), note("Cb4"), note("B#3")) == (60, 69, 58, 59, 60))
check("chords on every root", chord("Cb")[0] == chord("B")[0] and chord("E#m7")[0] == chord("Fm7")[0])
quick = {"sections": [{"at": 0, "level": 3}, {"at": 0, "level": 1}], "seed": 2}
check("two sections at one time: the last counts", np.allclose(compose(quick, 5)[0], compose({**quick, "sections": quick["sections"][1:]}, 5)[0]))
check("silence can be asked for", not compose({"sections": [{"at": 0, "level": 0}, {"at": 2, "level": 0}]}, 4)[2])
check("chords", {x % 12 for x in chord("Dm9")[0]} == {2, 5, 9, 0, 4})
beats, bpm = lay_beats([0, 7.3, 12.1], 20, 80, 100)
check("sections start on a downbeat", all(any(abs(b["t"] - s) < 1e-9 and b["beat"] == 0 for b in beats) for s in (0, 7.3, 12.1)), f"{bpm} bpm")

if importlib.util.find_spec("pythainlp"):
    import thai
    check("common words win", thai.split("เขาบอกว่าไม่ไป") == ["เขา", "บอก", "ว่า", "ไม่", "ไป"], str(thai.split("เขาบอกว่าไม่ไป")))
    check("names stay whole", "เกมสแลช" in thai.split("เล่นเกมสแลชกัน", ("เกมสแลช",)))
    names = ("โควิด-19", "ไอโฟน17", "PlayStation 5", "Go")
    cut = thai.split("โควิด-19 ไอโฟน17 เล่นPlayStation 5ที่บ้าน", names)
    check("names with numbers and spaces too", cut == ["โควิด-19", " ", "ไอโฟน17", " ", "เล่น", "PlayStation 5", "ที่", "บ้าน"], str(cut))
    check("but not inside a longer word", thai.split("Google PlayStation 50", names) == ["Google", " ", "PlayStation", " ", "50"])
    say = lambda s: "".join(c for c, _ in thai.spoken(s)[0])
    check("numbers", say("ปี 2014") == "ปีสองพันสิบสี่" and say("3.5%") == "สามจุดห้าเปอร์เซ็นต์", say("ปี 2014"))
    check("numbers in a row", say("นับ 1,2,3") == "นับหนึ่งสองสาม" and say("12,500 บาท") == "หนึ่งหมื่นสองพันห้าร้อยบาท", say("นับ 1,2,3"))
    check("repeats, capitals, readings", say("ช้า ๆ") == "ช้าช้า" and say("AI") == "เอไอ" and say("[[Steam|สตีม]]") == "สตีม", say("ช้า ๆ"))
    from align import understood
    check("the sign for a repeated word counts as the word", understood("th", "เดินไปช้า ๆ", "เดิน ไป ช้าช้า") == 1 and understood("th", "เดินไปช้าช้า", "เดินไปช้าๆ") == 1)
    check("a foreign word without a reading is reported", thai.spoken("เล่น Steam")[1] == ["Steam"])

import align  # noqa: E402

line = {"id": "x", "text": "[[Nguyen|win]], born in [[1984|nineteen eighty four]], came"}
spots = [[0, 7], [8, 12], [13, 15], [16, 21], [22, 26]]
check("spoken words know their shown word", align.tokens(line["text"], spots) == [("win", 0), ("born", 1), ("in", 2), ("nineteen", 3), ("eighty", 3), ("four", 3), ("came", 4)], str(align.tokens(line["text"], spots)))


class Heard:
    def __init__(self, word):
        self.word = word


for what, want in (("Win born in nineteen eighty-four came", {0: [0, 0], 1: [1, 1], 2: [2, 2], 3: [3, 3], 4: [5, 5]}), ("Nguyen, born in 1984 came", {0: [0, 0], 1: [1, 1], 2: [2, 2], 3: [3, 3], 4: [4, 4]})):
    got = align.matches(line, spots, [Heard(w) for w in what.split()])
    check("a name is found as it sounds and as it is written", got == want, f"{what}: {got}")
said = {"id": "x", "text": "The shadow moves from left to right for seven days."}
spots = [[0, 3], [4, 10], [11, 16], [17, 21], [22, 26], [27, 29], [30, 35], [36, 39], [40, 45], [46, 51]]
swapped = align.not_heard(said, spots, "The shadow moves from right to left for 7 days.")
check("a word that was not said is named", "left" in swapped and len(swapped) < 4, str(swapped))
check("a line that was said is not doubted", align.not_heard(said, spots, "the shadow moves, from left to right, for 7 days") == [])
voice = np.r_[np.ones(100, bool), np.zeros(60, bool), np.ones(80, bool)]                  # a pause from 1.0 to 1.6 s
settled = settle([("wait", 0.3, 0.6), ("for", 0.6, 0.9), ("minutes", 0.9, 1.9), ("please", 1.9, 2.3)], voice)
check("a word that reaches over the pause before it starts after it", abs(settled[2][0] - 1.58) < 0.011 and settled[3] == [1.9, 2.3], str(settled))
settled = settle([("wait", 0.3, 0.6), ("the", 0.6, 1.7), ("sun", 1.7, 2.3)], voice)
check("a word that reaches over the pause after it ends before it", settled[1][0] == 0.6 and abs(settled[1][1] - 1.02) < 0.011, str(settled))
settled = settle([("three", 0.5, 1.75), ("minutes", 1.75, 1.9)], voice)
check("the first word after a pause begins with the voice", abs(settled[0][1] - 1.02) < 0.011 and abs(settled[1][0] - 1.58) < 0.011, str(settled))
clap = np.r_[np.sin(np.arange(160) / 3), np.zeros(16000 * 8), 0.01 * np.sin(np.arange(16000) / 9)]      # and a voice 40 dB below it
check("a clap does not make a quiet voice silence", voiced(clap, 16000)[-100:].all() and not voiced(clap, 16000)[100:700].any())

script = ["the sun rises in the east", "a stick throws a long shadow", "at noon the shadow is short", "so the shadow moves to the right"]
take = lambda *parts: align.give([align.asked("en", s) for s in script], [align.written("en", p) for p in parts])[1]
check("a take is cut at its lines", take(*script) == [[0, 1], [1, 2], [2, 3], [3, 4]])
check("a line read with a pause in it is one line", take(script[0], "a stick throws", "a long shadow", *script[2:]) == [[0, 1], [1, 3], [3, 4], [4, 5]])
check("a line that is missing takes nothing from the others", take(script[0], script[1], script[3]) == [[0, 1], [1, 2], None, [2, 3]])
check("the last of two readings counts", take(script[0], script[1], script[0], script[1], *script[2:]) == [[2, 3], [3, 4], [4, 5], [5, 6]])
check("a line that was broken off is left out", take(script[0], "a stick throws", script[1], "wait, again", *script[2:]) == [[0, 1], [2, 3], [4, 5], [5, 6]])

fire = align.for_javascript("on 🔥 now", {"in": 0, "chars": [[0, 2, 0.1, 0.2], [3, 4, 0.2, 0.3], [5, 8, 0.3, 0.6]], "words": [[0, 2], [3, 4], [5, 8]]})
check("emoji are counted as JavaScript does", fire["words"] == [[0, 2], [3, 5], [6, 9]] and fire["chars"][2] == [6, 9, 0.3, 0.6], str(fire))
print(done, "checks")
