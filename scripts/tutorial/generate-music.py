#!/usr/bin/env python3
"""Original, royalty-free upbeat dark-fantasy synth bed for the Siralim Atlas tutorials.

Pure numpy additive synthesis (no samples, no TTS, no copyrighted material). 108 BPM, D minor,
i-VI-III-VII progressions with pads, plucked arps, sub bass, four-on-the-floor drums and a
lead hook. Deterministic: same seed -> byte-identical WAV.

Usage:
    python scripts/tutorial/generate-music.py --out "C:/Windows/Temp/opencode/video-prod/tutorial/audio"
    python scripts/tutorial/generate-music.py --out <dir> --cuts highlight,full
Outputs 48 kHz stereo 16-bit WAVs named music-highlight.wav (270 s) and music-full.wav (770 s).
"""
from __future__ import annotations

import argparse
import json
import math
import os
import time
import wave

import numpy as np

SR = 48000
BPM = 108.0
BEAT = 60.0 / BPM
BAR = 4.0 * BEAT
S16 = BEAT / 4.0

# Cut lengths mirror scripts/tutorial/timeline.config.mjs (270 s / 770 s).
CUT_SECONDS = {"highlight": 270.0, "full": 770.0}

# Note frequencies (MIDI -> Hz)
def hz(midi: float) -> float:
    return 440.0 * (2.0 ** ((midi - 69.0) / 12.0))

# Chord voicings (root midi bass, triad midi notes, chord name)
Dm = (38, [50, 53, 57], [62, 65, 69])   # D2 bass; D3 F3 A3; D4 F4 A4
Bb = (34, [46, 50, 53], [58, 62, 65])   # Bb1 bass; Bb2 D3 F3; Bb3 D4 F4
F = (41, [53, 57, 60], [65, 69, 72])    # F2 bass; F3 A3 C4; F4 A4 C5
C = (36, [48, 52, 55], [60, 64, 67])    # C2 bass; C3 E3 G3; C4 E4 G4
Gm = (43, [55, 58, 62], [67, 70, 74])   # G2 bass; G3 Bb3 D4; G4 Bb4 D5
A = (45, [57, 61, 64], [69, 73, 76])    # A2 bass; A3 C#4 E4; A4 C#5 E5

# 8-bar progressions (each entry = chord for one bar)
PROG_A = [Dm, Bb, F, C, Dm, Bb, Gm, A]
PROG_B = [F, C, Dm, Bb, F, C, Gm, A]
PROG_DROP = [Dm, Bb, F, C, Dm, Bb, F, C]
PROG_BREAK = [Dm, Bb, Gm, A, Dm, Bb, Gm, A]

# Lead motifs: 8 bars of (beat offset in bar, midi, duration in beats) over PROG_A/PROG_B/PROG_DROP.
LEAD_A = [
    [(0.0, 69, 1.5), (1.5, 74, 1.0), (2.5, 72, 0.5), (3.0, 69, 1.0)],
    [(0.0, 70, 1.5), (1.5, 74, 1.0), (2.5, 77, 0.5), (3.0, 74, 1.0)],
    [(0.0, 72, 1.5), (1.5, 77, 1.0), (2.5, 76, 0.5), (3.0, 72, 1.0)],
    [(0.0, 76, 1.5), (1.5, 79, 1.0), (2.5, 76, 0.5), (3.0, 72, 1.0)],
    [(0.0, 74, 1.0), (1.0, 77, 1.0), (2.0, 81, 1.5), (3.5, 79, 0.5)],
    [(0.0, 77, 1.5), (1.5, 74, 1.0), (2.5, 70, 1.0), (3.5, 74, 0.5)],
    [(0.0, 79, 1.5), (1.5, 74, 1.0), (2.5, 70, 0.5), (3.0, 67, 1.0)],
    [(0.0, 69, 1.5), (1.5, 73, 0.5), (2.0, 76, 1.5), (3.5, 73, 0.5)],
]
LEAD_DROP = [
    [(0.0, 74, 0.5), (0.5, 74, 0.5), (1.0, 77, 1.0), (2.0, 81, 1.0), (3.0, 79, 0.5), (3.5, 77, 0.5)],
    [(0.0, 77, 1.0), (1.0, 74, 0.5), (1.5, 70, 0.5), (2.0, 74, 1.0), (3.0, 77, 1.0)],
    [(0.0, 72, 0.5), (0.5, 72, 0.5), (1.0, 76, 1.0), (2.0, 79, 1.0), (3.0, 77, 0.5), (3.5, 76, 0.5)],
    [(0.0, 79, 1.0), (1.0, 76, 0.5), (1.5, 72, 0.5), (2.0, 76, 1.0), (3.0, 79, 1.0)],
    [(0.0, 81, 0.5), (0.5, 81, 0.5), (1.0, 84, 1.0), (2.0, 81, 1.0), (3.0, 77, 0.5), (3.5, 74, 0.5)],
    [(0.0, 77, 1.0), (1.0, 74, 0.5), (1.5, 70, 0.5), (2.0, 74, 1.0), (3.0, 77, 1.0)],
    [(0.0, 72, 0.5), (0.5, 76, 0.5), (1.0, 79, 1.0), (2.0, 84, 1.0), (3.0, 81, 0.5), (3.5, 79, 0.5)],
    [(0.0, 79, 1.5), (1.5, 76, 0.5), (2.0, 72, 1.5), (3.5, 76, 0.5)],
]

