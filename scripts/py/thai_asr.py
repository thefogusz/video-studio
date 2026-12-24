"""OpenThai2.1 ASR Edge (iApp, 33M parameters) on the CPU: numpy + onnxruntime + sentencepiece.

The model files come from https://huggingface.co/iapp/OpenThai2.1-ASR-Edge-20261205 ("studio setup --thai" downloads
them; OpenThai Community License 1.1). The front end and the decoding follow the edge_onnx.py that ships with the model.
"""
import json
import os
import re

import numpy as np

SR, FRAME = 16000, 1280                                            # a frame of the model's answer is 80 ms


class ThaiASR:
    def __init__(self, folder, threads=4):
        import onnxruntime as ort
        import sentencepiece as spm
        self.meta = m = json.load(open(os.path.join(folder, "meta.json")))
        z = np.load(os.path.join(folder, "frontend.npz"))
        self.fb, self.window = z["fb"].astype(np.float32), np.zeros(m["n_fft"], np.float32)
        lead = (m["n_fft"] - m["win"]) // 2
        self.window[lead:lead + m["win"]] = z["window"]
        with open(os.path.join(folder, "tokenizer.model"), "rb") as f:
            self.sp = spm.SentencePieceProcessor(model_proto=f.read())      # given the path, it finds no file under a folder with a Thai name on Windows
        self.folder, self.threads, self.ort, self.net = folder, threads, ort, {}
        self.blank, self.last = m["blank_id"], (None, None)

    def session(self, name, threads=None):
        if name not in self.net:
            o = self.ort.SessionOptions()
            o.intra_op_num_threads, o.inter_op_num_threads = threads or self.threads, 1
            o.add_session_config_entry("session.intra_op.allow_spinning", "0")
            self.net[name] = self.ort.InferenceSession(os.path.join(self.folder, name + ".onnx"), o, providers=["CPUExecutionProvider"])
        return self.net[name]

    def features(self, x):
        m = self.meta
        x = np.asarray(x, np.float32)
        n = len(x) // m["hop"] + 1
        if m["preemph"]:
            x = np.concatenate([x[:1], x[1:] - m["preemph"] * x[:-1]])
        x = np.pad(x, (m["n_fft"] // 2,) * 2, mode="reflect")
        spec = np.fft.rfft(np.lib.stride_tricks.sliding_window_view(x, m["n_fft"])[::m["hop"]] * self.window, axis=1)
        mag = spec.real.astype(np.float32) ** 2 + spec.imag.astype(np.float32) ** 2
        if m["mag_power"] != 2.0:
            mag = np.sqrt(mag) ** m["mag_power"]
        mel = np.log(mag @ self.fb.T + m["log_guard"])[:n]
        mel = (mel - mel.mean(0)) / (np.sqrt(((mel - mel.mean(0)) ** 2).sum(0) / max(len(mel) - 1, 1)) + 1e-5)
        f = mel.T[None].astype(np.float32)
        return f, np.array([f.shape[2]], np.int64)

    def parts(self, x, most=240):
        """[[first, past last], ...] samples. The model cannot take 400 s at once: a long recording is cut at quiet places."""
        out, a = [], 0
        while len(x) - a > most * SR:
            lo, hi = a + most // 2 * SR, a + most * SR
            loud = np.convolve(np.abs(x[lo:hi]).reshape(-1, FRAME).max(1), np.ones(5), "valid")
            out.append([a, lo + (2 + int(np.argmin(loud))) * FRAME])
            a = out[-1][1]
        return [*out, [a, len(x)]]

    def ctc(self, x):
        """Log-probabilities [frames, tokens] and the length of a frame in seconds."""
        if self.last[0] is x:                                      # a take is searched several times
            return self.last[1]
        out = []
        for a, b in self.parts(x):
            f, n = self.features(x[a:b])
            lp = self.session("ctc").run(None, {"audio_signal": f, "length": n})[0][0].astype(np.float64)
            out.append(lp if b == len(x) else lp[: (b - a) // FRAME])
        lp = np.vstack(out)
        self.last = x, (lp, len(x) / SR / len(lp))
        return self.last[1]

    def text(self, x):
        """What is said."""
        return " ".join(filter(None, (self.read(x[a:b]) for a, b in self.parts(x))))

    def read(self, x):
        """The more accurate transducer head, greedy."""
        m = self.meta
        f, n = self.features(x)
        enc, length = self.session("encoder").run(None, {"audio_signal": f, "length": n})
        join, nd = self.session("decoder_joint", 1), len(m["durations"])
        h = np.zeros((m["pred_layers"], 1, m["pred_hidden"]), np.float32)
        c, tok, one, out, t = np.zeros_like(h), np.array([[self.blank]], np.int32), np.array([1], np.int32), [], 0
        while t < int(length[0]):
            frame, added, skip = enc[:, :, t:t + 1], 0, 1
            while added < m["max_symbols"]:
                logits, _, h2, c2 = join.run(None, {"encoder_outputs": frame, "targets": tok, "target_length": one, "input_states_1": h, "input_states_2": c})
                v = logits[0, 0, 0]
                k, skip = int(v[:-nd].argmax()), m["durations"][int(v[-nd:].argmax())]
                if k != self.blank:
                    out.append(k)
                    h, c, tok = h2, c2, np.array([[k]], np.int32)
                elif skip == 0:
                    added = m["max_symbols"]
                    break
                added += 1
                t += skip
                if skip:
                    break
            if added == m["max_symbols"]:
                t += 1
        return self.sp.decode(out)


def force_align(asr, x, chars, voice):
    """When each character of a known text is spoken. chars: what is said, without spaces; thai.ANY stands for a word
    the text does not spell. voice: common.voiced(x). Returns (start of each character, end of the last one, log-probability of each)."""
    from common import leave_silence
    from thai import ANY
    lp, step = asr.ctc(x)
    lp = np.hstack([lp, lp.max(1, keepdims=True) - 0.35])          # the ANY column: a little worse than the best guess
    ids, spans, at = [], [], 0
    for part in re.split(f"({ANY})", "".join(chars)):
        if part == ANY:
            ids.append(lp.shape[1] - 1)
            spans.append((at, at + 1))
            at += 1
            continue
        for p in asr.sp.encode(part, out_type=str) if part else []:
            text = p.replace("\u2581", "")
            if not text:
                continue
            bare = asr.sp.piece_to_id(text)
            ids.append(bare if at and p != text and bare != asr.sp.unk_id() else asr.sp.piece_to_id(p))
            spans.append((at, at + len(text)))
            at += len(text)
    if not ids:
        raise ValueError("there is nothing to say in this text")
    if len(lp) < len(ids):
        raise ValueError("the recording is too short for this text")
    # Viterbi over blank, piece, blank, piece ... blank
    n = 2 * len(ids) + 1
    label = np.full(n, asr.blank)
    label[1::2] = ids
    score, back = np.full(n, -1e30), np.zeros((len(lp), n), np.int8)
    score[:2] = lp[0, label[:2]]
    skip = np.zeros(n, bool)
    skip[3::2] = [a != b for a, b in zip(ids, ids[1:])]           # two equal pieces need a blank between them
    for t in range(1, len(lp)):
        ways = np.stack([score, np.r_[-1e30, score[:-1]], np.where(skip, np.r_[-1e30, -1e30, score[:-2]], -1e30)])
        back[t] = ways.argmax(0)
        score = ways[back[t], np.arange(n)] + lp[t, label]
    s = n - 1 if score[-1] > score[-2] else n - 2
    path = [s]
    for t in range(len(lp) - 1, 0, -1):
        s -= int(back[t, s])
        path.append(s)
    path = np.array(path[::-1])
    frames = [np.where(path == 2 * k + 1)[0] for k in range(len(ids))]
    # A piece fires a little after its sound starts: 40 ms was the best shift on three Thai voices with known word times.
    first = np.maximum(0, np.array([f[0] for f in frames]) * step - 0.04)
    last = (frames[-1][-1] + 1) * step
    first = np.array(leave_silence(first, last, voice))
    end = np.r_[first[1:], last]
    start, sure = np.zeros(at), np.zeros(at)
    for (a, b), s0, s1, f, k in zip(spans, first, end, frames, ids):
        for j in range(a, b):
            start[j], sure[j] = s0 + (s1 - s0) * (j - a) / (b - a), lp[f, k].mean()
    return start, float(end[-1]), sure
