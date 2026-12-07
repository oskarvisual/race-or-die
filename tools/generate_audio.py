#!/usr/bin/env python3
"""Generate the RACE OR DIE sound effects as WAV files.

No suitable audio files ship with the downloaded assets, so every sound is
synthesised here. The engine is deliberately simple: short, punchy, toy-like
sounds in the spirit of an arcade racing cabinet, all licensed for free use
because they are generated from scratch.

Sounds produced:
  engine        looping 2-stroke-ish engine drone (rendered as a loop)
  accelerate    whoosh on throttle
  brake         screech on heavy braking
  drift         filtered noise loop for tyre slip
  collision     metallic clunk
  tire-impact   soft rubber thump
  beep          countdown pip
  start         rising "GO!" sting
  final-lap     two-tone fanfare
  victory       short victory jingle
  menu-click    UI blip
  countdown-beep  single countdown beep (alias of beep)

WAV files are written to public/assets/audio/.
"""
from __future__ import annotations

import math
import random
import struct
import sys
import wave
from pathlib import Path

PROJECT = Path(__file__).resolve().parents[1]
OUT = PROJECT / "public" / "assets" / "audio"

SAMPLE_RATE = 44100


def write_wav(name: str, samples: list[float]) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f"{name}.wav"
    peak = max((abs(s) for s in samples), default=1.0) or 1.0
    norm = 0.92 / peak
    frames = bytearray()
    for s in samples:
        v = int(max(-1.0, min(1.0, s * norm)) * 32767)
        frames += struct.pack("<h", v)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SAMPLE_RATE)
        w.writeframes(bytes(frames))
    print(f"wrote {path.relative_to(PROJECT)} ({len(samples)} samples)")


def env(i: int, n: int, attack: float = 0.01, release: float = 0.6) -> float:
    """Simple attack/decay envelope."""
    t = i / n
    a = max(attack, 1e-4)
    if t < a:
        return t / a
    r = max(release, 1e-4)
    if t > 1.0 - r:
        return max(0.0, (1.0 - t) / r)
    return 1.0


def sine(freq: float, t: float) -> float:
    return math.sin(2.0 * math.pi * freq * t)


def square(freq: float, t: float) -> float:
    return 1.0 if math.sin(2.0 * math.pi * freq * t) >= 0 else -1.0


def saw(freq: float, t: float) -> float:
    phase = (freq * t) % 1.0
    return 2.0 * phase - 1.0


# --------------------------------------------------------------------------
# Engine
# --------------------------------------------------------------------------
def make_engine() -> list[float]:
    """A seamless engine loop: stacked harmonics of a base frequency."""
    duration = 0.5
    n = int(SAMPLE_RATE * duration)
    base = 55.0
    out = []
    for i in range(n):
        t = i / SAMPLE_RATE
        # Blend several harmonics so the timbre is richer than a pure saw.
        v = (
            0.60 * saw(base, t)
            + 0.28 * saw(base * 2.0, t)
            + 0.16 * sine(base * 3.0, t)
            + 0.10 * sine(base * 1.5, t)
        )
        out.append(v * 0.5)
    # Cross-fade the tail into the head so the loop is seamless.
    fade = int(SAMPLE_RATE * 0.02)
    for i in range(fade):
        a = i / fade
        out[i] = out[i] * a + out[n - fade + i] * (1.0 - a)
    return out[: n - fade]


def make_drift() -> list[float]:
    """Filtered noise for tyre slip, loopable."""
    duration = 0.5
    n = int(SAMPLE_RATE * duration)
    rnd = random.Random(7)
    raw = [rnd.uniform(-1.0, 1.0) for _ in range(n)]
    # One-pole low-pass to turn white noise into a hiss.
    out = []
    prev = 0.0
    for v in raw:
        prev = prev * 0.72 + v * 0.28
        out.append(prev)
    fade = int(SAMPLE_RATE * 0.02)
    for i in range(fade):
        a = i / fade
        out[i] = out[i] * a + out[n - fade + i] * (1.0 - a)
    return out[: n - fade]


# --------------------------------------------------------------------------
# One-shots
# --------------------------------------------------------------------------
def make_beep(freq: float = 660.0, dur: float = 0.16) -> list[float]:
    n = int(SAMPLE_RATE * dur)
    out = []
    for i in range(n):
        t = i / SAMPLE_RATE
        e = env(i, n, 0.008, 0.35)
        v = 0.7 * sine(freq, t) + 0.3 * square(freq, t)
        out.append(v * e)
    return out


