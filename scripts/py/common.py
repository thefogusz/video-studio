"""Shared by the Python tools: sound in and out through ffmpeg, loudness, levels."""
import json
import os
import subprocess
import sys
import time
import wave

import numpy as np
from scipy.signal import lfilter

SR = 48000


def die(message):
    print(f"studio: {message}", file=sys.stderr)
    sys.exit(1)


def ffmpeg(args, data=None):
    try:
        r = subprocess.run(["ffmpeg", "-hide_banner", "-nostdin" if data is None else "-y", "-v", "error", *map(str, args)], input=data, capture_output=True)
    except FileNotFoundError:
        die("ffmpeg is not on PATH")
    if r.returncode:
        die(f"ffmpeg: {r.stderr.decode('utf-8', 'replace').strip()}")
    return r.stdout


def load(path, sr=SR, channels=2, clock=False):
    """Any audio or video file as float64 [samples, channels]. clock: on the file's own clock, for the sound of a video. A
    track that starts late begins with silence, and a gap stays a gap."""
    on_time = ["-af", f"aresample={sr}:async=1:first_pts=0"] if clock else []
    raw = ffmpeg(["-i", path, "-map", "0:a:0", *on_time, "-f", "f32le", "-ac", channels, "-ar", sr, "-"])
    return np.frombuffer(raw, np.float32).astype(np.float64).reshape(-1, channels)


def swap(part, path):
    """Put a finished file in its place in one step: a preview or a render may be reading the old one."""
    for tries in range(40, -1, -1):
        try:
            return os.replace(part, path)
        except PermissionError:                              # Windows refuses while someone has it open
            if not tries:
                os.remove(part)
                die(f"{path} is in use by another program")
            time.sleep(0.25)


def save(path, x, sr=SR):
    """24-bit WAV. Values outside -1..1 are clipped, so limit first."""
    x = np.asarray(x, np.float64)
    x = x[:, None] if x.ndim == 1 else x
    i = np.clip(np.round(x * 8388607), -8388608, 8388607).astype("<i4")
    part = f"{path}.{os.getpid()}.part"
    with wave.open(part, "wb") as w:
        w.setnchannels(x.shape[1])
        w.setsampwidth(3)
        w.setframerate(sr)
        w.writeframes(i.reshape(-1, 1).view(np.uint8).reshape(-1, 4)[:, :3].tobytes())
    swap(part, path)


def db(x):
    return 20 * np.log10(np.maximum(np.abs(x), 1e-12))


def gain(d):
    return 10 ** (d / 20)


def rms(x):
    return float(np.sqrt(np.mean(np.square(x)))) if len(x) else 0.0


def k_weight(x):
    """ITU-R BS.1770 weighting at 48 kHz."""
    y = lfilter([1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585], x, axis=0)
    return lfilter([1, -2, 1], [1, -1.99004745483398, 0.99007225036621], y, axis=0)


def blocks(x, seconds=0.4, step=0.1):
    """Loudness (LUFS) of each window. x is stereo at 48 kHz."""
    y = np.cumsum(np.vstack([np.zeros((1, x.shape[1])), k_weight(x) ** 2]), axis=0)
    n, h = int(seconds * SR), int(step * SR)
    if len(x) < n:
        e = (y[-1] / max(1, len(x))).sum()
        return np.array([-0.691 + 10 * np.log10(e + 1e-15)])
    i = np.arange(0, len(x) - n + 1, h)
    return -0.691 + 10 * np.log10(((y[i + n] - y[i]) / n).sum(axis=1) + 1e-15)


def loudness(x):
    """Integrated loudness (LUFS), gated as in BS.1770-4. Short sounds are measured whole."""
    b = blocks(x)
    b = b[b > -70]
    if not len(b):
        return -70.0
    mean = lambda v: 10 * np.log10(np.mean(10 ** (v / 10)))
    b = b[b > mean(b) - 10]
    return float(mean(b))


def peaks(x):
    """For every sample the highest point between it and the next, from 4x oversampling. Ten seconds at a time: a film in
    one piece takes more than half a gigabyte a minute."""
    from scipy.signal import resample_poly
    out, step, side = np.zeros(len(x)), SR * 10, 64
    for a in range(0, len(x), step):                               # with a little of the neighbours, or the edge of a piece rings
        b, lead = min(len(x), a + step), min(a, side)
        up = np.abs(resample_poly(x[a - lead:b + side], 4, 1, axis=0))[lead * 4:(lead + b - a) * 4]
        out[a:b] = up.max(axis=1).reshape(-1, 4).max(axis=1)
    return out


def true_peak(x):
    """Highest point of the wave, between the samples as well, in dBTP."""
    return float(db(peaks(x).max(initial=0)))


def limit(x, ceiling=-1.0, look=0.005, release=0.08):
    """Look-ahead limiter on the 4x oversampled peak, so the peaks between samples stay under the ceiling as well."""
    from scipy.ndimage import maximum_filter1d, uniform_filter1d
    top, peak = gain(ceiling), peaks(x)
    if peak.max(initial=0) <= top:
        return x
    n, r = int(look * SR), int(release * SR)
    need = np.minimum(1, top / np.maximum(peak, 1e-9))
    held = -maximum_filter1d(-need, 2 * n + 1)                    # the reduction starts before the peak and holds past it
    slow = np.minimum(held, lfilter([1 / r], [1, -(1 - 1 / r)], held, zi=[held[0] * (1 - 1 / r)])[0])      # and it lets go slowly
    g = uniform_filter1d(slow, n)
    return x * np.minimum(g, 1)[:, None]