# Section blocks: (kind, phrase) -> 8 bars each. Designed to loop with rising/falling energy.
BLOCKS = [
    "intro", "A1", "A2", "B1", "DROP1", "BREAK", "A3", "B2", "DROP2", "A4", "B3", "DROP3", "BREAK2", "B4", "DROP4", "OUTRO",
]


def adsr(n: int, attack: float, decay: float, sustain: float, release: float) -> np.ndarray:
    """Simple ADSR envelope over n samples (times in seconds)."""
    t = np.arange(n, dtype=np.float32) / SR
    a = np.clip(t / max(attack, 1e-4), 0.0, 1.0)
    d = sustain + (1.0 - sustain) * np.exp(-np.maximum(t - attack, 0.0) / max(decay, 1e-4))
    env = a * d
    rel_n = int(release * SR)
    if rel_n > 0 and n > rel_n:
        env[-rel_n:] *= np.linspace(1.0, 0.0, rel_n, dtype=np.float32) ** 1.5
    return env.astype(np.float32)


def add(buf: np.ndarray, start_s: float, left: np.ndarray, right: np.ndarray, gain: float = 1.0) -> None:
    """Mix a stereo note into buf (2 x N) at start_s seconds, clipping at the end."""
    n = buf.shape[1]
    i0 = int(round(start_s * SR))
    if i0 >= n:
        return
    if i0 < 0:
        left = left[-i0:]
        right = right[-i0:]
        i0 = 0
    m = min(len(left), n - i0)
    if m <= 0:
        return
    buf[0, i0:i0 + m] += left[:m] * gain
    buf[1, i0:i0 + m] += right[:m] * gain


def saw_wave(freq: float, n: int, harmonics: int, phase: float = 0.0, rolloff: float = 1.0, detune_cents: float = 0.0) -> np.ndarray:
    """Additive band-limited saw-like wave (1/k harmonics with optional rolloff)."""
    f = freq * (2.0 ** (detune_cents / 1200.0))
    t = np.arange(n, dtype=np.float32) / SR
    out = np.zeros(n, dtype=np.float32)
    nyq = SR * 0.45
    for k in range(1, harmonics + 1):
        fk = f * k
        if fk > nyq:
            break
        out += (1.0 / (k ** rolloff)) * np.sin(2.0 * np.pi * fk * t + phase * k)
    return out


def pad_note(freq: float, dur: float, rng: np.random.Generator, bright: float = 0.55) -> tuple[np.ndarray, np.ndarray]:
    n = int((dur + 0.7) * SR)
    env = adsr(n, 0.45, 1.2, 0.82, 0.7)
    lfo = 1.0 + 0.06 * np.sin(2.0 * np.pi * 0.18 * np.arange(n) / SR + rng.uniform(0, 6.28))
    common = saw_wave(freq, n, 7, phase=rng.uniform(0, 6.28), rolloff=1.25 + (1.0 - bright) * 0.8)
    left = common + 0.75 * saw_wave(freq, n, 6, phase=rng.uniform(0, 6.28), rolloff=1.3, detune_cents=-7.0)
    right = common + 0.75 * saw_wave(freq, n, 6, phase=rng.uniform(0, 6.28), rolloff=1.3, detune_cents=7.0)
    return (left * env * lfo * 0.5).astype(np.float32), (right * env * lfo * 0.5).astype(np.float32)


