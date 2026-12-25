# TruePitch — Voice & Instrument Tuner

Sing or pluck a string — TruePitch listens through your microphone, measures the
real frequency with time-domain autocorrelation DSP, and shows the note, Hz and
cents sharp/flat on a tuning dial.

- Live microphone pitch detection (volume gate, smoothing, stability meter)
- Demo tone fed through the same detector (no mic permission needed to try)
- Guitar string references E2–E4, adjustable concert pitch A4 415–466 Hz
- "Hold the note" practice challenge with score/streak
- Reference piano C4–C5 (tap or keyboard), synthesised tones, zero audio files
- Session log: readings, % in tune, notes found, best lock — saved in localStorage
- Audio never leaves the tab; nothing is recorded or uploaded

Vanilla HTML/CSS/JS + GSAP. Built by Siddhesh Mahadik.
Live: https://siddhesh3586.github.io/truepitch-tuner/
