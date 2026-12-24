# Sound: effects, ambience, music, mix

You cannot hear. Everything here is decided from the picture and checked by measuring. Say so in the report, and ask
the user to listen once.

## What gets a sound

Run `studio events my-film` first: it lists cuts, things that appear, moves with their fastest moment, and stops. A
sound needs one of these as its reason.

- **Few.** Of 39 launch and motion films measured by earshot's author, those led by music carry two to five effects.
  Most cuts are silent. Limits that keep a short film clean: two whooshes and one riser in 30 s, one big hit every
  40 s.
- **Something that happens, not something that is there.** A stick goes into sand, a page turns, a light dies. Not every
  word, not every title.
- **The hit after a stop.** Music that stops 0.15 to 0.5 s before the reveal does more than a louder hit.
- **Never on top of the key word.** Place a hit in the gap before or after it: `"at": "hook.end + 0.05"`.
- No bells, marimbas or chimes as effects: they fight with the music's key.
- A place has a sound of its own: one bed per location, quiet, changing with the cut or 0.2 to 0.5 s before it.
- End on something: the last chord, the logo's hit. Not a fade into nothing.

## Write it into timeline.json

```json
"sfx": [
  { "id": "stick", "at": "ask:ปัก", "make": "a wooden stick thrust into dry sand" },
  { "id": "turn", "at": "flip", "align": "peak", "make": "a slow heavy whoosh", "gain": -3 },
  { "id": "tick", "at": ["right", "left"], "make": "one soft tick of a mechanical clock" },
  { "id": "gong", "at": "end - 2", "make": "a deep temple gong struck once", "with": "codex", "length": 6 }
],
"beds": [ { "id": "desert", "from": "s2", "to": "s3", "make": "a light dry wind over sand dunes" } ],
"music": [ { "id": "theme", "score": { "mood": "curious", "end": "last.end + 0.3" } } ]
```

| Field | |
|---|---|
| `at` | a time, or a list of times. A repeated sound is shifted in pitch a little each time (`"vary": false` stops that) |
| `align` | which moment of the sound lands on the time: `onset` its attack (default), `peak` its crest (whooshes, on the fastest frame), `end` (risers, on the cut), `start` |
| `gain`, `pitch`, `cut` | dB; semitones; seconds to keep |
| `offscreen` | `true` when nothing on screen causes it, on purpose |
| `make`, `with`, `length`, `design`, `seed` | what `studio sfx` is to make: the words, the maker (`earshot` or `codex`), seconds, one of earshot's designs by name, another take |
| beds: `from`, `to`, `in`, `out`, `skip` | a shot or a time; fades and what to leave out at the front, in seconds. Beds repeat without a seam |
| music: `file`, `from`, `to`, `skip`, `loop` | a recording of your own instead of a `score` |

A file you put at `audio/sfx/<id>.wav` (or `audio/music/<id>.wav`) yourself is used as it is and never replaced.

## Where sounds come from

`studio sfx my-film` makes what the lists describe, and `audio/sounds.json` records where each one came from. A sound the
film no longer uses is marked `unused` there.

1. **earshot** (default: offline, free, no credit needed). 922 designs learned from public-domain recordings or built
   from them: footsteps, doors, paper, cloth, water, metal, switches, animals, crowds, weather beds, film and interface
   sounds. Ask in English, the thing first, then how: "a heavy wooden door falling shut, far away". One thing for each
   sound: "a breeze with birds" came back as a breeze alone. Read the answer: the design it took, its length, its peak.
   Takes of one design differ (a whoosh came out 0.4 s and 2.8 s long): `"length": 0.5` settles that. `studio sfx
   --search "wooden door"` lists the designs, for `"design"`. When the answer says it makes no such thing and gives the
   nearest, the file is a stand-in: say so, or go on to 2.
