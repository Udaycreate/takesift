# Multi-source fictional demonstration

This folder contains an original fictional educational script (*"How Solar Microgrids Work"*) with three timed caption files so anyone can test TakeSift v0.3.0 without supplying personal recordings.

## What it demonstrates

- **Identical timestamps across different recordings**: `studio-main.srt` and `studio-pickup.srt` both have an exact match at `00:00:00,000 --> 00:00:03,600` for section 1.
- **Repeated exact readings (ties)**: Section 1 and section 6 require human judgment to pick the preferred performance.
- **Wrong numbers**: Section 2 (`12` vs `20` households) and section 4 (`30` vs `13` milliseconds).
- **Missing negation**: Section 3 drops `"don't"`.
- **Repeated phrase / false start**: Section 2 repeats `"one shared battery"`.
- **Filler words**: Section 4 includes `"Um,"` and `"uh,"`.
- **Sentence split across captions**: Section 6 spans two adjacent cues in `studio-main.srt`.

## Generate optional synthetic video files

You need FFmpeg installed locally:

```sh
node tools/generate-demo-media.js
```

This creates three small color/tone test MP4 files in `examples/multi-source/media/` (ignored by git) matching the exact durations and basenames of the caption files. You can then attach them in TakeSift to test local preview, sequential rough-cut playback, and FFmpeg rendering.
