# Changelog

All notable changes to TakeSift are documented here.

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
