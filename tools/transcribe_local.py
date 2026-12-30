#!/usr/bin/env python3
"""Optional local transcription companion for TakeSift.

Generates UTF-8 SRT and/or WebVTT transcripts sharing exact basenames with raw
recordings so TakeSift pairs them automatically on import.

Uses Python's standard library for planning, formatting, and safety checks.
Only requires `faster-whisper` (see optional/requirements.txt) when running
actual speech transcription.
"""

from __future__ import annotations

import argparse
import glob
import json
from pathlib import Path
import sys
from typing import Any, Callable, Iterable, Sequence

VERSION = "0.4.0"
MEDIA_EXTENSIONS = frozenset(
    {
        ".mp4",
        ".mkv",
        ".mov",
        ".m4v",
        ".webm",
        ".avi",
        ".wav",
        ".mp3",
        ".m4a",
        ".flac",
        ".aac",
        ".ogg",
        ".opus",
    }
)


def _format_clock(ms: int, sep: str) -> str:
    total_s, rem_ms = divmod(max(0, ms), 1000)
    hours, rem_s = divmod(total_s, 3600)
    minutes, seconds = divmod(rem_s, 60)
    return f"{hours:02d}:{minutes:02d}:{seconds:02d}{sep}{rem_ms:03d}"


def normalize_segments(raw_segments: Iterable[Any]) -> list[dict[str, Any]]:
    """Convert engine segment objects/dicts to sanitized millisecond cues."""
    cues: list[dict[str, Any]] = []
    for seg in raw_segments:
        if isinstance(seg, dict):
            start = float(seg["start"])
            end = float(seg["end"])
            text = str(seg["text"])
        else:
            start = float(seg.start)
            end = float(seg.end)
            text = str(seg.text)
        clean = " ".join(text.replace("\r", "\n").split())
        if not clean:
            continue
        start_ms = max(0, round(start * 1000))
        end_ms = max(start_ms + 1, round(end * 1000))
        cues.append({"start_ms": start_ms, "end_ms": end_ms, "text": clean})
    return cues


def render_srt(cues: Sequence[dict[str, Any]]) -> str:
    """Render millisecond cues as UTF-8 SubRip (SRT)."""
    blocks = []
    for idx, cue in enumerate(cues, start=1):
        blocks.append(
            f"{idx}\r\n"
            f"{_format_clock(cue['start_ms'], ',')} --> {_format_clock(cue['end_ms'], ',')}\r\n"
            f"{cue['text']}\r\n"
        )
    return "\r\n".join(blocks)


def render_vtt(cues: Sequence[dict[str, Any]]) -> str:
    """Render millisecond cues as UTF-8 WebVTT, escaping embedded arrow tokens."""
    if not cues:
        return "WEBVTT\n"
    blocks = ["WEBVTT"]
    for idx, cue in enumerate(cues, start=1):
        safe_text = cue["text"].replace("-->", "->")
        blocks.append(
            f"{idx}\n"
            f"{_format_clock(cue['start_ms'], '.')} --> {_format_clock(cue['end_ms'], '.')}\n"
            f"{safe_text}"
        )
    return "\n\n".join(blocks) + "\n"


