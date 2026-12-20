import { useCallback, useEffect, useRef } from 'react';

export type SoundKind = 'command' | 'error' | 'alert' | 'combat' | 'victory' | 'defeat' | 'draw';

function tone(
  ctx: AudioContext,
  frequency: number,
  startOffset: number,
  duration: number,
  options: { type?: OscillatorType; gain?: number; endFrequency?: number } = {},
) {
  const { type = 'sine', gain = 0.04, endFrequency } = options;
  const start = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, start);
  if (endFrequency) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), start + duration);
  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.exponentialRampToValueAtTime(gain, start + 0.018);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(amp);
  amp.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.04);
}

function noise(ctx: AudioContext, duration: number, gain: number) {
  const length = Math.floor(ctx.sampleRate * duration);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2;
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 420;
  const amp = ctx.createGain();
  amp.gain.value = gain;
  source.connect(filter);
  filter.connect(amp);
  amp.connect(ctx.destination);
  source.start();
}

/**
 * Tiny procedural UI soundscape: no audio assets, no network.
 * The AudioContext is created lazily on the first user gesture.
 */
export function useSound(muted: boolean) {
  const ctxRef = useRef<AudioContext | null>(null);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  const unlock = useCallback(() => {
    try {
      if (!ctxRef.current) {
        const AudioCtor =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtor) return;
        ctxRef.current = new AudioCtor();
      }
      if (ctxRef.current.state === 'suspended') {
        void ctxRef.current.resume().catch(() => undefined);
      }
    } catch {
      // Audio is optional; ignore failures.
    }
  }, []);

  useEffect(() => {
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [unlock]);

  const play = useCallback((kind: SoundKind) => {
    if (mutedRef.current) return;
    const ctx = ctxRef.current;
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
    try {
      switch (kind) {
        case 'command':
          tone(ctx, 660, 0, 0.07, { type: 'triangle', gain: 0.035 });
          tone(ctx, 880, 0.07, 0.09, { type: 'triangle', gain: 0.035 });
          break;
        case 'error':
          tone(ctx, 200, 0, 0.11, { type: 'sawtooth', gain: 0.025, endFrequency: 130 });
          break;
        case 'alert':
          tone(ctx, 740, 0, 0.08, { type: 'triangle', gain: 0.04 });
          tone(ctx, 740, 0.14, 0.1, { type: 'triangle', gain: 0.035 });
          break;
        case 'combat':
          noise(ctx, 0.16, 0.055);
          tone(ctx, 88, 0, 0.16, { type: 'sine', gain: 0.05, endFrequency: 46 });
          break;
        case 'victory':
          tone(ctx, 523.25, 0, 0.16, { type: 'triangle', gain: 0.045 });
          tone(ctx, 659.25, 0.12, 0.16, { type: 'triangle', gain: 0.045 });
          tone(ctx, 783.99, 0.24, 0.18, { type: 'triangle', gain: 0.045 });
          tone(ctx, 1046.5, 0.39, 0.32, { type: 'triangle', gain: 0.05 });
          break;
        case 'defeat':
          tone(ctx, 392, 0, 0.18, { type: 'triangle', gain: 0.04 });
          tone(ctx, 329.63, 0.14, 0.2, { type: 'triangle', gain: 0.04 });
          tone(ctx, 261.63, 0.3, 0.34, { type: 'triangle', gain: 0.04 });
          break;
        case 'draw':
          tone(ctx, 440, 0, 0.18, { type: 'triangle', gain: 0.035 });
          tone(ctx, 440, 0.2, 0.25, { type: 'triangle', gain: 0.03 });
          break;
      }
    } catch {
      // ignore audio failures
    }
  }, []);

  return { play, unlock };
}