def make_start() -> list[float]:
    """Rising 'GO!' sting."""
    n = int(SAMPLE_RATE * 0.9)
    out = []
    for i in range(n):
        t = i / SAMPLE_RATE
        p = i / n
        freq = 330.0 * (1.0 + 2.2 * p ** 1.6)
        e = env(i, n, 0.02, 0.45)
        v = 0.6 * saw(freq, t) + 0.4 * sine(freq * 2, t)
        out.append(v * e)
    return out


def make_accelerate() -> list[float]:
    n = int(SAMPLE_RATE * 0.55)
    rnd = random.Random(11)
    out = []
    prev = 0.0
    for i in range(n):
        t = i / SAMPLE_RATE
        p = i / n
        noise = rnd.uniform(-1.0, 1.0)
        prev = prev * 0.55 + noise * 0.45
        tone = sine(120.0 + 260.0 * p, t) * 0.35
        e = env(i, n, 0.06, 0.5)
        out.append((prev * 0.7 + tone) * e)
    return out


def make_brake() -> list[float]:
    n = int(SAMPLE_RATE * 0.7)
    rnd = random.Random(13)
    out = []
    prev = 0.0
    for i in range(n):
        t = i / SAMPLE_RATE
        p = i / n
        noise = rnd.uniform(-1.0, 1.0)
        # Resonant band-pass approximated by two one-pole filters.
        prev = prev * 0.88 + noise * 0.12
        sharp = prev * (1.0 + 0.9 * math.sin(2 * math.pi * 2400 * t))
        e = env(i, n, 0.02, 0.55)
        out.append(sharp * e)
    return out


def make_collision() -> list[float]:
    """Metallic clunk: a low thud plus a few inharmonic partials."""
    n = int(SAMPLE_RATE * 0.45)
    out = []
    rnd = random.Random(17)
    partials = [(150.0, 0.5), (233.0, 0.3), (417.0, 0.22), (760.0, 0.12)]
    for i in range(n):
        t = i / SAMPLE_RATE
        e = env(i, n, 0.002, 0.9)
        v = 0.0
        for f, amp in partials:
            v += amp * sine(f, t) * math.exp(-t * (6.0 + f * 0.01))
        v += 0.35 * rnd.uniform(-1, 1) * math.exp(-t * 60.0)
        out.append(v * e)
    return out


def make_tire_impact() -> list[float]:
    n = int(SAMPLE_RATE * 0.28)
    rnd = random.Random(19)
    out = []
    prev = 0.0
    for i in range(n):
        t = i / SAMPLE_RATE
        noise = rnd.uniform(-1, 1)
        prev = prev * 0.6 + noise * 0.4
        e = math.exp(-t * 16.0)
        out.append((prev * 0.6 + sine(95.0, t) * 0.5) * e)
    return out


def make_fanfare(freqs: list[float], dur: float = 0.16) -> list[float]:
    """Two-tone fanfare from a list of note frequencies."""
    n = int(SAMPLE_RATE * dur)
    out = []
    for f in freqs:
        for i in range(n):
            t = i / SAMPLE_RATE
            e = env(i, n, 0.01, 0.4)
            out.append((0.6 * square(f, t) * 0.5 + 0.5 * sine(f * 2, t)) * e)
    return out


def make_victory() -> list[float]:
    notes = [(523.25, 0.12), (659.25, 0.12), (783.99, 0.12), (1046.5, 0.42)]
    out = []
    for f, d in notes:
        n = int(SAMPLE_RATE * d)
        for i in range(n):
            t = i / SAMPLE_RATE
            e = env(i, n, 0.01, 0.3)
            out.append((0.5 * square(f, t) * 0.5 + 0.5 * sine(f, t)) * e)
    return out


def make_menu_click() -> list[float]:
    n = int(SAMPLE_RATE * 0.09)
    out = []
    for i in range(n):
        t = i / SAMPLE_RATE
        e = env(i, n, 0.004, 0.7)
        out.append((0.5 * sine(880, t) + 0.25 * sine(1320, t)) * e)
    return out


def make_countdown_beep() -> list[float]:
    return make_beep(520.0, 0.22)


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    write_wav("engine", make_engine())
    write_wav("drift", make_drift())
    write_wav("accelerate", make_accelerate())
    write_wav("brake", make_brake())
    write_wav("collision", make_collision())
    write_wav("tire-impact", make_tire_impact())
    write_wav("beep", make_beep())
    write_wav("countdown-beep", make_countdown_beep())
    write_wav("start", make_start())
    write_wav("final-lap", make_fanfare([659.25, 880.0]))
    write_wav("victory", make_victory())
    write_wav("menu-click", make_menu_click())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
