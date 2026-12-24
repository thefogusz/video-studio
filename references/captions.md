# Captions

Two cases, never mixed up:

- **The words are known** (a film made here, a script that was read): the text comes from the script, only the times
  come from the recording. Nothing is transcribed.
- **The words are not known** (footage): transcribe, correct by reading, then caption.

## In a film

`studio timeline my-film --captions` prints every cue with its time. `captions(film, $("#cap"))` draws them, the spoken
word in its own colour; `build/captions.srt` and `.vtt` come out as well, for the upload form of the platform.

Cues break at the writer's own spaces and punctuation, at real silences, and never inside a word or a name. When one
breaks badly:

| In `timeline.json` | |
|---|---|
| `"text": "ปี 2014\|โบลิเวียเลยกลับนาฬิกา"` | a break here, and no break is hidden across it |
| `"words": ["โบลิเวีย"]` | a name that stays whole |
| `"captions": { "mode": "phrase", "max": 16 }` | shorter cues. `pop` shows one to three words at a time, `none` draws nothing |
| `"caption": false` on a line | its words are in the picture already: not drawn, still in the .srt |

Style them in `film.css`:

```css
#cap { position: absolute; left: 7%; right: 14%; top: 280px; text-align: center; font-size: 88px; line-height: 1.45; font-weight: 800; text-wrap: balance }
.cap .w { display: inline-block }          /* one word */
.cap .on { color: #ffd54a }                /* being spoken */
.cap .past { opacity: .85 }                /* already spoken */
```

## On footage

```
studio transcribe clip.mp4 --lang th --words "GameSlash,สตีม"
studio captions clip.mp4                               prints every cue; clip.srt and clip.vtt
studio captions clip.mp4 --burn --font Prompt          clip_sub_v001.mp4
studio captions clip.mp4 --burn --mode pop             one to three words at a time
```

1. Open `clip.words.json` and read all of it: speech models write names, numbers and loanwords as they sound, and a
   caption with a wrong name is worse than none. One word a row, so a wrong name is one edit; the times stay. Rows may
   be joined (first start, last end) or split.
2. `studio captions clip.mp4` and read the cues as they will break. Speech that runs on without a pause gives no hint
   where a sentence ends: a bar in front of a word, `["|ก่อน", 2.89, 3.45]`, starts a new caption there. Again until
   they read well.
3. Then `--burn`.

Corrections belong into `clip.words.json`, because the `.srt` is written from it. An `.srt` or `.vtt` of the user's own, or
one changed by hand, is never written over: the command stops and says so. `--again` replaces it.

On a tall picture a longer cue takes two rows of about the same length. `--px` is the height of a row, about twice that
of a letter; without it the longest row decides. `--y` is the centre of the text in pixels, `--color` and `--accent` the
two colours, `--max` the characters in a cue. The font must be installed, or given with `--font-file`.

## What reads well

- One line, two at most. Thai up to about 20 characters a cue, English up to 26 on a tall frame; 42 on a wide one.
- On screen at least 0.5 s, and not through a silence.
- Tall video: the text stays between 14 % and 65 % of the height and 14 % away from the right edge. Apps cover the
  rest.
- White or cream with a dark outline or a soft shadow over pictures; no box unless the picture is busy.
- One accent colour. The word being spoken, or the one key word: not both.
- Never a break between a number and its unit, a name and its title, or after ที่, ของ, the, of.
- Captions carry the voice. A label, a date or a name of a place is a title: another place, another size.

## Subtitles that can be switched off

```
ffmpeg -i clip.mp4 -i clip.srt -map 0 -map 1 -c copy -c:s mov_text -metadata:s:s:0 language=tha soft.mp4
```

Apps for short video ignore them: burn those in, and upload the `.srt` where there is a field for it.

## Check

`studio qa` for a film (text in the way, under the buttons, too small). For a burned video look at real frames, near the
start, the middle and the end: `studio stills clip_sub_v001.mp4 --every 3 --phone`. Vowels and tone marks above and below
the line must be whole.
