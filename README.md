# TakeSift

**Multi-recording video editing assistant** — turn repeated takes across multiple recordings into a reviewed rough cut, synchronized subtitles, and an FFmpeg render command, completely offline in your browser.

**[Download TakeSift.html](https://github.com/Udaycreate/takesift/releases/latest/download/TakeSift.html)** · [Try in your browser](https://udaycreate.github.io/takesift/#takesift) · [Source bundle](dist/TakeSift.html) · [Multi-source demo](examples/multi-source/) · [Companion: CueFold](https://github.com/Udaycreate/cuefold)

Open the downloaded `TakeSift.html` file in any modern browser and click **Multi-source demo**. No account, installation, server, or paid API required. Your recordings and transcripts never leave your device.

![TakeSift v0.3.0 three-panel multi-recording review interface with word-level diff, warnings, and rough-cut timeline](preview.png)

## What's new in v0.3.0

- **Multiple recordings & transcript pairing** — import multiple video/audio files and SRT/WebVTT transcripts with automatic filename-stem pairing, manual caption swapping, renaming, enable/disable toggles, duration display, and independent per-source playback.
- **Cross-recording candidate matching** — treats identical timestamps from different recordings as separate candidates (`sourceId_startMs_endMs`) while preventing accidental overlapping selections within the same recording.
- **Detailed word-level diff & honest evidence** — Levenshtein alignment highlights missing, extra, and changed words inline, alongside digit/spelled-number checks, English + Hindi/Hinglish negation checks, filler word detection, repeated-phrase/false-start flags, and split-cue matching.
- **Three-panel studio workspace + rough-cut timeline** — script sections (left), preview/diff/boundary trimming/editorial notes (center), alternative takes across all sources (right), and a proportional color-coded timeline with sequential multi-source rough-cut playback (bottom).
- **Session v2 save & restore (plus v1 upgrade)** — saves script, transcripts, source metadata, selected ranges, custom In/Out trims, editorial notes, and review flags without embedding recordings or private file paths. Legacy v0.2.0 session files open and upgrade seamlessly.
- **Multi-source exports & CueFold compatibility** — exports versioned cut list v2 JSON, CueFold-native `cuefold/1` JSON (safe for identical source timestamps across recordings), synchronized spoken-text SRT, FFconcat, a multi-source FFmpeg `filter_complex` command, and experimental FCPXML 1.9 for DaVinci Resolve / Final Cut Pro.

## Quick start

1. **Try without files:** click **Multi-source demo** (3 fictional recordings, 6 sections) or **Classic demo** (v0.2.0 library announcement).
2. **Add your own sources:** expand **01 / SOURCES**, paste your script (one section per line), then add multiple recordings and corresponding UTF-8 SRT or WebVTT transcripts. Matching filenames (`camA.mp4` + `camA.srt`) pair automatically.
3. **Find takes:** click **Find takes across sources →**.
4. **Review & refine:** navigate sections (`J`/`K` or arrows), inspect word diffs and warnings, preview takes (`Space`), select takes (`C`), adjust In/Out boundaries, and add editorial notes.
5. **Save & continue later:** use **Save session** to download `takesift-session.json` before closing or refreshing. Reconnect recordings after reopening to resume playback.
6. **Export your rough cut:** once every section has a selection, use the export bar at the bottom.

## Exports

| Format | Status | Notes |
| --- | --- | --- |
| **Cut list v2 (`.json`)** | Verified | `takesift/cut-list` v2 preserving `sourceId`, `fileName`, `start`, `end`, `timelineStart`, `timelineEnd`, `score`, `flags`, trims, and notes. Contains no local filesystem paths. |
| **CueFold (`.json`)** | Verified against CueFold `cuefold.js` | Native `cuefold/1` JSON with timeline-relative integer milliseconds. Works safely even when clips share identical timestamps across different recordings. |
| **Subtitles (`.srt`)** | Verified | Assembled rough-cut SRT using the selected **spoken text** at timeline positions. |
| **FFmpeg script (`.txt`)** | Verified with FFmpeg 9.1 | Exact `filter_complex` command (`trim`/`atrim`/`concat`) handling multiple sources, mixed frame rates, and mixed resolutions. |
| **FFmpeg (`.ffconcat`)** | Verified format | `ffconcat version 1.0` list for recordings sharing compatible codecs and parameters. |
| **FCPXML 1.9 (`.fcpxml`)** | **Experimental** | Spec-aligned XML with rational frame durations and review markers. Native DaVinci Resolve import has not yet been tested in-app — test on a duplicate project and relink media by filename. |

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `J` / `↓` | Next script section |
| `K` / `↑` | Previous script section |
| `]` / `[` | Next / previous candidate take |
| `Space` | Play / pause active take |
| `C` | Choose / clear active take |
| `P` | Play assembled rough cut across sources |
| `?` | Toggle shortcuts dialog |

## Optional local synthetic demo media

The built-in demo works immediately with text only. If you have FFmpeg installed and want to test real video playback, rough-cut switching, and FFmpeg rendering locally:

```sh
node tools/generate-demo-media.js
```

This creates three small test MP4 files in `examples/multi-source/media/` (gitignored) matching `studio-main.srt`, `studio-pickup.srt`, and `desk-voiceover.srt`.

## Honest boundaries & limitations

- **Text similarity ≠ vocal delivery.** A 100% `Exact transcript match` means the caption tokens match the script tokens in order. It cannot tell a rehearsal from a final performance, detect emotion or pacing, or catch transcription errors. Always listen before publishing.
- **Heuristic warnings.** Digit checks, conservative spelled-number checks, English + common Hindi/Hinglish negation checks, filler word detection, and repeated-phrase detection help surface review items, but are not infallible semantic checkers.
- **Existing captions required.** TakeSift v0.3.0 performs no built-in transcription. See [docs/OPTIONAL_TRANSCRIPTION.md](docs/OPTIONAL_TRANSCRIPTION.md) for the planned optional local companion (`faster-whisper` / `whisper.cpp`).
- **Browser codec support.** Local preview uses your browser's native `<video>` decoder (H.264/AAC MP4, WebM, and WAV work broadly; some camera formats may need transcoding).
- **Scale limits.** Up to 150 script sections, 40 sources, 3,000 cues per source, and 100 words per line or candidate window.
- **No automatic cloud/local storage.** Always save your session JSON before refreshing or closing the tab.

## Develop & test

Requires **Node.js 22+**. Zero npm dependencies.

```sh
node --test
node build.js
```

Optional headless Chromium offline smoke test (requires Chrome, Edge, or `CHROME_BIN`):

```sh
node tools/browser-smoke.cjs
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for engine design details and [CONTRIBUTING.md](CONTRIBUTING.md) to contribute.

## Acknowledgments & license

MIT licensed — see [LICENSE](LICENSE).

Developed by Uday Pratap Singh with AI-assisted engineering (earlier versions assisted by OpenAI Codex; v0.3.0 assisted by Google Antigravity / Gemini). No third-party runtime libraries are bundled in `dist/TakeSift.html`.
