# Direction: what to make, and why

Read before making anything original, and when somebody says it looks generic, flat or "AI-made". Skip it for a plain trim
or subtitles. The other references say how; a clean video with the obvious idea loses to a rougher one with a real one.

## 1. The idea (creative director)

1. **Brief, one page.** Who watches, the one thing they should feel or do, the message in one sentence, what must be in
   it, platform and length, tone in three words, what to avoid.
2. **Inventory.** 8 to 12 things that belong to this subject and no other: what its name means, where it is made, its
   materials, numbers, rituals, sounds, printed things. The idea comes from this list, not from the category ("tech =
   blue glow").
3. **Three concepts**, each as one line, how it opens, how it ends. Push past the first: exaggerate a true property,
   remove what everybody expects, move it to another world, take a phrase literally, join two unrelated things from the
   list. Recommend one and say why; the user chooses when it is their brand.
4. **Test.** Could a competitor run the same film? Can somebody retell it in one sentence?

## 2. The look (art director)

Write it down before building, and keep every shot to it:

- **Colour:** one main, one accent, one or two neutrals, as hex codes, taken from the subject itself. Say what the accent
  is for, and use it for nothing else.
- **Type:** one display face, at most one more. For Thai a family with real Thai design (Prompt, Kanit, IBM Plex Sans
  Thai, Noto Sans Thai, Sarabun). Large type is a picture.
- **Composition:** where the eye goes, how much stays empty, one signature move that returns.
- **Pictures:** what exists already. Plan around that.
- **Motion:** calm (slow ease in and out, long holds), energetic (fast entries, short holds), playful (springs that
  overshoot). One of them.
- **Not:** purple gradients, glowing particles without a reason, everything centred, icons in rounded squares, invented
  numbers, five fonts, everything moving at once.

Show one to three finished stills before animating a whole piece: the cheapest moment to change direction.

## 3. The telling (film director)

**Ad or launch, 15 to 60 s:** hook (0 to 2 s) > tension or curiosity > reveal > one to three proofs > what to do now > logo
held at least 1.5 s. **Explainer:** promise > context > three to five steps, one idea each > recap.

**The hook** opens on movement and on a line that raises a question, never on a logo or "today we will talk about". Offer
the user a few.

| Kind | Hook |
|---|---|
| Mystery | the thing that does not fit, then the twist |
| History | what everybody knows, then what is true |
| Explainer | the wrong belief most people hold, or the result first |
| Product | the problem in one picture, or the product doing the impossible |
| Tutorial | the finished thing in the first second |

**A narrated story, 45 to 70 s:**

- Write the last line first. It answers the hook, and the film walks towards it.
- The hook states something absurd as a plain fact, in 10 to 16 words. Within three seconds somebody or something is
  doing something.
- Every part ends on the question the next part answers. If two parts can change places, there is no story yet.
- Order that works: the absurd fact, the place, three or four beats that grow, the moment it snaps, one comparison from
  daily life, what came of it, a last twist that returns to the opening picture, changed.
- Numbers become something felt: not "4,000 tonnes" but "as heavy as ten jumbo jets".
- Then cut a third of the words. Facts have a source, kept in `sources.md`; what is only believed is told as belief.

**Shot list**, one row a shot, before building:

| # | Seconds | Words | Size | Camera | What happens, on which word | Light | Text | Sound | Why for this line |
|---|---|---|---|---|---|---|---|---|---|

- Every sentence changes something on screen. A new shot about every two seconds in a short film; 2 to 4 s in a calm one.
- Change the size between neighbours: wide (where), medium (who), close (feeling), insert (proof).
- Push in: this matters. Pull out: the whole picture. Track: follow. Still: confidence. In motion graphics the camera is
  a move of the whole stage, and means the same.
- Keep the direction of movement within a sequence; turn it around on purpose, for a turn in the story.
- Hold a shot until it is read, then leave. Strongest picture first. Silence, or a face, for a second after a punchline.

Over 15 s, make a storyboard, one still a shot, and check that it reads without sound.

## 4. Review

Look at the render (`studio stills --every 1`, `--around` every cut) and judge:

- **Idea:** retellable in a sentence? Belongs to this subject?
- **First two seconds:** would you stop scrolling?
- **Clear:** one thing to look at at a time, held long enough, readable at phone size (`stills --phone`).
- **Craft:** one palette, one type, one way of moving; no flash, no cut letters, no dead frames.
- **Physical sense:** shadows, lamps, feet, hands and faces behave (`parallax-2.5d.md`). Viewers report the rest as bugs.
- **End:** pays off the hook, holds.

Have somebody look who did not build it: a fresh agent with the frames and the brief, asked for its three worst problems.
Fix them in this order: wrong, unreadable, badly timed, unpolished. Three rounds at most. Say what nobody could judge,
such as how it sounds.

The user sees a preview only after you have looked at it yourself.

## 5. Budget and series

- Before the first render agree on the look, the sound (recordings, made, bought) and the money (what is paid, how many
  takes).
- For a series keep the decisions in the project, as a skill or an `AGENTS.md`: style and a reference frame, voice and
  its settings, sound levels, rules for hooks and delivery, one finished episode as a model. Every correction becomes a
  rule with its reason, so that the next episode costs less.
