# Optional Local Transcription Companion

TakeSift keeps its browser core zero-dependency and lightweight. Users who already have SRT or WebVTT transcripts do **not** need Python, FFmpeg, or any speech model.

For creators who want to generate timed transcripts locally from raw recordings without paid APIs, TakeSift v0.4.0 ships an optional command-line companion at `tools/transcribe_local.py` powered by [`faster-whisper`](https://github.com/SYSTRAN/faster-whisper) (MIT).

## Install (isolated environment recommended)

The companion uses only Python's standard library for planning, formatting, collision checks, and `--dry-run`. Install `optional/requirements.txt` only when running actual transcription:

```sh
# With uv (recommended)
uv venv .venv --python 3.12
uv pip install --python .venv -r optional/requirements.txt

# Or with standard Python + pip
python3 -m venv .venv
.venv/bin/pip install -r optional/requirements.txt
```

> **PyAV compatibility note:** `faster-whisper 1.2.1` passes `metadata_errors` to `av.open()`, which PyAV `19.x` removed. `optional/requirements.txt` pins `av>=11,<17` (verified locally with `av==16.1.0`).

## Usage

```sh
# Preview input-to-output mapping and resolved device without loading a model
python3 tools/transcribe_local.py recordings/ --recursive --out captions/ --dry-run

# Transcribe all recordings in a folder to UTF-8 SRT (exact basenames for TakeSift pairing)
python3 tools/transcribe_local.py recordings/ --model small --device auto --out captions/

# Export both SRT and WebVTT, preserving subfolders to avoid duplicate basename collisions
python3 tools/transcribe_local.py recordings/ -r --out captions/ --keep-structure --format both

# Force offline execution with an already-cached Hugging Face model or local model directory
python3 tools/transcribe_local.py studio-main.mp4 --model tiny --device cpu --local-files-only --out captions/

# Provide a language code or vocabulary/Hinglish hint and emit structured JSON summary
python3 tools/transcribe_local.py studio-main.mp4 --model small --language hi --initial-prompt "solar microgrid, inverter" --json
```

Key behaviors:
- **Exact basename pairing:** Writes `<stem>.srt` and/or `<stem>.vtt` so TakeSift pairs transcripts automatically when imported alongside recordings.
- **Safe defaults:** Refuses to overwrite existing caption files unless `--overwrite` is passed, and detects basename collisions across folders (suggesting `--keep-structure`).
- **WebVTT safety:** Replaces embedded `-->` arrows inside cue text with `->` so generated WebVTT files stay valid.
- **Device selection:** `--device auto` picks CUDA (`float16`) when available via CTranslate2, otherwise CPU (`int8`). Override with `--device cpu|cuda` and `--compute-type`.
- **VAD filtering:** Silero VAD silence filtering is enabled by default; pass `--no-vad-filter` to disable.
- **No silent network use:** Pass `--local-files-only` to fail closed if the requested model is not already cached locally. Model downloads are always user-initiated and external to TakeSift.

## Open-source engine licenses

| Tool | License | Role |
| --- | --- | --- |
| **faster-whisper** | MIT | Implemented backend (CTranslate2, INT8 CPU / FP16 CUDA) |
| **OpenAI Whisper** | MIT | Alternative upstream model family (not wired into CLI) |
| **whisper.cpp** | MIT | Candidate future native C/C++ backend (not implemented) |
| **FFmpeg / PyAV** | LGPL/GPL (depending on build) | Audio decoding via PyAV; installed externally, never bundled in TakeSift |

*Verify redistribution terms before bundling any binary or model weights.*

## Validation status

- **Unit tested in CI (stdlib-only):** normalization, SRT/WebVTT rendering and arrow escaping, input discovery/deduplication, stem collision and overwrite guards, `--keep-structure`, `--dry-run`, and fake-backend output parsed directly by TakeSift `engine.js`.
- **Live end-to-end verified (CPU):** tested with `faster-whisper==1.2.1` + `av==16.1.0`, model `tiny`, `--device cpu --local-files-only`, on a synthetic English TTS clip (*Solar Microgrids* lines 1–2); generated SRT and WebVTT parsed cleanly in TakeSift `engine.js` with `score: 1` and `0` flags for both lines.
- **Not live-tested in this pass:** NVIDIA CUDA / GPU inference, Hindi/Hinglish model accuracy, larger Whisper models (`small`/`medium`/`large-v3`), and `whisper.cpp`.
