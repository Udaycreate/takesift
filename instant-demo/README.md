# TakeSift × CueFold Interactive Demo

Static browser demo deployed to GitHub Pages (`#takesift` and `#cuefold`) using **TakeSift v0.3.1** (`engine.js`, `demos.js`) and **CueFold v0.3.0** (`vendor/cuefold.js`).

## What it demonstrates

1. **Multi-source take comparison (`#takesift`):** Fictional *Solar Microgrids* script across 3 recordings (`Studio Main`, `Studio Pickup`, `Desk Voiceover`), including identical timestamps (`0.000–3.600 s`) across separate recordings, number/negation/filler/false-start flags, and `takes-v2.json` download.
2. **CueFold v0.3.0 handoff (`#cuefold`):** Receives live `takesift/cut-list` v2 JSON, toggles between **Spoken subtitles** and **Flags & notes** review markers, supports Insert/Remove retiming and editable **Keep list (LosslessCut CSV)** retiming with dropped/clipped handling, displays live **Subtitle QA** checks, and exports **SRT**, **WebVTT**, and **Resolve marker EDL (beta)**.

## Build & verify locally

```sh
node instant-demo/build.cjs
node instant-demo/browser-qa.cjs
```

All sample transcripts are fictional and run completely offline in the browser. CueFold is MIT licensed (`vendor/LICENSE-CueFold`).