def pluck_note(freq: float, dur: float, bright: float = 0.7, seed: int = 0) -> tuple[np.ndarray, np.ndarray]:
    n = int((dur + 0.18) * SR)
    t = np.arange(n, dtype=np.float32) / SR
    # Pluck: harmonics decay faster when bright/high
    out = np.zeros(n, dtype=np.float32)
    for k in range(1, 10):
        fk = freq * k
        if fk > SR * 0.45:
            break
        out += (1.0 / (k ** 0.9)) * np.exp(-t * (5.5 + k * (2.2 + bright * 2.5))) * np.sin(2.0 * np.pi * fk * t + k * 0.3)
    attack = np.clip(t / 0.004, 0.0, 1.0)
    out *= attack
    pan = 0.5 + 0.35 * math.sin(seed * 1.7)
    left = out * math.sqrt(1.0 - pan)
    right = out * math.sqrt(pan)
    return left.astype(np.float32), right.astype(np.float32)


def bass_note(freq: float, dur: float) -> np.ndarray:
    n = int((dur + 0.05) * SR)
    t = np.arange(n, dtype=np.float32) / SR
    sub = np.sin(2.0 * np.pi * freq * t)
    grit = 0.42 * np.sin(2.0 * np.pi * 2 * freq * t) + 0.22 * np.sin(2.0 * np.pi * 3 * freq * t) + 0.12 * np.sin(2.0 * np.pi * 4 * freq * t)
    env = adsr(n, 0.008, 0.18, 0.72, 0.05)
    growl = 0.85 + 0.15 * np.exp(-t * 9.0)
    return ((sub + grit * growl) * env).astype(np.float32)


def kick(vel: float = 1.0) -> np.ndarray:
    n = int(0.34 * SR)
    t = np.arange(n, dtype=np.float32) / SR
    freq = 44.0 + 110.0 * np.exp(-t * 28.0)
    phase = 2.0 * np.pi * np.cumsum(freq) / SR
    body = np.sin(phase) * np.exp(-t * 9.5)
    click = np.exp(-t * 260.0) * 0.28 * np.sin(2.0 * np.pi * 2100.0 * t)
    return ((body + click) * vel).astype(np.float32)


def snare(rng: np.random.Generator, vel: float = 1.0) -> np.ndarray:
    n = int(0.26 * SR)
    t = np.arange(n, dtype=np.float32) / SR
    noise = rng.standard_normal(n).astype(np.float32)
    # cheap high-pass via first difference for crispness
    crisp = np.diff(noise, prepend=0.0)
    env = np.exp(-t * 16.0)
    body = 0.35 * np.sin(2.0 * np.pi * 186.0 * t) * np.exp(-t * 22.0)
    return (((0.7 * crisp + 0.4 * noise) * env + body) * vel * 0.55).astype(np.float32)


def hat(rng: np.random.Generator, open_hat: bool = False, vel: float = 1.0) -> np.ndarray:
    n = int((0.16 if open_hat else 0.055) * SR)
    t = np.arange(n, dtype=np.float32) / SR
    noise = rng.standard_normal(n).astype(np.float32)
    crisp = np.diff(noise, prepend=0.0)
    crisp2 = np.diff(crisp, prepend=0.0)
    env = np.exp(-t * (22.0 if open_hat else 70.0))
    return ((crisp2 * 0.6 + crisp * 0.4) * env * vel * 0.5).astype(np.float32)


def lead_note(freq: float, dur: float, velocity: float = 1.0) -> tuple[np.ndarray, np.ndarray]:
    n = int((dur + 0.12) * SR)
    t = np.arange(n, dtype=np.float32) / SR
    vib = 0.0055 * np.sin(2.0 * np.pi * 5.6 * t) * np.clip(t / 0.18, 0.0, 1.0)
    ph = 2.0 * np.pi * freq * (t + vib * 0.08)
    out = np.zeros(n, dtype=np.float32)
    for k in range(1, 8):
        fk = freq * k
        if fk > SR * 0.45:
            break
        out += (1.0 / (k ** 1.05)) * np.sin(k * ph + 0.2 * k)
    env = adsr(n, 0.02, 0.35, 0.72, 0.12)
    sig = out * env * velocity
    # subtle stereo doubling
    delayed = np.concatenate([np.zeros(180, dtype=np.float32), sig[:-180]]) if n > 180 else sig
    return ((sig * 0.72 + delayed * 0.28)).astype(np.float32), ((sig * 0.68 + delayed * 0.32) * 0.98).astype(np.float32)


