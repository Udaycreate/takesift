# TakeSift v0.4.0 Architecture

TakeSift is intentionally built as a zero-dependency, offline-first browser application with a pure JavaScript engine that runs identically in Node.js (for unit tests and automation) and in the standalone HTML bundle (`dist/TakeSift.html`).

## File layout

```text
engine.js                 Pure core: parsing, matching, alignment, planning, sessions, exports
demos.js                  Built-in fictional demo datasets (multi-source & classic v0.2.0)
app.js                    Browser UI controller, multi-source media manager, playback & shortcuts
index.html                Accessible three-panel studio shell + strict offline CSP
style.css                 Responsive light studio theme with source color coding
build.js                  Inlines CSS + JS into standalone dist/TakeSift.html
dist/TakeSift.html        Zero-dependency single-file offline build
tools/
  browser-smoke.cjs       Headless Chromium offline smoke test & screenshot helper
  generate-demo-media.js  Optional FFmpeg synthetic MP4 generator for local testing
  transcribe_local.py     Optional faster-whisper CLI companion (stdlib planning + formatting)
optional/
  requirements.txt        Isolated optional deps (faster-whisper + PyAV <17)
  test_transcribe_local.py  Stdlib-only unit tests (4 tests)
examples/
  script.txt, takes.srt   Classic v0.2.0 single-recording fixtures
  multi-source/           3-recording fictional demo & expected outputs
*.test.js                 Node built-in test runner suites (55 tests)
```

## Core invariants

1. **Stable source & candidate identity** — Every recording has a sanitized `sourceId`. Every candidate take carries `candidateId = "${sourceId}_${startMs}_${endMs}"`. Identical timestamps from different recordings never collide.
2. **Per-source overlap checking** — `overlaps(a, b)` rejects temporal overlap only when both items belong to the same `sourceId` (or when `sourceId` is absent in legacy v0.2.0 mode).
3. **Integer millisecond timeline math** — `planMulti()` computes `timelineStartMs` / `timelineEndMs` using integer milliseconds to eliminate floating-point drift across concatenated clips and CueFold exports.
4. **Comparison-only normalization** — `HINGLISH_MAP` normalizes Roman/Devanagari tokens strictly during comparison and negation checks. Original script and caption strings are never mutated.
5. **Fail-closed relinking, exports & sessions** — `planBatchPairing()` pauses ambiguous duplicate/colliding filenames and stems for explicit user assignment, `checkDurationMismatch()` catches duration drift during local metadata probing, `findExportFilenameCollisions()` blocks `FFconcat`/`FFmpeg script`/`FCPXML` on identical and case-only colliding basenames across distinct selected sources (leaving `Cut list v2`, `CueFold`, and `SRT` unblocked), and both `restoreSession()` (v1 & v2) and `planMulti()` validate schemas, reject unknown extra fields (preventing accidental private path leaks), enforce bounds against known recording durations, and block incomplete exports.
6. **Strict offline CSP & XSS safety** — `index.html` enforces `default-src 'none'` with only inline styles/scripts and `media-src blob:`. All caption/script content is rendered exclusively via `textContent`.

## Data flow

```mermaid
flowchart LR
  S["Script + Multiple Sources (SRT/VTT)"] --> P["parse() per source"]
  P --> W["buildWindows() + inverted index"]
  W --> R["rankMulti() across sources"]
  R --> C["alignWords() + heuristic flags"]
  C --> U["3-Panel Review + Rough-Cut Timeline"]
  U --> V["sessionV2() / restoreSession()"]
  U --> PL["planMulti() (ms timeline)"]
  PL --> E1["Cut list v2 JSON"]
  PL --> E2["CueFold cuefold/1 JSON"]
  PL --> E3["Rough-cut SRT"]
  PL --> E4["FFmpeg filter_complex / ffconcat"]
  PL --> E5["FCPXML 1.9 (Resolve 21.2 verified cuts)"]
```

## Interoperability with CueFold

CueFold's legacy TakeSift array importer rejects overlapping source timestamp ranges globally. To support multi-recording projects cleanly without breaking existing CueFold versions, TakeSift exports `cuefold/1` JSON (`{ format: "cuefold/1", notes: [{ start, end, text }] }`) with sequential timeline-relative integer milliseconds. This format is verified directly against CueFold's `cuefold.js` parser in `export.test.js`.
