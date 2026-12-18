#!/usr/bin/env python3
"""Compile SpeakFlow V2 everyday English lessons into single-MP3 tracks + cue timelines."""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import edge_tts
from jsonschema import validate

REPO_ROOT = Path(__file__).resolve().parent.parent
CONTENT_DIR = REPO_ROOT / "content" / "v2"
LESSONS_DIR = CONTENT_DIR / "lessons"
SCHEMA_PATH = CONTENT_DIR / "lesson.schema.json"
CACHE_DIR = Path(__file__).resolve().parent / ".cache"

PUBLIC_AUDIO_DIR = REPO_ROOT / "public" / "audio" / "v2"
PUBLIC_DATA_DIR = REPO_ROOT / "public" / "data" / "v2"
PUBLIC_LESSONS_DATA_DIR = PUBLIC_DATA_DIR / "lessons"

STAGE_LABELS = {
    "listen": "1. Escucha natural",
    "meaning": "2. Significado",
    "words": "3. Palabra por palabra",
    "linking": "4. Contracciones y linking",
    "echo": "5. Práctica de eco",
    "replay_review": "6. Repetición final",
}


@dataclass
class SegmentSpec:
    kind: str  # "speech" | "silence"
    stage: str
    turn_index: int | None
    speaker: str | None
    voice: str | None
    rate: str | None
    text: str | None
    en: str | None
    es: str | None
    words: list[str] | None
    linking_chunk: str | None
    linking_spoken: str | None
    linking_explanation: str | None
    phonetic_hint: str | None
    is_pause: bool = False
    silence_ms: int = 0
    cue_label: str = ""
    dynamic_echo_from_prev: bool = False


def compute_echo_pause_ms(phrase_duration_ms: int) -> int:
    """Calculate a comfortable hands-free silence window for repeating a phrase aloud."""
    return max(2500, min(7000, int(phrase_duration_ms * 1.35 + 800)))


def load_schema() -> dict[str, Any]:
    return json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))


