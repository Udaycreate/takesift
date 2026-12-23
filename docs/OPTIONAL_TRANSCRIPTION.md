# Optional Local Transcription Companion (Design Note)

TakeSift v0.3.0 deliberately keeps its browser core zero-dependency and lightweight. Users who already have SRT or WebVTT transcripts do **not** need Python, FFmpeg, or any speech model.

For creators who want to generate timed transcripts locally from raw recordings without paid APIs, this document outlines the recommended optional companion architecture for a future release (v0.4.0).

## Candidate open-source engines (license summary)

| Tool | License | Strengths | Considerations |
| --- | --- | --- | --- |
| **OpenAI Whisper** | MIT | Reference accuracy, simple CLI, multilingual (incl. Hindi & English) | Slower on CPU than CTranslate2/GGML implementations |
| **faster-whisper** | MIT | 2–4× faster inference via CTranslate2, INT8 CPU & NVIDIA CUDA FP16 support, word-level timestamps | Separate Python package + model download (~75 MB–3 GB depending on model) |
| **whisper.cpp** | MIT | Native C/C++ binary, zero Python runtime, CPU & CUDA/Metal backends, outputs SRT/VTT directly | Platform-specific builds required |
| **FFmpeg** | LGPL/GPL (depending on build) | Audio extraction (`16 kHz mono WAV`), silence checks, rough-cut rendering | Installed externally by the user; never bundled inside TakeSift |

*Note: Verify exact redistribution terms before bundling any binary or model weights. Keep model downloads external and user-initiated.*

## Proposed companion CLI (not yet implemented in v0.3.0)

```sh
# Future optional helper — run locally outside the browser app
python tools/transcribe_local.py recordings/*.mp4 --engine faster-whisper --model small --device auto --out captions/
```

Design goals:
- Output standard UTF-8 `.srt` files sharing exact basenames with each recording so TakeSift pairs them automatically on import.
- Support `--device cpu` (INT8) by default and `--device cuda` when an NVIDIA GPU is detected.
- Never require internet access after the user chooses and caches a local model.
- Keep all optional dependencies in a separate `optional/requirements.txt` so the core repository stays install-free.