2. **Codex** (`"with": "codex"`). The Sound plugin of OpenAI's Codex app makes any sound you can describe, up to 3
   minutes long, also instrumental music. It runs on the user's ChatGPT plan and uses up its limits; it takes minutes, so run
   it in the background, all sounds of a film in one go. Needs the Codex app, signed in, with the Sound plugin on. When
   the limit is reached the command says when it opens again; `studio sfx my-film --offline` fills in with earshot until
   then. Its files carry an inaudible watermark (SynthID).
3. **The user's own library** or a paid one (Artlist, Epidemic): ask first, note the licence per file.
4. **Free libraries:** Freesound (CC0, or CC BY with credit; never NC), Sonniss GDC bundles (large), Mixkit. YouTube and
   Spotify rips never. BBC Sound Effects are for personal and research use only.
5. **Chip sounds:** ZzFX, jsfxr, ChipTone, when the picture is a game.

Ask once per film whether made sounds are fine or the user wants recordings: a documentary often wants recordings, a tech
launch does not care.

## Music

`studio score my-film` composes it in code on the film's own clock: nothing to license, nothing to pay, and it lands on
the cuts.

```json
"score": { "mood": "tense", "end": "last.end + 0.3",
           "sections": [ { "at": 0, "level": 1 }, { "at": "s2", "level": 2 }, { "at": "s4", "level": 3 },
                         { "at": "reveal - 0.4", "level": 0 }, { "at": "reveal", "level": 4 } ] }
```

- Moods: curious, warm, tense, playful, drive, wonder. Levels: 0 stop, 1 pad, 2 + figure, 3 + bass and light drums,
  4 everything. Each section starts on a downbeat exactly at its time, because the tempo bends slightly between them.
- Change level where the story turns, two to four times in a minute. Level 0 just before the reveal.
- `chords`, `melody`, `bpm` and `seed` make it yours: `"melody": ["A4 . . C5 . . E5 .", "D5 . C5 . A4 . . ."]`.
- It is a film bed, not a song. For a song: the user's own track, a licensed one, `"with": "codex"`, or a paid
  service after they agreed to the price.

## Mix

`studio mix my-film` writes `build/mix.wav`, stems for an editor, and `build/mix.json`. `render` and `preview` run it
themselves. Every line of speech is brought to one loudness, music steps back 9 dB while someone speaks and makes room
where consonants live, the whole goes to -14 LUFS with true peaks under -1.5 dB.

Defaults, changed in `"mix"`: `voice` -17, `sfx` -20, `beds` -34, `music` -26 (LUFS), `duck` -9 dB, `target` -14,
`peak` -1.5 dBTP. -14 suits TikTok, Reels, Shorts and YouTube; -16 a podcast.

Read what it prints:
- "stands only 6 dB above the rest": the line drowns. Lower the music or move the effect.
- "effect ... is silent", "missing file": fix before anything else.
- `studio events` then checks the effects against the picture: ORPHAN has no event within 0.1 s, and hints say when
  effects crowd the voice or music hides the place.

## Check by measuring

`studio verify` measures loudness, peaks, drop-outs, the step between sound and picture, and transcribes the voice out
of the finished mix. When the user has earshot with its listening models (`pip install "earshot[listen]"`, about 1.1 GB,
ask first), it can say what a sound is heard as:

```
earshot describe audio/sfx/stick.wav          what it is heard as
earshot timeline out/film_v001.mp4            events in the sound against cuts in the picture
```

A sound that is heard as something else is remade, not explained away.

## Without a film project

```
ffmpeg -i video.mp4 -i whoosh.wav -i hit.wav -filter_complex "[1:a]adelay=2400:all=1,asetpts=N/SR/TB,volume=0.6[w];[2:a]adelay=3000:all=1,asetpts=N/SR/TB,volume=0.9[h];[0:a][w][h]amix=inputs=3:duration=first:normalize=0,alimiter=limit=0.84:level=0:latency=1[a]" -map 0:v -map "[a]" -c:v copy -c:a aac -b:a 192k out.mp4
```

`adelay` counts milliseconds. `normalize=0` keeps `amix` from turning everything down. Loudness is set last, in two
passes (`footage.md`).
