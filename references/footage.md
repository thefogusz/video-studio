# Footage: recut a talk, trim, join, reshape

For video that exists already. A film drawn from nothing is `film.md`; footage inside such a film is
`studio frames` (last section).

## Look at the file first

```
studio verify clip.mp4                     size, rate, colours, loudness, uneven frames, black or frozen parts
studio stills clip.mp4 --every 2           a sheet of the whole clip
```

- **Uneven frames** (phones, screen recorders) drift in editors. `recut`, `frames` and `captions` work on a steady
  copy by themselves. By hand:
  `ffmpeg -i in.mp4 -vf fps=30 -c:v libx264 -crf 14 -c:a copy steady.mp4`
- **HDR** (`smpte2084`, `arib-std-b67` in the colour line) looks washed out after a plain re-encode. The same three
  commands convert it. By hand, for iPhone HLG:
  `ffmpeg -i hdr.mov -vf "zscale=tin=arib-std-b67:pin=bt2020:min=bt2020nc:rin=tv:t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=mobius:param=0.6:desat=0:peak=4.93,zscale=t=bt709:m=bt709:r=tv,format=yuv420p" -c:v libx264 -crf 16 -c:a copy sdr.mp4`

## A person talking to the camera

```
studio transcribe take.mp4 --lang th
studio recut take.mp4
```

Read the transcript first and correct it in `take.words.json`. Below it `transcribe` lists stretches as loud as speech in
which it heard no word: a cough, a filler, or a word it missed. No such list does not mean that every word is right.

`recut` proposes: pauses over half a second, fillers (เอ่อ, อืม, um, uh), and sentences said again, of which the last
one stays. Nothing is cut yet. Open `take.cuts.json`, read the dropped lines, turn `"keep"` around where it is wrong,
and add cuts of your own, whole sentences that say nothing: `{ "keep": false, "from": 12.4, "to": 15.1 }`, anywhere in the
list. Then

```
studio recut take.mp4 --render --punch 1.08 --crop 9:16 --center 0.45
```

Judgement the tool does not have:
- แบบ, ก็คือ, like, you know are words as often as fillers. It leaves them; cut them in the transcript when they are not.
- When a sentence was said twice, the last take is usually the one that was meant. Read both.
- Pauses: `--pause 0.35` for social, `--pause 0.7` for a long talk, none cut around a thought that needs to land.
- A jump in a face looks like a mistake unless it looks meant: `--punch 1.08`, another picture over the cut, or the
  sound of the next sentence 0.3 to 0.8 s before its picture.
- `--center` is where the person stands in the source, 0 at its left edge, 1 at its right. Look at a still first.
- Captions come last, from the cut film: `recut` writes its transcript already. A word in it that makes no sense is
  often heard right in the shorter film: `studio transcribe take_cut_v001.mp4 --again`, then compare.

Look at the joins: `--render` prints their times. `studio stills take_cut_v001.mp4 --around 12.4` for a few of them.

**Tall, and on to an editor.** An `.xml` or `.edl` holds the cuts, not the crop. Make the take tall first (below), then
transcribe and cut that file: `studio recut tall.mp4 --render --xml --edl`.

## Trim

```
ffmpeg -ss 65.5 -i in.mp4 -t 12.5 -c:v libx264 -crf 17 -pix_fmt yuv420p -c:a aac -b:a 256k -movflags +faststart clip.mp4
ffmpeg -ss 65.5 -i in.mp4 -t 12.5 -c copy rough.mp4
```

The first is exact to the frame. The second copies: instant and lossless, but it starts at the key frame before.

## Join

Parts from one source, same size, rate and codec: `list.txt` holds `file 'a.mp4'` on each line.

```
ffmpeg -f concat -safe 0 -i list.txt -c copy joined.mp4
```

Parts that differ are brought to one shape first:

```
ffmpeg -i a.mp4 -i b.mp4 -filter_complex "[0:v]scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:-1:-1,setsar=1,fps=30,format=yuv420p[v0];[1:v]scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:-1:-1,setsar=1,fps=30,format=yuv420p[v1];[0:a]aresample=48000,aformat=channel_layouts=stereo[a0];[1:a]aresample=48000,aformat=channel_layouts=stereo[a1];[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][a]" -map "[v]" -map "[a]" -c:v libx264 -crf 17 -c:a aac -b:a 256k joined.mp4
```

A cross-fade of half a second between two parts of the same size, where `offset` is the length of the first part minus
0.5:

```
ffmpeg -i a.mp4 -i b.mp4 -filter_complex "[0:v]settb=AVTB,fps=30[x];[1:v]settb=AVTB,fps=30[y];[x][y]xfade=transition=fade:duration=0.5:offset=3.5[v];[0:a][1:a]acrossfade=d=0.5[a]" -map "[v]" -map "[a]" -c:v libx264 -crf 17 -pix_fmt yuv420p -c:a aac -b:a 256k faded.mp4
```

## Another shape

```
ffmpeg -i in.mp4 -vf "crop=ih*9/16:ih:'clip(iw*0.5-ow/2,0,iw-ow)':0,scale=1080:1920:flags=lanczos,setsar=1" -c:v libx264 -crf 17 -pix_fmt yuv420p -c:a copy tall.mp4
ffmpeg -i in.mp4 -filter_complex "[0:v]split[a][b];[a]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,gblur=sigma=30[bg];[b]scale=1080:-2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1,format=yuv420p[v]" -map "[v]" -map "0:a?" -c:v libx264 -crf 17 -c:a copy tall_blur.mp4
```

`iw*0.5` in the first line is where the subject stands, as with `--center`: 0 at the left edge, 1 at the right.

## Speed

```
ffmpeg -i in.mp4 -filter_complex "[0:v]setpts=PTS/1.25,fps=30[v];[0:a]atempo=1.25[a]" -map "[v]" -map "[a]" -c:v libx264 -crf 17 -pix_fmt yuv420p -c:a aac -b:a 256k fast.mp4
```

Speech stays natural up to about 1.25. Above 2, chain `atempo=2,atempo=1.5`.

## Loudness

`recut --render` and film projects set it themselves. For any other file, measure, then apply the numbers it prints:

```
ffmpeg -i in.mp4 -af loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json -f null -
ffmpeg -i in.mp4 -af "loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=-23.1:measured_TP=-5.2:measured_LRA=6.4:measured_thresh=-33.5:offset=0.2:linear=true,aresample=48000" -c:v copy -c:a aac -b:a 256k loud.mp4
```

One pass alone pumps: it changes the level as it goes. Even in two passes the filter falls back to that when the peaks
leave no room, that is when `measured_TP + (-14 - measured_I)` is above -1.5. Then use
`volume=8.9dB,alimiter=limit=0.84:level=0:latency=1` with the difference as the volume.

## Graphics over footage

Render the graphics without a background (`studio render titles --alpha`), then lay them over:

```
ffmpeg -i footage.mp4 -i titles.mov -filter_complex "[0:v][1:v]overlay=eof_action=pass:format=auto,format=yuv420p[v]" -map "[v]" -map "0:a?" -c:v libx264 -crf 17 -c:a copy out.mp4
```

Or draw on the footage inside a film, where graphics can react to it: `studio frames clip.mp4 my-film --from 3 --to 8`
turns it into pictures for `film.sequence` and puts its sound in `audio/sfx/`.

## Notes

- Delivery settings: `-c:v libx264 -crf 17 -preset medium -pix_fmt yuv420p -movflags +faststart -c:a aac -b:a 256k -ar
  48000`. Without `yuv420p` many phones show black.
- Windows: forward slashes in filter arguments; a drive colon inside a filter is written `C\:/...`. A filtergraph too
  long for the command line goes into a file: `-/filter_complex graph.txt`.
- Never write over the source. New name, new version.