def discover_inputs(
    raw_paths: Sequence[str | Path],
    *,
    recursive: bool = False,
    extensions: frozenset[str] = MEDIA_EXTENSIONS,
) -> tuple[list[Path], Path | None]:
    """Expand files, globs, and directories into a deduplicated sorted list.

    Returns ``(files, common_dir)`` where ``common_dir`` is used when
    ``--keep-structure`` preserves relative subdirectories under ``--out``.
    """
    if not raw_paths:
        raise ValueError("Provide at least one recording file, glob, or directory.")

    expanded: list[Path] = []
    dir_roots: list[Path] = []

    for raw in raw_paths:
        text = str(raw)
        if glob.has_magic(text):
            matches = sorted(Path(p) for p in glob.glob(text, recursive=recursive))
            if not matches:
                raise FileNotFoundError(f"Pattern matched no files: {text}")
            for match in matches:
                if match.is_file():
                    expanded.append(match)
                elif match.is_dir():
                    dir_roots.append(match.resolve())
                    expanded.extend(_scan_dir(match, recursive=recursive, extensions=extensions))
            continue

        target = Path(text)
        if not target.exists():
            raise FileNotFoundError(f"Input path not found: {target}")
        if target.is_file():
            expanded.append(target)
        elif target.is_dir():
            dir_roots.append(target.resolve())
            expanded.extend(_scan_dir(target, recursive=recursive, extensions=extensions))
        else:
            raise ValueError(f"Unsupported path type: {target}")

    deduped: list[Path] = []
    seen: set[str] = set()
    for p in expanded:
        key = str(p.resolve())
        if key not in seen:
            seen.add(key)
            deduped.append(p)

    if not deduped:
        raise ValueError("No matching audio/video files found.")

    common_dir: Path | None = None
    if len(dir_roots) == 1 and all(_is_within(p.resolve(), dir_roots[0]) for p in deduped):
        common_dir = dir_roots[0]
    elif len(deduped) > 1:
        try:
            common_dir = Path(*Path(deduped[0].resolve()).parts[:0])
            import os
            common_dir = Path(os.path.commonpath([str(p.resolve().parent) for p in deduped]))
        except ValueError:
            common_dir = None
    elif len(deduped) == 1:
        common_dir = deduped[0].resolve().parent

    return deduped, common_dir


def _is_within(path: Path, parent: Path) -> bool:
    try:
        path.relative_to(parent)
        return True
    except ValueError:
        return False


def _scan_dir(directory: Path, *, recursive: bool, extensions: frozenset[str]) -> list[Path]:
    iterator = directory.rglob("*") if recursive else directory.iterdir()
    return sorted(
        (p for p in iterator if p.is_file() and p.suffix.lower() in extensions),
        key=lambda p: p.as_posix().lower(),
    )


def plan_outputs(
    inputs: Sequence[Path],
    *,
    out_dir: str | Path | None = None,
    fmt: str = "srt",
    keep_structure: bool = False,
    common_dir: Path | None = None,
    overwrite: bool = False,
) -> list[dict[str, Any]]:
    """Build and collision-check output caption paths before loading any model."""
    if fmt not in {"srt", "vtt", "both"}:
        raise ValueError(f"Unsupported output format: {fmt}")

    exts = [".srt", ".vtt"] if fmt == "both" else [f".{fmt}"]
    out_root = Path(out_dir) if out_dir is not None else None
    plan: list[dict[str, Any]] = []
    seen_targets: dict[str, Path] = {}

    for src in inputs:
        if out_root is None:
            dest_dir = src.parent
        elif keep_structure and common_dir is not None:
            try:
                rel_parent = src.resolve().parent.relative_to(common_dir.resolve())
            except ValueError:
                rel_parent = Path()
            dest_dir = out_root / rel_parent
        else:
            dest_dir = out_root

        outputs: dict[str, Path] = {}
        for ext in exts:
            target = dest_dir / f"{src.stem}{ext}"
            norm_key = str(target.resolve(strict=False)).lower()
            if norm_key in seen_targets:
                other = seen_targets[norm_key]
                raise ValueError(
                    f"Output filename collision: '{src}' and '{other}' would both write '{target}'. "
                    "Pass --keep-structure or rename recordings with unique basenames."
                )
            if target.exists() and not overwrite:
                raise FileExistsError(
                    f"Refusing to overwrite existing file: '{target}'. Pass --overwrite to replace it."
                )
            seen_targets[norm_key] = src
            outputs[ext.lstrip(".")] = target

        plan.append({"source": src, "outputs": outputs})
    return plan