def master(x, target=-14.0, ceiling=-1.5, most=60.0):
    """Bring a finished mix to one loudness with its true peaks under the ceiling. Returns it and the gain used (dB)."""
    d = min(most, target - loudness(x))
    y = limit(x * gain(d), ceiling)
    for _ in range(3):                                             # limiting costs a little loudness: give it back
        more = target - loudness(y)
        if not 0.15 < more < 3 or d >= most:
            break
        d += more
        y = limit(x * gain(d), ceiling)
    return y, d


def envelope(x, block=0.005):
    """Peak level of each short block, mono."""
    n = max(1, int(block * SR))
    m = np.abs(x) if x.ndim == 1 else np.abs(x).max(axis=1)
    m = m[: len(m) // n * n] if len(m) >= n else np.pad(m, (0, n - len(m)))
    return m.reshape(-1, n).max(axis=1), n


def onset(x):
    """Where the ear puts a sound: the first block within 12 dB of its peak. Seconds."""
    e, n = envelope(x)
    if e.max() <= 0:
        return 0.0
    return float(np.argmax(e >= e.max() * gain(-12)) * n / SR)


def apex(x):
    """The loudest moment of a swelling sound such as a whoosh. Seconds."""
    e, n = envelope(x, 0.02)
    k = np.ones(5) / 5
    return float(np.argmax(np.convolve(e, k, "same")) * n / SR)


def read_json(path):
    with open(path, encoding="utf-8-sig") as f:
        return json.load(f)


def write_json(path, data):
    part = f"{path}.{os.getpid()}.part"
    with open(part, "w", encoding="utf-8", newline="\n") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    swap(part, path)


def voiced(x, rate):
    """For every 10 ms of a recording: is there a voice, or only the room?"""
    from scipy.ndimage import maximum_filter1d
    n = rate // 100
    if len(x) < n:
        return np.zeros(1, bool)
    m = np.abs(x[: len(x) // n * n]).reshape(-1, n).max(1)
    near = maximum_filter1d(m, 1001, mode="nearest")               # the loudest within 5 s: one clap does not make a quiet voice silence
    return m > np.maximum(near * gain(-38), np.quantile(m, 0.05) * 2)


def settle(words, voice):
    """Speech recognisers let a word reach over the pause beside it. [(text, start, end), ...] in, [[start, end], ...] out:
    such a word goes to the side of the pause where there is time to say it, and the first word after a pause begins with
    the voice. voice: from voiced()."""
    times = []
    for text, a, b in words:
        i, j, quiet = int(a * 100), min(int(b * 100), len(voice)), 0
        for k in range(i, j):
            quiet = 0 if voice[k] else quiet + 1
            if quiet == 25 and voice[i:k].any() and voice[k:j].any():      # 0.25 s of silence inside it
                pause, back = k - 24, k + int(np.argmax(voice[k:j]))
                if voice[i:pause].sum() / 100 < 0.03 * len(text.strip()):
                    a, i = back / 100 - 0.02, back
                else:
                    b = pause / 100 + 0.02
                    break
        times.append([float(a), float(b)])
    starts, out = leave_silence([a for a, _ in times], times[-1][1] if times else 0, voice), []
    for a, (_, b) in zip(starts, times):
        i = first = min(int(a * 100), len(voice))
        while first > max(0, i - 25) and voice[first - 1]:
            first -= 1
        if i > first > i - 25 and (not out or out[-1][1] <= first / 100 + 0.03):
            a = max(0, first / 100 - 0.02)
        out.append([a, max(b, a + 0.02)])
    return out


def leave_silence(starts, end, voice, least=0.15):
    """Speech recognisers put the first word after a pause at the beginning of the pause. Move whatever starts in a
    silence to where the voice comes back. starts: sorted seconds; end: of the last one; voice: from voiced()."""
    starts, k = [float(s) for s in starts], 0
    while k < len(starts):
        i = j = min(int(starts[k] * 100), len(voice) - 1)
        while j < len(voice) and not voice[j]:
            j += 1
        back, m = j / 100 - 0.02, k
        while m < len(starts) and starts[m] < back:
            m += 1
        room = (starts[m] if m < len(starts) else end) - back
        if j < len(voice) and (j - i) / 100 >= least and room >= 0.05 * (m - k):
            starts[k:m] = [back + room * q / (m - k) for q in range(m - k)]
        k = max(m, k + 1)
    return starts


def whisper_model(name, folder):
    """faster-whisper on the processor. A model that is not here yet is fetched, and that is said: it takes minutes."""
    from faster_whisper import WhisperModel, download_model
    if not os.path.isdir(name):
        try:
            download_model(name, cache_dir=folder, local_files_only=True)
        except Exception:
            size = {"small": " (0.5 GB)", "medium": " (1.5 GB)", "large-v3": " (3 GB)"}.get(name, "")
            print(f"fetching the Whisper model {name}{size}, once", file=sys.stderr, flush=True)
    return WhisperModel(name, device="cpu", compute_type="int8", download_root=folder)
