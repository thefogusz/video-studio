# Thai: words, voice, type

Thai has no spaces between words, stacks marks above and below its letters, and most tools were not made for it. The
studio handles it when the film says `"lang": "th"` and `studio setup --thai` has been run (370 MB: the speech model
OpenThai2.1 ASR Edge and the word list of PyThaiNLP, both on this computer).

## Writing the lines

- Write as the narrator would say it, and let a Thai reader check it. Sentences that were thought in English and
  translated are the commonest complaint. Particles (นะ, เลย, แหละ) belong in speech, not in a title.
- A space is a breath, and a caption may break there. No space inside a phrase: `เงาหมุนกลับด้าน`, not
  `เงา หมุน กลับ ด้าน`.
- What is read differently from how it is written gets both, shown | spoken:

| In the script | The voice, the aligner |
|---|---|
| `2014`, `3.5`, `50%` | read as Thai number words by themselves: สองพันสิบสี่ |
| `[[2014\|สองศูนย์หนึ่งสี่]]`, `[[1112\|หนึ่งหนึ่งหนึ่งสอง]]` | digits one by one, telephone numbers |
| `AI`, `BTS` | capitals up to five letters are spelled: เอไอ |
| `[[Steam\|สตีม]]`, `[[GameSlash\|เกมสแลช]]` | a foreign name: without its reading its time is a guess |
| `ช้า ๆ` | ๆ repeats the word |
| `[[พ.ศ.\|พอสอ]]` | abbreviations |

- Names and new words are not in the dictionary: put them in `"words": ["โบลิเวีย", "เกมสแลช"]`, or a caption or a line of
  text on the page may break inside them.
- A caption never breaks inside a word or between a number and its unit, and avoids ending on ที่ ของ และ ว่า. For a break
  of your own write `|`.

## Voice

- Speed: 230 to 300 syllables a minute with synthetic voices, slower for a calm story. Count syllables, not characters.
- The stand-in is Pattara, the voice that comes with Windows. It is for timing, not for publishing (`voiceover.md`).
- `studio align` compares the recording with the script. With Pattara a match of 60 to 90 % is normal; a person reading
  clearly gets more. Look at a line under 50 %.

## Transcripts

The recogniser writes Thai without spaces or punctuation, numbers as words, foreign names as they sound, and now and then a
similar word (เหงา for เงา). `studio transcribe` cuts the result into words with times. Read every line before it is on
screen; `--words "GameSlash,สตีม"` keeps names whole.

## Type

- A family with Thai of its own. Without one the browser borrows letters from another font, and weight and height no
  longer match. From Google Fonts: Prompt, Kanit, Mitr (round, loud), IBM Plex Sans Thai, Noto Sans Thai, Anuphan
  (calm), Sarabun, Noto Sans Thai Looped (looped letters: long text, older readers), Chonburi, Pattaya (titles).
  `studio font "Prompt:wght@500;800" my-film` brings both scripts.
- `line-height` 1.45 or more. Marks reach far above and below the letters: a mask with `overflow: hidden` needs
  `padding: .25em 0`, or it cuts them off.
- No `letter-spacing`, no capitals, no italics that the family does not have. Emphasis comes from size, weight and
  colour.
- Animate words, never single characters: a mark without its consonant floats alone. `splitWords(el)` cuts by dictionary.
  Text that a script puts on the page later goes through `keepWords(el)`.
- Thai looks smaller than Latin at the same size: about 10 % more.
- A line holds 14 to 20 characters at caption size on a tall frame. Break by sense: `text-wrap: balance` evens the
  lines, `<wbr>` offers a place.

## Check

`studio stills my-film --phone`: every mark whole (น้ำ, ที่, ปั๊ม, กตัญญู show it best), no box in place of a letter, no line that
begins with ๆ. `studio timeline my-film --captions` lists every caption as it will break.

## Licences

OpenThai2.1 ASR Edge: OpenThai Community License 1.1, free for commercial use up to a yearly revenue of 10 million US
dollars. It is downloaded from its makers by `setup`, not part of this repository. PyThaiNLP: Apache-2.0, its word list CC0.
Fonts from Google Fonts: Open Font License, allowed in video.
