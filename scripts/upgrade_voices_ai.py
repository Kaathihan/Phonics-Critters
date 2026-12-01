#!/usr/bin/env python3
"""Upgrade Hoppy Critters voice clips with warm AI cartoon TTS (Gemini, OpenAI, or ElevenLabs).

Zero third-party Python dependencies (pure stdlib + macOS `afconvert` / `ffmpeg`).
Auto-detects API key from environment (or choose explicitly via `--provider`):
  - GEMINI_API_KEY       -> Gemini 3.8 Flash TTS (`Kore` by default)
  - OPENAI_API_KEY       -> OpenAI `gpt-4o-mini-tts` (`coral` by default)
  - ELEVENLABS_API_KEY   -> ElevenLabs TTS (default warm friendly voice)

Usage:
  export GEMINI_API_KEY="your-key"
  PYTHONDONTWRITEBYTECODE=1 python3 scripts/upgrade_voices_ai.py
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import wave
from pathlib import Path

from build_local_voices import CLIPS, OUT_DIR, ROOT, trim_wav_silence

GEMINI_STYLE = (
    "Warm, cheerful, animated friendly kids show host speaking clearly, gently, "
    "and naturally to a 6-year-old child."
)
OPENAI_INSTRUCTIONS = (
    "Speak like a warm, cheerful, friendly kids cartoon host talking clearly to a 6-year-old. "
    "Natural pacing, gentle enthusiasm, never robotic."
)


def encode_wav_to_m4a(wav_path: Path, m4a_path: Path) -> None:
    if Path("/usr/bin/afconvert").exists():
        subprocess.run(
            ["/usr/bin/afconvert", "-f", "m4af", "-d", "aac", "-b", "64000", str(wav_path), str(m4a_path)],
            check=True,
        )
        return
    ffmpeg = shutil.which("ffmpeg")
    if ffmpeg:
        subprocess.run(
            [ffmpeg, "-y", "-i", str(wav_path), "-c:a", "aac", "-b:a", "64k", str(m4a_path)],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        return
    raise RuntimeError("Neither /usr/bin/afconvert nor ffmpeg found to encode .m4a clips.")


def synthesize_gemini(text: str, out_wav: Path, api_key: str, voice: str) -> None:
    url = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-tts:generateContent"
    payload = {
        "contents": [{"parts": [{"text": text}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}},
        },
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        method="POST",
        headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    audio_b64 = None
    mime = ""
    for part in data.get("candidates", [{}])[0].get("content", {}).get("parts", []):
        inline = part.get("inlineData")
        if inline and inline.get("data"):
            audio_b64 = inline["data"]
            mime = inline.get("mimeType", "")
            break
    if not audio_b64:
        raise RuntimeError(f"Gemini TTS response had no audio: {list(data.keys())}")
    raw = base64.b64decode(audio_b64)
    if raw[:4] == b"RIFF":
        out_wav.write_bytes(raw)
    else:  # headerless 24 kHz 16-bit mono PCM
        with wave.open(str(out_wav), "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(24000)
            wf.writeframes(raw)


def synthesize_openai(text: str, out_wav: Path, api_key: str, voice: str) -> None:
    url = "https://api.openai.com/v1/audio/speech"
    payload = {
        "model": "gpt-4o-mini-tts",
        "voice": voice,
        "input": text,
        "instructions": OPENAI_INSTRUCTIONS,
        "response_format": "wav",
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
    )
    with urllib.request.urlopen(req, timeout=45) as resp:
        out_wav.write_bytes(resp.read())


def synthesize_elevenlabs(text: str, out_wav: Path, api_key: str, voice_id: str) -> None:
    url = f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}?output_format=pcm_24000"
    payload = {
        "text": text,
        "model_id": "eleven_flash_v2_5",
        "voice_settings": {"stability": 0.52, "similarity_boost": 0.78, "style": 0.4},
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        method="POST",
        headers={
            "Content-Type": "application/json",
            "xi-api-key": api_key,
        },
    )
    with urllib.request.urlopen(req, timeout=45) as resp:
        pcm = resp.read()
    with wave.open(str(out_wav), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(24000)
        wf.writeframes(pcm)


def detect_provider(requested: str | None) -> tuple[str, str]:
    gemini_key = os.environ.get("GEMINI_API_KEY", "").strip() or os.environ.get("GOOGLE_API_KEY", "").strip()
    openai_key = os.environ.get("OPENAI_API_KEY", "").strip()
    eleven_key = os.environ.get("ELEVENLABS_API_KEY", "").strip()

    if requested == "gemini" or (requested is None and gemini_key):
        if not gemini_key:
            raise RuntimeError("GEMINI_API_KEY is not set.")
        return "gemini", gemini_key
    if requested == "openai" or (requested is None and openai_key):
        if not openai_key:
            raise RuntimeError("OPENAI_API_KEY is not set.")
        return "openai", openai_key
    if requested == "elevenlabs" or (requested is None and eleven_key):
        if not eleven_key:
            raise RuntimeError("ELEVENLABS_API_KEY is not set.")
        return "elevenlabs", eleven_key

    raise RuntimeError(
        "No TTS API key found. Export GEMINI_API_KEY, OPENAI_API_KEY, or ELEVENLABS_API_KEY and re-run."
    )


def main() -> int:
    parser = argparse.ArgumentParser(description="Upgrade Hoppy Critters voices with AI TTS.")
    parser.add_argument("--provider", choices=["gemini", "openai", "elevenlabs"], default=None)
    parser.add_argument("--voice", default=None, help="Voice name/ID override")
    parser.add_argument("--skip", default="", help="Comma-separated clip IDs to skip (already upgraded)")
    parser.add_argument("--pace", type=float, default=0.0, help="Seconds to wait between requests (free tier: 21)")
    args = parser.parse_args()
    skip = {s.strip() for s in args.skip.split(",") if s.strip()}

    try:
        provider, api_key = detect_provider(args.provider)
    except RuntimeError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    default_voices = {
        "gemini": "Kore",
        "openai": "coral",
        "elevenlabs": "EXAVITQu4vr4xnSDxMaL",  # Bella/Sarah warm friendly voice
    }
    voice = args.voice or default_voices[provider]
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    print(f"Upgrading {len(CLIPS)} voice clips via {provider} (voice={voice})...")
    with tempfile.TemporaryDirectory(prefix="hoppy_ai_tts_") as tmp:
        tmp_dir = Path(tmp)
        for clip_id, text in CLIPS.items():
            if clip_id in skip:
                continue
            raw_wav = tmp_dir / f"{clip_id}_raw.wav"
            trim_wav = tmp_dir / f"{clip_id}_trim.wav"
            m4a_path = OUT_DIR / f"{clip_id}.m4a"
            for attempt in range(6):
                try:
                    if provider == "gemini":
                        synthesize_gemini(text, raw_wav, api_key, voice)
                    elif provider == "openai":
                        synthesize_openai(text, raw_wav, api_key, voice)
                    else:
                        synthesize_elevenlabs(text, raw_wav, api_key, voice)
                    break
                except urllib.error.HTTPError as exc:
                    err_msg = exc.read().decode("utf-8", errors="replace")
                    if exc.code == 429 and attempt < 5:
                        print(f"Rate limited on {clip_id}; waiting 25s...", flush=True)
                        time.sleep(25)
                        continue
                    print(f"API error on {clip_id}: HTTP {exc.code}: {err_msg[:300]}", file=sys.stderr)
                    return 1

            trim_wav_silence(raw_wav, trim_wav)
            encode_wav_to_m4a(trim_wav, m4a_path)
            print(f"Upgraded {m4a_path.relative_to(ROOT)} ({m4a_path.stat().st_size} bytes)", flush=True)
            if args.pace:
                time.sleep(args.pace)

    print(f"All {len(CLIPS)} clips upgraded cleanly! Run scripts/deploy_assets.py to push live.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
