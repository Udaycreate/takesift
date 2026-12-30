# Changelog

All notable changes to TakeSift are documented here.

## [0.4.0] — 2026-12-30

### Added
- Optional local transcription companion CLI (`tools/transcribe_local.py`) powered by `faster-whisper` (MIT), generating UTF-8 SRT and/or WebVTT sidecars with exact recording basenames for automatic pairing in TakeSift. Supports files/globs/directories, `-r`/`--recursive`, `--model`, `--device auto|cpu|cuda`, `--compute-type`, `--language`, `--initial-prompt`, `--no-vad-filter`, `--beam-size`, `--format srt|vtt|both`, `--out`, `--keep-structure`, `--overwrite`, `--local-files-only`, `--dry-run`, and `--json`, with stem collision protection, overwrite guards, and WebVTT `-->` arrow escaping.
- Isolated `optional/requirements.txt` pinning `faster-whisper>=1.1.0,<2.0.0` and `av>=11,<17` (avoiding a real `metadata_errors` incompatibility between `faster-whisper 1.2.1` and PyAV `19.1.0`), keeping the core browser app 100% zero-dependency.
- Stdlib-only unit test suite (`optional/test_transcribe_local.py`, 4 tests) wired into GitHub Actions CI (`python3 -m unittest discover -s optional -p "test_*.py" -v`).

### Changed
- Updated `docs/OPTIONAL_TRANSCRIPTION.md`, `README.md`, `docs/ARCHITECTURE.md`, and `instant-demo/` metadata to document the implemented companion and **TakeSift v0.4.0 × CueFold v0.3.1**.

### Verified & limitations
- End-to-end verified locally on CPU using `faster-whisper==1.2.1` + `av==16.1.0` (`--model tiny --device cpu --local-files-only`) on a synthetic English TTS clip; generated SRT and WebVTT parsed cleanly in TakeSift `engine.js` with `score: 1` and zero flags.
- CUDA/GPU inference, Hindi/Hinglish transcription quality, larger Whisper models, and `whisper.cpp` were not live-tested in this pass.

## [0.3.2] — 2026-12-28

### Added
- Optional transient **Media folder** input beside the **FCPXML (.fcpxml)** button in the export bar (`#export-media-dir`). When filled, exported FCPXML 1.9 `<media-rep kind="original-media">` URIs point directly at that local folder for zero-prompt auto-import in DaVinci Resolve; when blank (default), URIs stay basename-only for privacy. The folder path is never written into session files or cut lists.