def resolve_device_and_compute(device: str, compute_type: str | None) -> tuple[str, str]:
    """Resolve auto device selection without crashing when CUDA is unavailable."""
    if device not in {"auto", "cpu", "cuda"}:
        raise ValueError(f"Unsupported device: {device}")

    resolved_device = device
    if device == "auto":
        cuda_count = 0
        try:
            import ctranslate2  # type: ignore[import-not-found]
            cuda_count = int(ctranslate2.get_cuda_device_count())
        except Exception:
            cuda_count = 0
        resolved_device = "cuda" if cuda_count > 0 else "cpu"

    if compute_type:
        resolved_compute = compute_type
    else:
        resolved_compute = "float16" if resolved_device == "cuda" else "int8"

    return resolved_device, resolved_compute


def _load_faster_whisper_model(
    model_name: str,
    device: str,
    compute_type: str,
    local_files_only: bool,
) -> Any:
    try:
        from faster_whisper import WhisperModel  # type: ignore[import-not-found]
    except ImportError as exc:
        raise RuntimeError(
            "faster-whisper is not installed. Install optional dependencies with:\n"
            "  pip install -r optional/requirements.txt\n"
            "TakeSift's browser app does not need this if you already have SRT or WebVTT files."
        ) from exc

    return WhisperModel(
        model_name,
        device=device,
        compute_type=compute_type,
        local_files_only=local_files_only,
    )


