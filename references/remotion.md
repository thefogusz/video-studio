# Remotion: React components as video

Take it when the user lives in React, wants one template with many variants (names, prices, languages) or an editor for
colleagues. For a single film `film.md` is shorter.

**Licence:** free for a person and for companies of up to three people. Larger ones need a paid licence: say so before
building anything for them.

```
npx create-video@latest --yes --blank my-video    without --yes it stops at a question (npx.cmd where PowerShell blocks scripts)
cd my-video
npx remotion add @remotion/google-fonts           the blank project has no fonts
npx remotion studio                               live preview
npx remotion still src/index.ts Main frame45.png --frame=45
npx remotion render src/index.ts Main out/card_v001.mp4 --props=./props/anna.json
```

Tried with 4.0.551. On Windows give props as a file: quotes in a command line get lost. `src/Root.tsx`:

```tsx
import { AbsoluteFill, Composition, interpolate, Sequence, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { loadFont } from "@remotion/google-fonts/Prompt";

const { fontFamily } = loadFont("normal", { weights: ["700"], subsets: ["latin", "thai"] });

const Title: React.FC<{ text: string }> = ({ text }) => {
  const frame = useCurrentFrame(), { fps, durationInFrames: end } = useVideoConfig();
  const enter = spring({ frame, fps, config: { damping: 200 } });
  const leave = interpolate(frame, [end - 12, end], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", background: "#0d0d12" }}>
      <h1 style={{ fontFamily, fontSize: 120, lineHeight: 1.45, color: "white", opacity: leave, transform: `translateY(${(1 - enter) * 120}px)` }}>{text}</h1>
    </AbsoluteFill>
  );
};

const Main: React.FC<{ title: string }> = ({ title }) => <Sequence durationInFrames={90}><Title text={title} /></Sequence>;

export const RemotionRoot: React.FC = () => <Composition id="Main" component={Main} durationInFrames={90} fps={30} width={1080} height={1920} defaultProps={{ title: "สวัสดี" }} />;
```

- Every value comes from `useCurrentFrame()`. No CSS transitions, timers or `Math.random()`: use `random("seed")`.
- `clamp` in every `interpolate`, or values run past their range.
- Inside a `<Sequence>` the frame starts at 0 again, so a component works anywhere.
- `<OffthreadVideo>`, `<Audio>`, `<Img>` wait until their file is there. Plain tags may be photographed empty.
- Many variants: one JSON file each, a loop over `render`, a look at one frame of every result.

## With the studio

- The clock: `studio timeline my-film` writes `build/timeline.json`; import it and multiply seconds by `fps`.
- The sound: `studio mix my-film`, then `<Audio src={staticFile("mix.wav")} />`.
- The end: `studio verify out/card_v001.mp4`. Render with `--color-space=bt709`, or it warns about the colours.