def load_lessons(lesson_filter: str | None = None) -> list[dict[str, Any]]:
    schema = load_schema()
    lessons: list[dict[str, Any]] = []
    for path in sorted(LESSONS_DIR.glob("*.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        validate(instance=data, schema=schema)
        if lesson_filter and data["id"] != lesson_filter:
            continue
        lessons.append(data)
    lessons.sort(key=lambda item: item["order"])
    return lessons


def build_lesson_plan(lesson: dict[str, Any]) -> list[SegmentSpec]:
    """Expand a structured lesson JSON into the ordered 6-stage audio segment plan."""
    voices = lesson["voices"]
    coach = voices["coach"]
    dialogue = lesson["dialogue"]
    segs: list[SegmentSpec] = []

    def add_coach(stage: str, text: str, label: str, turn_index: int | None = None) -> None:
        segs.append(
            SegmentSpec(
                kind="speech",
                stage=stage,
                turn_index=turn_index,
                speaker="coach",
                voice=coach,
                rate="+0%",
                text=text,
                en=None,
                es=text,
                words=None,
                linking_chunk=None,
                linking_spoken=None,
                linking_explanation=None,
                phonetic_hint=None,
                cue_label=label,
            )
        )

    def add_silence(
        stage: str,
        ms: int,
        is_pause: bool = False,
        label: str = "",
        turn_index: int | None = None,
        en: str | None = None,
        es: str | None = None,
        phonetic_hint: str | None = None,
        dynamic_echo: bool = False,
    ) -> None:
        segs.append(
            SegmentSpec(
                kind="silence",
                stage=stage,
                turn_index=turn_index,
                speaker=None,
                voice=None,
                rate=None,
                text=None,
                en=en,
                es=es,
                words=None,
                linking_chunk=None,
                linking_spoken=None,
                linking_explanation=None,
                phonetic_hint=phonetic_hint,
                is_pause=is_pause,
                silence_ms=ms,
                cue_label=label,
                dynamic_echo_from_prev=dynamic_echo,
            )
        )

    def add_turn_en(
        stage: str,
        idx: int,
        turn: dict[str, Any],
        rate: str = "+0%",
        text_override: str | None = None,
        label: str = "",
        include_words: bool = False,
    ) -> None:
        segs.append(
            SegmentSpec(
                kind="speech",
                stage=stage,
                turn_index=idx,
                speaker=turn["speaker"],
                voice=voices[turn["speaker"]],
                rate=rate,
                text=text_override or turn["en"],
                en=turn["en"],
                es=turn["es"],
                words=turn["words"] if include_words else None,
                linking_chunk=None,
                linking_spoken=None,
                linking_explanation=None,
                phonetic_hint=turn["phoneticHint"],
                cue_label=label or f"Frase {idx + 1}",
            )
        )

    # --- Stage 1: Full Immersion Listen ---
    add_coach(
        "listen",
        f"Sesión {lesson['order']}: {lesson['titleEs']}. Primero escucha toda la conversación a velocidad normal, sin preocuparte por entender cada palabra.",
        "Introducción",
    )
    add_silence("listen", 500)
    for idx, turn in enumerate(dialogue):
        add_turn_en("listen", idx, turn, rate="+0%", label=f"Conversación · Frase {idx + 1}")
        add_silence("listen", 450)

    # --- Stage 2: Natural Spanish Meaning ---
    add_silence("meaning", 600)
    add_coach(
        "meaning",
        "Etapa dos: significado natural. Escucha cada frase en inglés y cómo la diríamos de forma natural en español.",
        "Significado natural",
    )
    add_silence("meaning", 400)
    for idx, turn in enumerate(dialogue):
        add_turn_en("meaning", idx, turn, rate="-5%", label=f"Inglés · Frase {idx + 1}")
        add_silence("meaning", 300)
        segs.append(
            SegmentSpec(
                kind="speech",
                stage="meaning",
                turn_index=idx,
                speaker="coach",
                voice=coach,
                rate="+0%",
                text=turn["es"],
                en=turn["en"],
                es=turn["es"],
                words=None,
                linking_chunk=None,
                linking_spoken=None,
                linking_explanation=None,
                phonetic_hint=turn["phoneticHint"],
                cue_label=f"Significado · Frase {idx + 1}",
            )
        )
        add_silence("meaning", 500)

    # --- Stage 3: Word-by-Word Separation ---
    add_silence("words", 600)
    add_coach(
        "words",
        "Etapa tres: palabra por palabra. Ahora escucha dónde se separa cada palabra antes de volver a escucharla fluida.",
        "Palabra por palabra",
    )
    add_silence("words", 400)
    for idx, turn in enumerate(dialogue):
        separated = ", ".join(turn["words"])
        add_turn_en(
            "words",
            idx,
            turn,
            rate="-22%",
            text_override=separated,
            label=f"Separado · Frase {idx + 1}",
            include_words=True,
        )
        add_silence("words", 350)
        add_turn_en(
            "words",
            idx,
            turn,
            rate="-6%",
            label=f"Unido · Frase {idx + 1}",
            include_words=True,
        )
        add_silence("words", 500)

    # --- Stage 4: Contractions & Linking Lab ---
    add_silence("linking", 600)
    add_coach(
        "linking",
        "Etapa cuatro: contracciones y linking. Escucha cómo se pegan las palabras al hablar rápido y repite en la pausa.",
        "Contracciones y linking",
    )
    add_silence("linking", 400)
    for idx, turn in enumerate(dialogue):
        for link in turn["linking"]:
            segs.append(
                SegmentSpec(
                    kind="speech",
                    stage="linking",
                    turn_index=idx,
                    speaker="coach",
                    voice=coach,
                    rate="+0%",
                    text=link["explanationEs"],
                    en=link["chunk"],
                    es=turn["es"],
                    words=None,
                    linking_chunk=link["chunk"],
                    linking_spoken=link["spokenForm"],
                    linking_explanation=link["explanationEs"],
                    phonetic_hint=link["spokenForm"],
                    cue_label=f"Linking: {link['chunk']}",
                )
            )
            add_silence("linking", 250)
            segs.append(
                SegmentSpec(
                    kind="speech",
                    stage="linking",
                    turn_index=idx,
                    speaker=turn["speaker"],
                    voice=voices[turn["speaker"]],
                    rate="-22%",
                    text=link["chunk"],
                    en=link["chunk"],
                    es=turn["es"],
                    words=None,
                    linking_chunk=link["chunk"],
                    linking_spoken=link["spokenForm"],
                    linking_explanation=link["explanationEs"],
                    phonetic_hint=link["spokenForm"],
                    cue_label=f"Lento: {link['chunk']}",
                )
            )
            add_silence("linking", 250)
            segs.append(
                SegmentSpec(
                    kind="speech",
                    stage="linking",
                    turn_index=idx,
                    speaker=turn["speaker"],
                    voice=voices[turn["speaker"]],
                    rate="+0%",
                    text=link["chunk"],
                    en=link["chunk"],
                    es=turn["es"],
                    words=None,
                    linking_chunk=link["chunk"],
                    linking_spoken=link["spokenForm"],
                    linking_explanation=link["explanationEs"],
                    phonetic_hint=link["spokenForm"],
                    cue_label=f"Fluido: {link['chunk']}",
                )
            )
            add_silence(
                "linking",
                2000,
                is_pause=True,
                label=f"Repite: {link['chunk']}",
                turn_index=idx,
                en=link["chunk"],
                es=turn["es"],
                phonetic_hint=link["spokenForm"],
            )
            segs.append(
                SegmentSpec(
                    kind="speech",
                    stage="linking",
                    turn_index=idx,
                    speaker=turn["speaker"],
                    voice=voices[turn["speaker"]],
                    rate="+0%",
                    text=link["chunk"],
                    en=link["chunk"],
                    es=turn["es"],
                    words=None,
                    linking_chunk=link["chunk"],
                    linking_spoken=link["spokenForm"],
                    linking_explanation=link["explanationEs"],
                    phonetic_hint=link["spokenForm"],
                    cue_label=f"Confirmación: {link['chunk']}",
                )
            )
            add_silence("linking", 450)

    # --- Stage 5: Phrase-by-Phrase Echo / Shadowing ---
    add_silence("echo", 600)
    add_coach(
        "echo",
        "Etapa cinco: práctica de eco en voz alta. Escucha cada frase completa, repítela durante la pausa imitando el ritmo, y escucha la confirmación.",
        "Práctica de eco",
    )
    add_silence("echo", 450)
    for idx, turn in enumerate(dialogue):
        add_turn_en("echo", idx, turn, rate="+0%", label=f"Escucha · Frase {idx + 1}")
        add_silence(
            "echo",
            3000,
            is_pause=True,
            label=f"Tu turno · Frase {idx + 1}",
            turn_index=idx,
            en=turn["en"],
            es=turn["es"],
            phonetic_hint=turn["phoneticHint"],
            dynamic_echo=True,
        )
        add_turn_en("echo", idx, turn, rate="+0%", label=f"Confirmación · Frase {idx + 1}")
        add_silence("echo", 500)

    # --- Stage 6: Final Full Replay + Recycled Chunks Recall ---
    add_silence("replay_review", 600)
    add_coach(
        "replay_review",
        "Etapa final: vuelve a escuchar toda la conversación a velocidad normal. Nota cuánto más clara suena ahora.",
        "Conversación final",
    )
    add_silence("replay_review", 450)
    for idx, turn in enumerate(dialogue):
        add_turn_en("replay_review", idx, turn, rate="+0%", label=f"Replay · Frase {idx + 1}")
        add_silence("replay_review", 400)

    review_chunks = (lesson.get("recycledChunks") or [])[:3] or lesson["newChunks"][:3]
    if review_chunks:
        add_silence("replay_review", 500)
        add_coach(
            "replay_review",
            "Para cerrar, repaso rápido en voz alta de tres expresiones clave.",
            "Repaso final",
        )
        add_silence("replay_review", 350)
        for chunk in review_chunks:
            segs.append(
                SegmentSpec(
                    kind="speech",
                    stage="replay_review",
                    turn_index=None,
                    speaker="A",
                    voice=voices["A"],
                    rate="+0%",
                    text=chunk,
                    en=chunk,
                    es=None,
                    words=None,
                    linking_chunk=chunk,
                    linking_spoken=None,
                    linking_explanation=None,
                    phonetic_hint=None,
                    cue_label=f"Expresión clave: {chunk}",
                )
            )
            add_silence(
                "replay_review",
                2200,
                is_pause=True,
                label=f"Repite: {chunk}",
                en=chunk,
            )

    add_coach(
        "replay_review",
        "Excelente sesión. Un paso más cerca de hablar con naturalidad. Nos vemos en la siguiente conversación.",
        "Cierre",
    )
    return segs


def probe_duration_ms(audio_path: Path) -> int:
    result = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(audio_path),
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    return max(1, int(round(float(result.stdout.strip()) * 1000)))


def get_silence_clip(duration_ms: int) -> Path:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    # Round to nearest 50ms for cache reuse
    rounded = max(100, int(round(duration_ms / 50) * 50))
    out_path = CACHE_DIR / f"silence_{rounded}ms.mp3"
    if not out_path.exists():
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-v",
                "error",
                "-f",
                "lavfi",
                "-i",
                "anullsrc=r=24000:cl=mono",
                "-t",
                f"{rounded / 1000:.3f}",
                "-c:a",
                "libmp3lame",
                "-b:a",
                "64k",
                str(out_path),
            ],
            check=True,
        )
    return out_path


