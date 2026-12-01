let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const WinAudio =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!WinAudio) return null;
  if (!audioCtx || audioCtx.state === 'closed') {
    audioCtx = new WinAudio();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => undefined);
  }
  return audioCtx;
}

/**
 * Plays a lightweight synthesized Web Audio feedback chime for gate recognition
 * (`accepted`: crisp two-note tick-ding; `denied`: soft brief alert tone).
 */
export function playGateChime(kind: 'accepted' | 'denied'): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (kind === 'accepted') {
      const notes = [
        { freq: 880, start: 0, dur: 0.075 },
        { freq: 1318.5, start: 0.08, dur: 0.14 },
      ];
      for (const n of notes) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(n.freq, now + n.start);
        gain.gain.setValueAtTime(0.001, now + n.start);
        gain.gain.exponentialRampToValueAtTime(0.14, now + n.start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, now + n.start + n.dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + n.start);
        osc.stop(now + n.start + n.dur + 0.01);
      }
      return;
    }

    const notes = [
      { freq: 280, start: 0, dur: 0.11 },
      { freq: 210, start: 0.12, dur: 0.16 },
    ];
    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(n.freq, now + n.start);
      gain.gain.setValueAtTime(0.001, now + n.start);
      gain.gain.exponentialRampToValueAtTime(0.13, now + n.start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + n.start + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.start);
      osc.stop(now + n.start + n.dur + 0.01);
    }
  } catch {
    // Audio playback may be muted or blocked in automated environments; never fail recognition flow.
  }
}