def riser(dur: float, rng: np.random.Generator, level: float = 1.0) -> tuple[np.ndarray, np.ndarray]:
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float32) / SR
    env = (t / dur) ** 2.2
    noise_l = rng.standard_normal(n).astype(np.float32)
    noise_r = rng.standard_normal(n).astype(np.float32)
    sweep = np.sin(2.0 * np.pi * np.cumsum(180.0 + 900.0 * (t / dur) ** 2) / SR)
    left = (np.diff(noise_l, prepend=0.0) * 0.35 + sweep * 0.35) * env * level
    right = (np.diff(noise_r, prepend=0.0) * 0.35 + sweep * 0.35) * env * level
    return left.astype(np.float32), right.astype(np.float32)


def impact(rng: np.random.Generator, level: float = 1.0) -> tuple[np.ndarray, np.ndarray]:
    n = int(1.4 * SR)
    t = np.arange(n, dtype=np.float32) / SR
    boom = np.sin(2.0 * np.pi * np.cumsum(38.0 + 40.0 * np.exp(-t * 9.0)) / SR) * np.exp(-t * 3.4)
    wash = rng.standard_normal(n).astype(np.float32) * np.exp(-t * 4.2) * 0.28
    wash = np.diff(wash, prepend=0.0)
    left = (boom + wash) * level
    right = (boom + np.roll(wash, 37)) * level
    return left.astype(np.float32), right.astype(np.float32)


