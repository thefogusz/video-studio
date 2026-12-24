# Voice: script, stand-in, real take, timing

The voice is the clock. Words come first, then the voice, then pictures hung on the words.

## Write for the ear

- One thought a sentence, one sentence a line in `timeline.json`. Read it aloud; where you stumble, rewrite.
- The thing to remember is said once, plainly, near the end of its sentence.
- Length: about 150 English words a minute; Thai 230 to 300 syllables a minute with synthetic voices, slower for a calm
  story. `studio timeline` gives the real length as soon as there is a voice, and an estimate before.
- Numbers may stand as digits. In Thai "2014" is taken as สองพันสิบสี่; read another way, write both:
  `[[2014|สองศูนย์หนึ่งสี่]]` (`thai.md`).
- Silence is written too: `"gap": 0.8` before the line that matters.

## Stand-in voice

`studio voice my-film` speaks every line that has no recording with a voice of this computer, offline. Pictures and rhythm
can be judged on it. It is not for publishing: say so when you show it.

- Windows: Pattara for Thai (Settings > Time & language > Speech > Add voices), others for other languages.
  macOS: Kanya.
- `--engine edge` uses Microsoft Edge's online voices (th-TH-NiwatNeural, th-TH-PremwadeeNeural, ...). Unofficial, no
  licence to publish, and the script goes to Microsoft: ask first.
- A changed line is spoken again; the others stay. `--rate 1.1`, `--voice NAME`, `--line hook`: how a line was spoken is
  remembered, and a new line follows the others.

## The real voice

| Source | How it comes in |
|---|---|
| A person, line by line | `audio/voice/<id>.wav` (or .mp3, .m4a). It is never replaced |
| A person, in one go | `studio voice my-film --take take.wav` finds each line and cuts it out. Of a line begun or said more than once, the last good time counts. It names the lines it did not find, to be recorded alone, and what it did not use |
| A paid voice (ElevenLabs, Paxa Labs, ...) | generate line by line or section by section, save under the same names. Price first, one take first |
| An open model on the user's graphics card (VoxCPM2, Apache-2.0, 8 GB; not tested here) | the same |

A cloned voice needs the clear consent of the person it belongs to. Check that the licence of a voice covers what the
film is for: OpenJaiTTS, for example, is non-commercial.

For generated takes:
- Give the model the words as they are spoken, the captions the words as they are written: `[[Steam|สตีม]]` does both.
- Tags such as [whispers] change the whole reading: one or two in a film, never on the first line.
- Judge a take by measuring: `studio align` prints how well it matches the script and what it heard instead.

## Timing

`studio align my-film` finds the time of every word: OpenThai2.1 ASR Edge for Thai, faster-whisper for others, both on this
computer. It aligns the script to the sound; it does not guess the text. It says:

- `match 86%`: how sure it is. A synthetic voice often gets 60 to 90.
- "not heard": a word the recording leaves out or swallows.
- "the recording says something else": script against what was heard. Either the take or the script is wrong.
- "no Thai reading for ...": a foreign word whose time is a guess. Write its reading.

On three synthetic Thai voices, half of the words began within 28 to 41 ms of the time the voice itself reports, about one
frame, and nine in ten within 70 to 125 ms.

After a new take: `studio align` (or `voice`), then `studio timeline`. Everything that hangs on a word moves with it. Then
look at `qa` and `events` again, since gaps have changed.
