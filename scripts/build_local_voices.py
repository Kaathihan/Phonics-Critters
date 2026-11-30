#!/usr/bin/env python3
"""Generate trimmed offline AAC (.m4a) voice clips for Phonics Critters using macOS `say` + `afconvert`."""

from __future__ import annotations

import array
import subprocess
import tempfile
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "audio" / "voice"

CLIPS: dict[str, str] = {
    "welcome": "Hi friend! Tap a letter or pop a bubble to play!",
    "oops": "Oops! Try another one!",
    "yay_1": "Woohoo! You got it!",
    "yay_2": "High five! Super smart!",
    "yay_3": "Awesome job! Shiny coins!",
    "hatched": "Yay! You hatched a new critter friend!",
    "new_style": "Ooh! You unlocked a cute new style!",
    "power_up": "Woohoo! Your critter powered up! Ready for new words?",
    "letter_A": "Apple starts with the ah sound! Tap the letter A!",
    "letter_B": "Bear starts with the buh sound! Tap the letter B!",
    "letter_C": "Cat starts with the kuh sound! Tap the letter C!",
    "letter_D": "Duck starts with the duh sound! Tap the letter D!",
    "letter_E": "Elephant starts with the eh sound! Tap the letter E!",
    "letter_F": "Frog starts with the fuh sound! Tap the letter F!",
    "letter_G": "Giraffe starts with the guh sound! Tap the letter G!",
    "letter_H": "Hippo starts with the huh sound! Tap the letter H!",
    "letter_I": "Iguana starts with the ih sound! Tap the letter I!",
    "letter_J": "Jellyfish starts with the juh sound! Tap the letter J!",
    "letter_K": "Kangaroo starts with the kuh sound! Tap the letter K!",
    "letter_L": "Lion starts with the lll sound! Tap the letter L!",
    "letter_M": "Moon starts with the mmm sound! Tap the letter M!",
    "letter_N": "Narwhal starts with the nnn sound! Tap the letter N!",
    "letter_O": "Octopus starts with the ah sound! Tap the letter O!",
    "letter_P": "Panda starts with the puh sound! Tap the letter P!",
    "letter_Q": "Queen starts with the kwuh sound! Tap the letter Q!",
    "letter_R": "Rabbit starts with the rrr sound! Tap the letter R!",
    "letter_S": "Star starts with the sss sound! Tap the letter S!",
    "letter_T": "Turtle starts with the tuh sound! Tap the letter T!",
    "letter_U": "Umbrella starts with the uh sound! Tap the letter U!",
    "letter_V": "Volcano starts with the vvv sound! Tap the letter V!",
    "letter_W": "Whale starts with the wuh sound! Tap the letter W!",
    "letter_X": "Xylophone starts with the ks sound! Tap the letter X!",
    "letter_Y": "Yak starts with the yuh sound! Tap the letter Y!",
    "letter_Z": "Zebra starts with the zzz sound! Tap the letter Z!",
    "cvc_CAT": "Sound it out! kuh, ah, tuh! That makes CAT! Tap the cat!",
    "cvc_HAT": "Sound it out! huh, ah, tuh! That makes HAT! Tap the hat!",
    "cvc_BAT": "Sound it out! buh, ah, tuh! That makes BAT! Tap the bat!",
    "cvc_DOG": "Sound it out! duh, aw, guh! That makes DOG! Tap the dog!",
    "cvc_LOG": "Sound it out! lll, aw, guh! That makes LOG! Tap the log!",
    "cvc_SUN": "Sound it out! sss, uh, nnn! That makes SUN! Tap the sun!",
    "cvc_BUG": "Sound it out! buh, uh, guh! That makes BUG! Tap the bug!",
    "cvc_PIG": "Sound it out! puh, ih, guh! That makes PIG! Tap the pig!",
}


def trim_wav_silence(in_wav: Path, out_wav: Path, threshold: int = 420, pad_ms: int = 40) -> None:
    with wave.open(str(in_wav), "rb") as w_in:
        params = w_in.getparams()
        if params.sampwidth != 2:
            out_wav.write_bytes(in_wav.read_bytes())
            return
        raw = w_in.readframes(params.nframes)

    samples = array.array("h")
    samples.frombytes(raw)
    n_ch = max(1, params.nchannels)
    n_frames = len(samples) // n_ch
    if n_frames == 0:
        out_wav.write_bytes(in_wav.read_bytes())
        return

    first_frame = None
    last_frame = None
    for fi in range(n_frames):
        base = fi * n_ch
        peak = max(abs(samples[base + c]) for c in range(n_ch))
        if peak >= threshold:
            if first_frame is None:
                first_frame = fi
            last_frame = fi

    if first_frame is None or last_frame is None:
        out_wav.write_bytes(in_wav.read_bytes())
        return

    pad_frames = int(params.framerate * pad_ms / 1000)
    start_f = max(0, first_frame - pad_frames)
    end_f = min(n_frames, last_frame + pad_frames + 1)
    trimmed = samples[start_f * n_ch : end_f * n_ch]

    with wave.open(str(out_wav), "wb") as w_out:
        w_out.setparams(params)
        w_out.writeframes(trimmed.tobytes())


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="phonics_voices_") as tmp:
        t = Path(tmp)
        for cid, text in CLIPS.items():
            aiff = t / f"{cid}.aiff"
            wav = t / f"{cid}.wav"
            twav = t / f"{cid}_t.wav"
            m4a = OUT_DIR / f"{cid}.m4a"
            subprocess.run(["/usr/bin/say", "-v", "Samantha", "-r", "168", "-o", str(aiff), text], check=True)
            subprocess.run(["/usr/bin/afconvert", "-f", "WAVE", "-d", "LEI16@22050", str(aiff), str(wav)], check=True)
            trim_wav_silence(wav, twav)
            subprocess.run(["/usr/bin/afconvert", "-f", "m4af", "-d", "aac", "-b", "48000", str(twav), str(m4a)], check=True)
    print(f"Built {len(CLIPS)} clips in {OUT_DIR}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