### Changed
- Included the **FCPXML 1.9 `<media-rep kind="original-media">`** fix (verified live in DaVinci Resolve 21.2.0.6, free, Windows, 30 fps) in the standalone `dist/TakeSift.html` release build and removed the stale `· exp.` label from the FCPXML export button (nested `<marker>` caveat remains documented — use CueFold EDL for timeline markers).
- Synced `instant-demo/` to **TakeSift v0.3.2 × CueFold v0.3.1** (including the inline SVG favicon and CueFold's grapheme-aware QA count fix).

## [0.3.1] — 2026-12-23

### Added
- Fail-closed batch pairing (`planBatchPairing`) for media and caption files across both `fileName` and `captionName`, pausing `duplicate_source_stem`, `duplicate_batch_stem`, and `source_collision` matches in an inline `#relink-queue` resolution panel (plus `#relink-pending-btn` badge in review).
- Explicit relink controls with no pre-selected guess, source display name/ID/filename/duration/cue metadata, `exact filename` vs `stem match` labels, dynamic pruning of already-assigned target sources, `Add as new separate source`, and `Skip` / `Skip all`.
- Duration-mismatch detection (`checkDurationMismatch`, `0.5s` tolerance) during local media probing with `src.url === url` stale-probe protection, `Duration mismatch` pill, and `#player-warning` actions (`Keep file` / `Detach`, restoring prior `fileName` and saved duration).
- `Shared filename` badges and source IDs on source rows and preview placeholders when multiple sources share a normalized filename stem.
- Export filename collision guard (`findExportFilenameCollisions`, `formatExportCollisionMessage`) blocking `FFconcat`, `FFmpeg script`, and `FCPXML` on identical and case-only colliding basenames across distinct selected sources (error code `EXPORT_FILENAME_COLLISION`), plus an inline `#export-collision-warn` banner with `Open sources`.
- 15 new synthetic unit tests (`relink.test.js` + 4 tests in `export.test.js`), bringing total automated tests from 40 to 55.

### Fixed
- Batch `#add-media` relinking after reopening sessions no longer calls `clearReview()` (preserving active rows, selections, trims, notes, and reviewed flags) and now matches against `fileName` as well as `captionName` (fixing v1-upgraded and Classic demo relinking).
- `planMulti()` now prefers current `srcMeta.fileName` over stale `take.fileName`, and `app.js` syncs `src.fileName` into active `rows` when media is replaced or restored after detach so attaching uniquely named files recovers blocked exports immediately.

### Preserved
- All v0.2.0 and v0.3.0 engine APIs, v1/v2 session schemas (no UI-only relink fields persisted and no private local paths saved), CueFold `cuefold/1` export, `Cut list v2` / `SRT` exports (unblocked during filename collisions), repeated same-source picks, unused duplicate sources, built-in Classic and Multi-source demos, strict offline CSP, and zero-dependency `dist/TakeSift.html`.

### Known limitations
- **Equal-duration relinking:** Duration mismatch checks (`0.5s` tolerance) cannot distinguish unrelated recordings that share both identical filename/stem and nearly identical duration without file hashing.
- **Unicode normalization:** Case-only export collision checks use `.toLowerCase()` on sanitized basenames and do not normalize filesystem-specific Unicode forms (e.g., NFC vs NFD).
- **Text-only collision recovery:** Reopened sessions without local media attached must attach a uniquely named file under `01 / SOURCES`, select takes from non-colliding sources, or export `Cut list v2`, `CueFold`, or `SRT`.

## [0.3.0] — 2026-12-23

### Added
- Multi-recording source manager supporting up to 40 recordings and SRT/WebVTT transcripts with automatic filename-stem pairing, manual caption swapping, renaming, enable/disable toggles, metadata duration probing, replacement, detachment, and removal.
- Multi-source candidate ranker (`rankMulti`) keeping identical timestamps from separate recordings distinct via stable `candidateId` (`sourceId_startMs_endMs`) and enforcing overlap prevention only within the same recording.
- Levenshtein word-level alignment (`alignWords`) displaying inline missing, extra, and changed token diffs alongside human-readable explanations.
- Enhanced review heuristics: conservative spelled-number checks, Hindi/Hinglish comparison-only normalization and negation detection, filler word flagging, and repeated-phrase / possible false-start detection.
- Three-panel studio UI (Sections / Preview, Diff & Trim / Alternative Takes) plus a bottom proportional rough-cut timeline with sequential multi-source playback.
- Editable In/Out boundary trimming (with same-source overlap validation), per-section editorial notes, and `Reviewed` flags.
- Keyboard shortcuts (`J`/`K`, `[`/`]`, `Space`, `C`, `P`, `?`) and shortcuts dialog.
- Session format v2 saving multi-source metadata, selections by stable `(sourceId, start, end)`, trims, notes, review flags, and UI state without embedding media or local paths.
- Seamless backward compatibility with v1 session files (`upgradeV1ToV2`).
- Exports: Cut list v2 JSON (`takesift/cut-list`), CueFold-native `cuefold/1` JSON, synchronized rough-cut SRT, multi-source FFconcat, multi-source FFmpeg `filter_complex` command, and experimental FCPXML 1.9 timeline export.
- Built-in 3-recording fictional demo (*How Solar Microgrids Work*) plus preserved Classic v0.2.0 demo, `examples/multi-source/` fixtures, and `tools/generate-demo-media.js`.
- Comprehensive test suites (`multi.test.js`, `export.test.js`) bringing total automated tests from 23 to 40, plus updated Chromium offline smoke test.
- Documentation: `docs/ARCHITECTURE.md`, `docs/OPTIONAL_TRANSCRIPTION.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, and GitHub issue templates.

### Fixed
- Hidden `<video>` element no longer remains visible alongside the empty media placeholder when no recording is attached.
- Hindi/Hinglish negation check now compares normalized tokens so `नहीं` vs `nahi` is not falsely flagged.
- Spelled-number comparison uses distinct numeric sets to avoid false warnings when a repeated phrase duplicates words like `"one"`.

### Preserved
- All v0.2.0 APIs (`parse`, `rank`, `plan`, `concat`, `tokens`, `compare`, `overlaps`, `session`, `restoreSession`) and all 23 original tests remain intact and passing.

## [0.2.0] — Offline Review Sessions

- Added local versioned session save/restore (v1) for partial editing progress.
- Added headless Chromium offline smoke test.

## [0.1.0] — Initial Public Release

- Single-recording offline browser application, SRT/WebVTT import, candidate take matching, digit & English negation flags, JSON cut-list export, FFconcat export, standalone `dist/TakeSift.html`, and unit tests.
