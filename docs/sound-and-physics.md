# Sound Engine & Curl Physics Guide

## 1. Web Audio Synthesizer (`AudioController`)

`AudioController` (`packages/core/src/audio/AudioController.ts`) operates out of the box with **zero external `.mp3`/`.wav` assets**:

- **Mobile autoplay compliance:** `AudioContext` is lazily created and resumed only on the first `pointerdown` or `keydown` gesture.
- **Procedural foley synthesis:** Uses a precomputed pink-weighted noise buffer routed through dynamic `BiquadFilterNode` sweeps and `GainNode` envelopes:
  - `playPageFlip()`: bandpass sweep (`920 Hz -> 2400 Hz -> 740 Hz`) triggered on interior page flips.
  - `playPageSettle()`: low-passed (`320 Hz`) soft paper thump triggered on `flipEnd`.
  - `playHardcoverOpen()` / `playHardcoverClose()`: heavier low-frequency resonance combined with paper rustle when opening/closing hardcover boards.
  - `modulateDragRustle(velocity)`: rate-limited micro-rustles driven by interactive pointer drag speed.
  - `playBookmark()`: silk-bandpass swipe sound.

### Custom Branded Sound Packs & Runtime Controls

```ts
const book = new PaivaBook(container, {
  source,
  sound: {
    enabled: true,
    volume: 0.7,
    pack: {
      pageFlip: '/audio/crisp-parchment.mp3', // or pre-decoded AudioBuffer
      hardcoverOpen: '/audio/leather-open.mp3',
    },
  },
});

// Update at runtime:
book.setSound({ volume: 0.4, muted: false });
```

If any custom audio URL fails to fetch or decode, `AudioController` falls back silently to procedural Web Audio synthesis.

The sound control can turn sound back on after a reader starts with `enabled: false`. It preserves the configured volume. A host that needs to keep the reader silent can omit the sound button from a custom toolbar.

---

## 2. Physics Configuration (`physics`)

Tune tactile page feel per publication type:

| Option | Default | Effect |
| :--- | :--- | :--- |
| `paperStiffness` | `0.45` | `0` = ultra-flexible magazine gloss; `1` = crisp heavy cardstock |
| `damping` | `0.84` | Spring damping ratio $\zeta$ (`0.75` bouncy, `1.0` critically damped) |
| `springFrequency` | `11.5` | Spring natural frequency $\omega_n$ (higher = snappier settle) |
| `gravitySag` | `0.2` | Mid-air page sag scaled by `(1 - paperStiffness)` |
| `flickVelocityThreshold` | `1.4` | Normalized flick speed (`progress/sec`) required to commit a turn early |
| `maxConcurrentFlips` | `5` | Sheet mesh pool size for rapid multi-page fanning |
| `flipDurationMs` | `650` | Duration hint for programmatic transitions |

### Presets by publication type

The demos pass these values to `physics` on all screen sizes. A higher spring frequency brings the page down sooner.

| Preset | Stiffness | Gravity sag | Spring frequency | Damping |
| --- | ---: | ---: | ---: | ---: |
| Atelier Luxury | 0.68 | 0.10 | 11 | 0.88 |
| Nordic Minimal | 0.48 | 0.18 | 13 | 0.84 |
| Glossy Magazine | 0.25 | 0.30 | 16 | 0.81 |
| Enterprise DRM | 0.39 | 0.22 | 15 | 0.87 |

Hard boards pivot as a single piece. The magazine cover bends less than its inner leaves. The renderer uses short spring steps to keep the release timing consistent across refresh rates.

### Turning by hand

Single-page mode uses the visible half of the turn. Pull a sheet toward the spine to advance, or draw the previous one out from the spine. Both directions use the same halfway threshold. `flipProgress.progress` describes travel from 0 to 1, while `curlAngle` tracks the physical angle in radians.

The outer third of each page is the grab area. Desktop hover lifts the corner slightly. A held drag loses its flick velocity after 90 ms, so the final position determines whether the page lands or springs back. A cancelled pointer or the start of a pinch returns the sheet to its original side.

Single taps on a page edge wait 280 ms when double-tap zoom is enabled. Set `interaction.doubleTapZoom` to `false` for immediate edge taps. Reading direction mirrors the turn and the keyboard arrows. Reduced motion keeps taps, swipes and keyboard navigation available and replaces the curl with a short crossfade.