def transcribe_plan(
    plan: Sequence[dict[str, Any]],
    *,
    model_name: str = "small",
    device: str = "auto",
    compute_type: str | None = None,
    language: str | None = None,
    initial_prompt: str | None = None,
    vad_filter: bool = True,
    beam_size: int = 5,
    local_files_only: bool = False,
    model_loader: Callable[[str, str, str, bool], Any] | None = None,
) -> list[dict[str, Any]]:
    """Transcribe every planned recording and write UTF-8 caption sidecars."""
    resolved_device, resolved_compute = resolve_device_and_compute(device, compute_type)
    loader = model_loader or _load_faster_whisper_model
    model = loader(model_name, resolved_device, resolved_compute, local_files_only)

    results: list[dict[str, Any]] = []
    for entry in plan:
        src: Path = entry["source"]
        kwargs: dict[str, Any] = {
            "beam_size": beam_size,
            "vad_filter": vad_filter,
        }
        if language:
            kwargs["language"] = language
        if initial_prompt:
            kwargs["initial_prompt"] = initial_prompt

        segments, info = model.transcribe(str(src), **kwargs)
        cues = normalize_segments(segments)

        written: dict[str, str] = {}
        for fmt_key, dest in entry["outputs"].items():
            dest.parent.mkdir(parents=True, exist_ok=True)
            content = render_srt(cues) if fmt_key == "srt" else render_vtt(cues)
            dest.write_text(content, encoding="utf-8", newline="")
            written[fmt_key] = str(dest)

        results.append(
            {
                "source": str(src),
                "language": getattr(info, "language", language),
                "duration_s": round(float(getattr(info, "duration", 0.0) or 0.0), 3),
                "cue_count": len(cues),
                "device": resolved_device,
                "compute_type": resolved_compute,
                "outputs": written,
            }
        )
    return results


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="transcribe_local.py",
        description=(
            "Optional offline transcription companion for TakeSift using faster-whisper (MIT). "
            "Writes UTF-8 SRT/WebVTT sidecars matching recording basenames for automatic pairing."
        ),
    )
    parser.add_argument(
        "paths",
        nargs="+",
        help="Recording files, glob patterns, or directories to transcribe.",
    )
    parser.add_argument(
        "-r",
        "--recursive",
        action="store_true",
        help="Scan directories recursively.",
    )
    parser.add_argument(
        "--engine",
        choices=["faster-whisper"],
        default="faster-whisper",
        help="Transcription backend (default: faster-whisper).",
    )
    parser.add_argument(
        "--model",
        default="small",
        help="faster-whisper model name (e.g. tiny, base, small, medium, large-v3) or local folder path.",
    )
    parser.add_argument(
        "--device",
        choices=["auto", "cpu", "cuda"],
        default="auto",
        help="Inference device (default: auto).",
    )
    parser.add_argument(
        "--compute-type",
        default=None,
        help="Override CTranslate2 compute type (default: float16 on CUDA, int8 on CPU).",
    )
    parser.add_argument(
        "--language",
        default=None,
        help="Optional ISO language code (e.g. en, hi). Auto-detected when omitted.",
    )
    parser.add_argument(
        "--initial-prompt",
        default=None,
        help="Optional vocabulary or Hinglish style hint passed to Whisper.",
    )
    parser.add_argument(
        "--no-vad-filter",
        action="store_true",
        help="Disable Silero VAD silence filtering.",
    )
    parser.add_argument(
        "--beam-size",
        type=int,
        default=5,
        help="Decoder beam size (default: 5).",
    )
    parser.add_argument(
        "--out",
        default=None,
        help="Output folder for generated captions (defaults to each recording's folder).",
    )
    parser.add_argument(
        "--format",
        choices=["srt", "vtt", "both"],
        default="srt",
        help="Caption format to write (default: srt).",
    )
    parser.add_argument(
        "--keep-structure",
        action="store_true",
        help="Preserve relative subfolders under --out to avoid basename collisions.",
    )
    parser.add_argument(
        "--overwrite",
        action="store_true",
        help="Allow overwriting existing caption files.",
    )
    parser.add_argument(
        "--local-files-only",
        action="store_true",
        help="Refuse network downloads; require a pre-cached local model.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Show planned input-to-output mapping and resolved device without loading a model.",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Print structured JSON summary to stdout.",
    )
    parser.add_argument(
        "--version",
        action="version",
        version=f"TakeSift transcribe_local {VERSION}",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        inputs, common_dir = discover_inputs(args.paths, recursive=args.recursive)
        plan = plan_outputs(
            inputs,
            out_dir=args.out,
            fmt=args.format,
            keep_structure=args.keep_structure,
            common_dir=common_dir,
            overwrite=args.overwrite,
        )
        if args.dry_run:
            resolved_device, resolved_compute = resolve_device_and_compute(args.device, args.compute_type)
            payload = {
                "dry_run": True,
                "engine": args.engine,
                "model": args.model,
                "device": resolved_device,
                "compute_type": resolved_compute,
                "local_files_only": args.local_files_only,
                "items": [
                    {
                        "source": str(entry["source"]),
                        "outputs": {k: str(v) for k, v in entry["outputs"].items()},
                    }
                    for entry in plan
                ],
            }
            if args.json:
                sys.stdout.write(json.dumps(payload, indent=2) + "\n")
            else:
                print(
                    f"Dry run: {len(plan)} file(s) -> engine={args.engine} "
                    f"model={args.model} device={resolved_device} ({resolved_compute})"
                )
                for entry in plan:
                    dests = ", ".join(str(v) for v in entry["outputs"].values())
                    print(f"  {entry['source']} -> {dests}")
            return 0

        results = transcribe_plan(
            plan,
            model_name=args.model,
            device=args.device,
            compute_type=args.compute_type,
            language=args.language,
            initial_prompt=args.initial_prompt,
            vad_filter=not args.no_vad_filter,
            beam_size=args.beam_size,
            local_files_only=args.local_files_only,
        )
        if args.json:
            sys.stdout.write(json.dumps({"items": results}, indent=2) + "\n")
        else:
            for item in results:
                dests = ", ".join(item["outputs"].values())
                print(
                    f"Transcribed {item['source']} "
                    f"({item['cue_count']} cues, lang={item['language']}, {item['duration_s']}s) -> {dests}"
                )
        return 0
    except Exception as exc:
        print(f"transcribe_local: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