async def synthesize_speech_clip(
    voice: str, rate: str, text: str, semaphore: asyncio.Semaphore
) -> tuple[Path, int]:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    digest = hashlib.sha256(f"{voice}|{rate}|{text}".encode("utf-8")).hexdigest()[:24]
    mp3_path = CACHE_DIR / f"tts_{digest}.mp3"
    dur_path = CACHE_DIR / f"tts_{digest}.dur"

    if mp3_path.exists() and dur_path.exists():
        return mp3_path, int(dur_path.read_text(encoding="utf-8").strip())

    async with semaphore:
        if mp3_path.exists() and dur_path.exists():
            return mp3_path, int(dur_path.read_text(encoding="utf-8").strip())

        last_err: Exception | None = None
        for attempt in range(4):
            try:
                communicate = edge_tts.Communicate(text=text, voice=voice, rate=rate)
                await communicate.save(str(mp3_path))
                dur_ms = probe_duration_ms(mp3_path)
                dur_path.write_text(str(dur_ms), encoding="utf-8")
                return mp3_path, dur_ms
            except Exception as err:  # noqa: BLE001
                last_err = err
                await asyncio.sleep(1.2 * (attempt + 1))
        raise RuntimeError(f"TTS failed for voice={voice} text={text!r}: {last_err}") from last_err