def render(duration: float, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    n = int(round(duration * SR))
    buf = np.zeros((2, n), dtype=np.float32)
    total_bars = int(math.ceil(duration / BAR))

    # Delay line: simple stereo ping-pong echo applied to arp/lead send buffers.
    arp_buf = np.zeros((2, n), dtype=np.float32)
    lead_buf = np.zeros((2, n), dtype=np.float32)

    block_idx = 0
    bar_in_block = 0
    bar = 0
    while bar < total_bars:
        kind = BLOCKS[block_idx % len(BLOCKS)]
        if bar_in_block == 0:
            # pick chord progression by section kind
            if kind.startswith("A"):
                prog = PROG_A
            elif kind.startswith("B"):
                prog = PROG_B
            elif kind.startswith("DROP"):
                prog = PROG_DROP
            elif kind.startswith("BREAK") or kind == "OUTRO":
                prog = PROG_BREAK
            else:
                prog = PROG_A
        chord = prog[bar_in_block]
        bar_start = bar * BAR
        bass_root, triad, upper = chord

        soft = kind in ("intro", "BREAK", "BREAK2", "OUTRO")
        drive = kind.startswith("A") or kind.startswith("B")
        drop = kind.startswith("DROP")
        energy = 0.72 if soft else (0.92 if drive else 1.0)
        if kind == "intro" and bar_in_block < 4:
            energy = 0.6

        # ---- Pad (whole bar, sustained) ----
        for i, note in enumerate(triad):
            l, r = pad_note(hz(note), BAR * 0.98, rng, bright=0.5 + (0.18 if drop else 0.0))
            add(buf, bar_start, l, r, 0.085 * energy * (1.05 if i == 0 else 0.9))
        if drop or kind.startswith("B"):
            top = upper[-1] + (12 if drop else 0)
            l, r = pad_note(hz(top), BAR * 0.9, rng, bright=0.72)
            add(buf, bar_start, l, r, 0.04 * energy)

        # ---- Bass ----
        if kind == "intro" and bar_in_block < 2:
            pass
        else:
            root = hz(bass_root if bass_root >= 36 else bass_root + 12)
            if bass_root < 36:
                root = hz(bass_root)
            if drop:
                # driving 8th-note bass with octave pops
                for step in range(8):
                    note = root * (2.0 if step in (3, 7) else 1.0)
                    add(buf, bar_start + step * (BEAT / 2), bass_note(note, BEAT / 2 * 0.88), bass_note(note, BEAT / 2 * 0.88), 0.24)
            elif drive:
                steps = [0.0, 0.75, 1.5, 2.0, 2.75, 3.5]
                for s in steps:
                    note = root * (2.0 if s in (1.5, 2.75) else 1.0)
                    dur = 0.34 if s not in (0.0,) else 0.5
                    add(buf, bar_start + s * BEAT, bass_note(note, dur), bass_note(note, dur), 0.22)
            else:
                add(buf, bar_start, bass_note(root, BAR * 0.55), bass_note(root, BAR * 0.55), 0.2)
                add(buf, bar_start + 2.0 * BEAT, bass_note(root, BEAT * 1.1), bass_note(root, BEAT * 1.1), 0.16)

        # ---- Arp / pluck ----
        arp_notes = [n + 12 for n in triad] + [triad[0] + 24, upper[-1] + 12, upper[1] + 12, upper[2] + 12]
        if soft:
            arp_steps = [0, 2, 4, 6, 8, 10, 12, 14] if kind != "intro" or bar_in_block >= 2 else [0, 4, 8, 12]
            arp_gain = 0.075
            step_len = S16 * 2
        elif drive:
            arp_steps = list(range(16))
            arp_gain = 0.082
            step_len = S16
        else:
            arp_steps = list(range(16))
            arp_gain = 0.095
            step_len = S16
        pattern = [0, 1, 2, 1, 3, 2, 4, 2, 0, 1, 2, 1, 3, 5, 4, 2]
        for idx, st in enumerate(arp_steps):
            note = arp_notes[pattern[st % 16] % len(arp_notes)]
            vel = 1.0 if st % 4 == 0 else (0.78 if st % 2 == 0 else 0.62)
            l, r = pluck_note(hz(note), step_len * 0.92, bright=0.55 + (0.35 if drop else 0.0), seed=bar * 17 + st)
            add(arp_buf, bar_start + st * S16, l, r, arp_gain * vel * energy)

        # ---- Lead hook ----
        if kind.startswith("B"):
            motif = LEAD_A if kind in ("B1", "B2") else LEAD_DROP
            phrase = bar_in_block
            if phrase < len(motif):
                for (b, midi, dur_b) in motif[phrase]:
                    if not drop and kind.startswith("B") and phrase >= 4:
                        pass
                    l, r = lead_note(hz(midi), dur_b * BEAT * 0.94, 0.9)
                    add(lead_buf, bar_start + b * BEAT, l, r, 0.13 * energy)
        elif drop:
            motif = LEAD_DROP if kind in ("DROP1", "DROP3") else LEAD_A
            phrase = bar_in_block
            if phrase < len(motif):
                for (b, midi, dur_b) in motif[phrase]:
                    l, r = lead_note(hz(midi), dur_b * BEAT * 0.94, 1.0)
                    add(lead_buf, bar_start + b * BEAT, l, r, 0.145 * energy)
                # octave sparkle
                for (b, midi, dur_b) in motif[phrase][::2]:
                    l, r = lead_note(hz(midi + 12), dur_b * BEAT * 0.88, 0.7)
                    add(lead_buf, bar_start + b * BEAT, l, r, 0.05 * energy)
        elif kind in ("OUTRO",) and bar_in_block >= 4:
            for (b, midi, dur_b) in LEAD_A[bar_in_block][:2]:
                l, r = lead_note(hz(midi - 12), dur_b * BEAT * 0.9, 0.7)
                add(lead_buf, bar_start + b * BEAT, l, r, 0.08)

        # ---- Drums ----
        drums_on = not (kind == "intro" and bar_in_block < 4) and kind not in ("BREAK", "BREAK2")
        if kind == "OUTRO" and bar_in_block >= 4:
            drums_on = False
        if drums_on:
            if drop:
                k_beats = [0.0, 1.0, 2.0, 3.0]
                sn_beats = [1.0, 3.0]
            elif drive:
                k_beats = [0.0, 1.5, 2.0, 3.5] if bar_in_block % 2 == 1 else [0.0, 2.0, 2.5]
                sn_beats = [1.0, 3.0]
            else:
                k_beats = [0.0, 2.0]
                sn_beats = [3.0] if bar_in_block % 2 == 1 else []
            for b in k_beats:
                if kind.startswith("A") and bar_in_block == 0 and b == 0.0:
                    continue  # let the block start breathe
                k = kick(0.95 if drop else 0.85)
                add(buf, bar_start + b * BEAT, k, k, 0.42 * energy)
            for b in sn_beats:
                s = snare(rng, 0.9)
                add(buf, bar_start + b * BEAT, s, s, 0.34 * energy)
                if drop:
                    s2 = snare(rng, 0.55)
                    add(buf, bar_start + b * BEAT + 0.012, s2, s2, 0.24)
            # hats
            if drop:
                for st in range(16):
                    h = hat(rng, open_hat=(st % 4 == 2), vel=1.0 if st % 4 == 2 else (0.8 if st % 2 == 0 else 0.55))
                    add(buf, bar_start + st * S16, h, h, 0.19 * energy)
            elif drive:
                for st in range(0, 16, 2):
                    h = hat(rng, open_hat=(st % 8 == 6), vel=0.9 if st % 4 == 0 else 0.65)
                    add(buf, bar_start + st * S16, h, h, 0.15 * energy)
            else:
                for st in range(0, 16, 4):
                    h = hat(rng, False, 0.7)
                    add(buf, bar_start + st * S16, h, h, 0.12 * energy)

        # ---- Section transitions: riser into next block + impact on block start ----
        if bar_in_block == 7 and next_kind(block_idx) in ("DROP1", "DROP2", "DROP3", "DROP4", "B1", "B2", "B3", "B4"):
            rl, rr = riser(BAR * 1.0, rng, 0.6)
            add(buf, bar_start, rl, rr, 0.11)
        if bar_in_block == 0 and kind.startswith("DROP"):
            il, ir = impact(rng, 1.0)
            add(buf, bar_start, il, ir, 0.36)
        if bar_in_block == 0 and kind.startswith("B") and kind != "B1":
            il, ir = impact(rng, 0.7)
            add(buf, bar_start, il, ir, 0.22)

        bar += 1
        bar_in_block += 1
        if bar_in_block >= 8:
            bar_in_block = 0
            block_idx += 1

    # ---- Ping-pong delay for arp + lead (3 taps, feedback-ish) ----
    def echo(src: np.ndarray, delays_s: list[float], gains: list[float]) -> np.ndarray:
        out = src.copy()
        for d_s, g in zip(delays_s, gains):
            d = int(d_s * SR)
            if d <= 0 or d >= n:
                continue
            out[0, d:] += src[1, :n - d] * g
            out[1, d:] += src[0, :n - d] * g
        return out

    arp_fx = echo(arp_buf, [S16 * 3, S16 * 6, S16 * 9], [0.34, 0.2, 0.12])
    lead_fx = echo(lead_buf, [BEAT * 0.75, BEAT * 1.5, BEAT * 2.25], [0.3, 0.18, 0.1])
    mix = buf + arp_fx + lead_fx

    # Gentle high-shelf-ish air: add tiny delayed difference for width (noise-free).
    # Global fade in/out (0.6 s in, 2.2 s out) so the build can crossfade cleanly.
    fi = int(0.6 * SR)
    fo = int(2.4 * SR)
    mix[:, :fi] *= np.linspace(0.0, 1.0, fi, dtype=np.float32) ** 1.2
    mix[:, -fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32) ** 1.3

    # Soft saturation + peak normalization to -1.0 dBFS.
    peak = float(np.max(np.abs(mix)))
    if peak > 0:
        mix = mix / peak
    mix = np.tanh(mix * 2.2) / math.tanh(2.2)
    peak = float(np.max(np.abs(mix)))
    mix *= 0.84 / peak  # -1.5 dBFS sample peak; soft-clipped for loudness headroom
    return mix.astype(np.float32)


_NEXT_OVERRIDE: dict[int, str] = {}


def next_kind(block_idx: int) -> str:
    return BLOCKS[(block_idx + 1) % len(BLOCKS)]


def write_wav(path: str, stereo: np.ndarray) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    pcm = np.clip(stereo.T * 32767.0, -32768, 32767).astype("<i2")
    with wave.open(path, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())


def main() -> None:
    ap = argparse.ArgumentParser(description="Generate original tutorial music beds (48 kHz stereo WAV).")
    ap.add_argument("--out", default="C:/Windows/Temp/opencode/video-prod/tutorial/audio", help="output directory")
    ap.add_argument("--cuts", default="highlight,full", help="comma-separated cuts to render")
    ap.add_argument("--seed", type=int, default=20261221)
    ap.add_argument("--seconds", type=float, default=0.0, help="override duration (debug excerpt)")
    args = ap.parse_args()
    meta = {}
    for i, cut in enumerate([c.strip() for c in args.cuts.split(",") if c.strip()]):
        dur = args.seconds or CUT_SECONDS[cut]
        t0 = time.time()
        mix = render(dur, args.seed + i * 101)
        path = os.path.join(args.out, f"music-{cut}.wav")
        write_wav(path, mix)
        meta[cut] = {"file": path, "seconds": round(dur, 3), "bytes": os.path.getsize(path), "renderSeconds": round(time.time() - t0, 1)}
        print(f"[music] {cut}: {dur:.1f}s -> {path} ({os.path.getsize(path) / 1e6:.1f} MB) in {time.time() - t0:.1f}s", flush=True)
    with open(os.path.join(args.out, "music-meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)


if __name__ == "__main__":
    main()
