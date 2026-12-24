# Delivery: last checks, cover, words for the platforms, tidying up

Read when the user approves a cut ("final", "ไฟนอล"). In this order: finish and check, then write the copy, then tidy up.

## 1. Check the file itself

```
studio verify my-film                                    the newest file in its out/
studio verify my-film/out/film_v007.mp4
studio stills my-film/out/film_v007.mp4 --every 1
```

`verify` measures the finished MP4, not the mix: frame count, colour tags, black, frozen or stray frames, loudness, true
peak, drop-outs, sound in step with the project's mix, and each line transcribed from the finished sound and compared
with the script. FAIL is wrong. warn is for you to look at: a silence you wrote is no fault. Then look at the frames, the
first and the last too, and say which parts nobody has watched or heard.

"stand-in voice" means that the computer still speaks some lines. Such a film is a draft for judging pictures and rhythm:
hand it over as one, without a `final/` folder, and name the lines to record or to buy.

| Sound | Loudness | True peak |
|---|---|---|
| TikTok, Reels, Shorts, YouTube | -14 LUFS | under -1 dB |
| Podcast | -16 LUFS (`--target -16`) | under -1 dB |
| Broadcast | what the station asks for | |

Platforms change their rules: look up the current limits for length and size when it is close.

## 2. Cover

- Ask: a separate picture, or the first frame? A separate one leaves the first frame to the hook.
- Profile grids crop a tall cover, often to 3:4: keep its words between y 240 and y 1680 of 1920.
- `studio stills my-film "flip + 0.2" --full` writes a full-size picture of any moment. Better is a page of its own,
  photographed the same way.

## 3. Words for the platforms

Written for each one, in the language of the film:

| Platform | |
|---|---|
| YouTube, Shorts | title, description, tags, playlist, the `.srt` |
| TikTok | short caption, hashtags, Duet and Stitch on or off |
| Instagram | caption, a few hashtags |
| Facebook | a post that stands by itself |

Ask for the house rules once and keep them in the project: links, sources, number of hashtags, how AI is declared (in
the text or with the platform's own switch). Every fact in the copy is in the script's sources. Publishing is the user's
step, unless they asked for it in so many words.

## 4. Hand over and tidy up

1. A folder `final/`: the film, `build/mix.wav`, `build/stems/`, the script, the captions, the cover, the copy, a contact
   sheet, `credits.txt` with every sound, font and picture that asks for a credit.
2. Check the copies in `final/` before removing anything. Tidying before the last render has cost a full rebuild.
3. `work/` and old versions in `out/` go to the Recycle Bin or Trash, not away for good, and only when the user wants
   that. `build/` can always be made again. Keep what cost money or cannot be made twice: voices, music, bought or
   generated sounds, layers, sources.
4. To stop a render stop that task alone. Never end every `node`, `python` or browser on the computer: some are not
   yours.