async def compile_lesson(lesson: dict[str, Any], semaphore: asyncio.Semaphore) -> dict[str, Any]:
    plan = build_lesson_plan(lesson)

    # Synthesize all unique speech segments concurrently
    speech_tasks: dict[int, asyncio.Task[tuple[Path, int]]] = {}
    for i, seg in enumerate(plan):
        if seg.kind == "speech":
            assert seg.voice and seg.rate is not None and seg.text
            speech_tasks[i] = asyncio.create_task(
                synthesize_speech_clip(seg.voice, seg.rate, seg.text, semaphore)
            )

    speech_results: dict[int, tuple[Path, int]] = {}
    for i, task in speech_tasks.items():
        speech_results[i] = await task

    # Resolve clip paths & durations (including dynamic echo pauses)
    resolved_clips: list[tuple[SegmentSpec, Path, int]] = []
    last_speech_dur_ms = 2500
    for i, seg in enumerate(plan):
        if seg.kind == "speech":
            clip_path, dur_ms = speech_results[i]
            last_speech_dur_ms = dur_ms
            resolved_clips.append((seg, clip_path, dur_ms))
        else:
            ms = (
                compute_echo_pause_ms(last_speech_dur_ms)
                if seg.dynamic_echo_from_prev
                else seg.silence_ms
            )
            clip_path = get_silence_clip(ms)
            dur_ms = probe_duration_ms(clip_path)
            resolved_clips.append((seg, clip_path, dur_ms))

    # Stitch with ffmpeg and normalize loudness to -16 LUFS
    PUBLIC_AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    PUBLIC_LESSONS_DATA_DIR.mkdir(parents=True, exist_ok=True)
    out_mp3 = PUBLIC_AUDIO_DIR / f"{lesson['id']}.mp3"

    with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False, encoding="utf-8") as tmp:
        concat_list = Path(tmp.name)
        for _, clip_path, _ in resolved_clips:
            escaped = str(clip_path).replace("'", "'\\''")
            tmp.write(f"file '{escaped}'\n")

    try:
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-v",
                "error",
                "-f",
                "concat",
                "-safe",
                "0",
                "-i",
                str(concat_list),
                "-af",
                "loudnorm=I=-16:TP=-1.5:LRA=11",
                "-ac",
                "1",
                "-ar",
                "24000",
                "-c:a",
                "libmp3lame",
                "-b:a",
                "56k",
                str(out_mp3),
            ],
            check=True,
        )
    finally:
        concat_list.unlink(missing_ok=True)

    actual_total_ms = probe_duration_ms(out_mp3)
    raw_total_ms = sum(dur for _, _, dur in resolved_clips)
    scale = actual_total_ms / raw_total_ms if raw_total_ms > 0 else 1.0

    # Build normalized cue timeline (skip tiny connector silences that aren't echo pauses)
    cues: list[dict[str, Any]] = []
    cursor_ms = 0.0
    for seg, _, dur_ms in resolved_clips:
        start_ms = int(round(cursor_ms * scale))
        cursor_ms += dur_ms
        end_ms = min(actual_total_ms, int(round(cursor_ms * scale)))
        if seg.kind == "silence" and not seg.is_pause:
            continue
        cues.append(
            {
                "id": len(cues),
                "stage": seg.stage,
                "stageLabel": STAGE_LABELS[seg.stage],
                "label": seg.cue_label,
                "startMs": start_ms,
                "endMs": max(start_ms + 1, end_ms),
                "turnIndex": seg.turn_index,
                "speaker": seg.speaker,
                "isPause": seg.is_pause,
                "en": seg.en,
                "es": seg.es,
                "words": seg.words,
                "linking": (
                    {
                        "chunk": seg.linking_chunk,
                        "spokenForm": seg.linking_spoken,
                        "explanationEs": seg.linking_explanation,
                    }
                    if seg.linking_chunk
                    else None
                ),
                "phoneticHint": seg.phonetic_hint,
            }
        )

    timeline_payload = {
        "id": lesson["id"],
        "order": lesson["order"],
        "title": lesson["title"],
        "titleEs": lesson["titleEs"],
        "category": lesson["category"],
        "categoryLabel": lesson["categoryLabel"],
        "summaryEs": lesson["summaryEs"],
        "durationMs": actual_total_ms,
        "audioUrl": f"/audio/v2/{lesson['id']}.mp3",
        "recycledChunks": lesson["recycledChunks"],
        "newChunks": lesson["newChunks"],
        "cues": cues,
    }
    timeline_path = PUBLIC_LESSONS_DATA_DIR / f"{lesson['id']}.timeline.json"
    timeline_path.write_text(
        json.dumps(timeline_payload, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    size_kb = round(out_mp3.stat().st_size / 1024, 1)
    print(
        f"  [OK] {lesson['id']} -> {actual_total_ms / 60000:.1f} min, "
        f"{len(cues)} cues, {size_kb} KB"
    )

    return {
        "id": lesson["id"],
        "order": lesson["order"],
        "title": lesson["title"],
        "titleEs": lesson["titleEs"],
        "category": lesson["category"],
        "categoryLabel": lesson["categoryLabel"],
        "summaryEs": lesson["summaryEs"],
        "durationSec": round(actual_total_ms / 1000),
        "turnCount": len(lesson["dialogue"]),
        "audioUrl": f"/audio/v2/{lesson['id']}.mp3",
        "timelineUrl": f"/data/v2/lessons/{lesson['id']}.timeline.json",
        "recycledChunks": lesson["recycledChunks"],
        "newChunks": lesson["newChunks"],
    }


async def main_async(lesson_filter: str | None) -> None:
    lessons = load_lessons(lesson_filter)
    if not lessons:
        raise SystemExit(f"No lessons found matching filter={lesson_filter!r}")

    print(f"Compiling {len(lessons)} SpeakFlow V2 lesson(s)...")
    semaphore = asyncio.Semaphore(4)
    compiled: list[dict[str, Any]] = []
    for lesson in lessons:
        entry = await compile_lesson(lesson, semaphore)
        compiled.append(entry)

    # Preserve existing catalog entries if only a single lesson was rebuilt
    catalog_path = PUBLIC_DATA_DIR / "catalog.json"
    if lesson_filter and catalog_path.exists():
        existing = json.loads(catalog_path.read_text(encoding="utf-8")).get("lessons", [])
        by_id = {item["id"]: item for item in existing}
        for item in compiled:
            by_id[item["id"]] = item
        final_lessons = sorted(by_id.values(), key=lambda x: x["order"])
    else:
        final_lessons = sorted(compiled, key=lambda x: x["order"])

    categories: list[dict[str, str]] = []
    seen_cats: set[str] = set()
    for item in final_lessons:
        if item["category"] not in seen_cats:
            seen_cats.add(item["category"])
            categories.append({"key": item["category"], "label": item["categoryLabel"]})

    catalog = {
        "version": 1,
        "voiceCoach": "es-CO-GonzaloNeural",
        "lessonCount": len(final_lessons),
        "categories": categories,
        "lessons": final_lessons,
    }
    PUBLIC_DATA_DIR.mkdir(parents=True, exist_ok=True)
    catalog_path.write_text(json.dumps(catalog, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Catalog written to {catalog_path} ({len(final_lessons)} lessons)")


def main() -> None:
    parser = argparse.ArgumentParser(description="Build SpeakFlow V2 audio lessons")
    parser.add_argument("--lesson", help="Compile only a single lesson ID", default=None)
    args = parser.parse_args()
    asyncio.run(main_async(args.lesson))


if __name__ == "__main__":
    main()
