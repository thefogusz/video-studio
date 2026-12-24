# Handing over to Premiere, Resolve, Final Cut or After Effects

When a person will finish the film, give them parts they can move, not only a finished file.

| They need | Make it with | Gives |
|---|---|---|
| A talking-head cut they can change | `studio recut take.mp4 --xml --edl` | the cut on the original file: `.xml` (Premiere, Resolve, Final Cut Pro 7 format), `.edl` (nearly everything) |
| Graphics over their footage | `studio render my-film --alpha` | ProRes 4444 `.mov` with transparency; a name ending in `.webm` gives VP9 for the web |
| The whole film, sound apart | `studio render my-film` and `build/stems/` | voice, effects, beds and music as single files of full length: lay them all at 0 |
| Every sound on its own | `audio/`, and `build/mix.json` for when each one plays and how loud | |
| Captions | `build/captions.srt`, `.vtt` | import as captions, not as pictures |
| Best picture for grading | `studio render my-film out/film.mov` | ProRes 422 HQ |
| Layers in After Effects | a copy of the page per layer with the rest left out: `studio render my-film/title.html --alpha` | one `.mov` per layer, all of the same length |

Current Final Cut Pro reads FCPXML, not this XML: go through Resolve, or use the `.edl`.

## What keeps it working

- The XML points to the source file by its full path. Moved files are "offline": relink them. Give footage, XML, stems and
  graphics in one folder, and say which file is which.
- One frame rate everywhere. Phone footage with a wandering rate drifts in an editor: `recut` warns about it and names
  the command for a steady copy.
- An EDL has one picture track, 999 cuts at most, and no scale or speed.
- Say what does not travel: crops, punch-ins, captions and transitions are in the rendered file, not in the XML. A
  vertical cut of a wide take: make the take vertical first ("Another shape" in `footage.md`), transcribe and cut that
  file, and hand it over with its XML.

## Check

The only real test is to open it there. Without the program, say that it was not opened, and check what can be checked:
every path in the XML exists, and the parts add up to the length of the cut (`recut` prints it).

If a connector to Premiere or After Effects is there (CatCut, for example), it can place these files itself. It is not needed.
