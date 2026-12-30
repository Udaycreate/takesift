# TakeSift

**Multi-recording video editing assistant** — turn repeated takes across multiple recordings into a reviewed rough cut, synchronized subtitles, and an FFmpeg render command, completely offline in your browser.

**[Download TakeSift.html](https://github.com/Udaycreate/takesift/releases/latest/download/TakeSift.html)** · [Try in your browser](https://udaycreate.github.io/takesift/#takesift) · [Source bundle](dist/TakeSift.html) · [Multi-source demo](examples/multi-source/) · [Companion: CueFold](https://github.com/Udaycreate/cuefold)

Open the downloaded `TakeSift.html` file in any modern browser and click **Multi-source demo**. No account, installation, server, or paid API required. Your recordings and transcripts never leave your device.

![TakeSift v0.3.1 three-panel multi-recording review interface with word-level diff, warnings, and rough-cut timeline](preview.png)

## What's new in v0.4.0

- **Optional local transcription companion (`tools/transcribe_local.py`)** — generate UTF-8 SRT and/or WebVTT sidecars locally from raw recordings using [`faster-whisper`](https://github.com/SYSTRAN/faster-whisper) (MIT) with exact basename pairing, recursive folder scanning, stem collision & overwrite guards, `--keep-structure`, `--local-files-only`, `--dry-run`, and `--json`. Dependencies live solely in `optional/requirements.txt` (including `av>=11,<17` for PyAV compatibility); the browser app remains 100% zero-dependency. See [docs/OPTIONAL_TRANSCRIPTION.md](docs/OPTIONAL_TRANSCRIPTION.md).
- **Automated Python companion tests in CI** — 4 stdlib-only unit tests (`optional/test_transcribe_local.py`) run alongside the 55 Node.js engine tests.

## What's new in v0.3.2

- **FCPXML 1.9 `<media-rep>` auto-import (Resolve 21.2 verified)** — replaces the deprecated FCPXML 1.8 `<asset src>` attribute so DaVinci Resolve 21.2 links clips automatically with zero relink prompts when given an optional **Media folder** path right in the export bar (never saved in sessions or cut lists; blank stays basename-only).
- **Updated interactive demo** — synced to TakeSift v0.3.2 × CueFold v0.3.1 with inline SVG favicon and grapheme-aware Hindi/Devanagari QA counts.

## What's new in v0.3.1

- **Safe multi-recording batch relinking** — adding recordings or transcripts with identical or colliding filenames/stems (for example two `recording.mp4` sources or `take_1.mp4` vs `take-1.mp4`) pauses in an explicit resolution queue instead of silently pairing the wrong file. Batch media relinking now matches by both `fileName` and `captionName` (including v1-upgraded and Classic sessions) and preserves active review rows, selections, trims, notes, and reviewed flags.
- **Duration-mismatch & shared-filename warnings** — when attaching media to a source with a saved duration, TakeSift flags discrepancies over `0.5s` with `Keep file` / `Detach` (restoring the prior filename and saved duration) and labels duplicate-stem sources with `Shared filename` and source IDs.
- **Export filename collision guard (including case-only)** — `FFmpeg script`, `FFconcat`, and `FCPXML` block export when distinct selected sources share identical or case-only colliding basenames (e.g. `Recording.MP4` vs `recording.mp4`), naming the colliding sources and keeping repeated same-source picks, unused duplicate sources, and safe exports (`Cut list v2`, `CueFold`, `SRT`) working.
- **Seamless recovery** — attaching a uniquely named recording file under **01 / SOURCES** updates the source and active take filenames immediately so blocked path-based exports recover without losing review state.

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
| **FCPXML 1.9 (`.fcpxml`)** | Verified cuts on Resolve 21.2 (free, Win, 30 fps) | Uses FCPXML 1.9 `<media-rep kind="original-media">` child elements (optional `mediaDir` API arg for auto-import; browser default uses basename-only URIs for privacy). All 6 linked V1+A1 cuts imported frame-exact (`00:00:21:21`). Note: nested `<marker>` tags inside `<asset-clip>` did **not** appear in Resolve 21.2's Timeline Markers index — use [CueFold](https://github.com/Udaycreate/cuefold) (`--review-markers --format edl`) for timeline markers. |

### Collision recovery

When distinct selected sources resolve to the same basename (or differ only in letter casing, such as `Recording.MP4` vs `recording.mp4`), TakeSift blocks `FFmpeg script`, `FFconcat`, and `FCPXML` so a render or NLE relink cannot silently substitute the wrong recording. To recover without losing selections, trims, or notes:

1. Open **01 / SOURCES** (or click **Open sources** in the timeline warning banner) and replace/attach a uniquely named recording file for one of the listed sources, **or**
2. Select takes from non-colliding sources, **or**
3. Export **Cut list v2 (`.json`)**, **CueFold (`.json`)**, or **Subtitles (`.srt`)**, which do not rely on local media basenames and remain available during filename collisions.

Compatibility: v0.2.0 (`version: 1`) and v0.3.x (`version: 2`) session files, CueFold `cuefold/1` exports, both built-in demos (Multi-source and Classic), and the zero-dependency offline `dist/TakeSift.html` bundle remain fully compatible.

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
- **Existing captions required in the browser app.** TakeSift's offline browser UI performs no built-in speech-to-text. To generate SRT/WebVTT transcripts locally from raw recordings before importing, use the optional Python companion [`tools/transcribe_local.py`](tools/transcribe_local.py) — see [docs/OPTIONAL_TRANSCRIPTION.md](docs/OPTIONAL_TRANSCRIPTION.md).
- **Equal-duration & hashless relinking.** Relink safety checks filename/stem uniqueness and `<video>` duration drift (`0.5s` tolerance) without file hashing. Two unrelated recordings with both identical filename/stem and nearly identical duration still rely on explicit user selection and preview.
- **Unicode filename normalization.** Case-only export collision checks compare sanitized basenames via `.toLowerCase()` and do not normalize filesystem-specific Unicode forms (e.g., NFC vs NFD on macOS).
- **Text-only collision recovery.** Reopened sessions without attached media have no standalone inline `fileName` editor; recover by attaching a uniquely named file under **01 / SOURCES**, switching to non-colliding takes, or exporting `Cut list v2`, `CueFold`, or `SRT`.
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

Developed by Uday Pratap Singh with AI-assisted engineering (earlier versions assisted by OpenAI Codex; v0.3.0–v0.4.0 assisted by Google Antigravity / Gemini). No third-party runtime libraries are bundled in `dist/TakeSift.html`.
