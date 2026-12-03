interface MinimalAudioContext {
  state: string;
  currentTime: number;
  destination: AudioDestinationNode;
  resume?: () => Promise<void>;
  createOscillator: () => OscillatorNode;
  createGain: () => GainNode;
}

type AudioCtxConstructor = new () => MinimalAudioContext;

function getAudioConstructor(): AudioCtxConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: AudioCtxConstructor;
    webkitAudioContext?: AudioCtxConstructor;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

let sharedAudioCtx: MinimalAudioContext | null = null;

export function unlockKdsAudio(): void {
  const Ctor = getAudioConstructor();
  if (!Ctor) return;
  try {
    if (!sharedAudioCtx) {
      sharedAudioCtx = new Ctor();
    }
    if (sharedAudioCtx.state === 'suspended' && sharedAudioCtx.resume) {
      void sharedAudioCtx.resume();
    }
  } catch {
    // Ignore audio context restrictions in headless/restricted environments
  }
}

export function playKdsOrderChime(enabled: boolean): void {
  if (!enabled) return;
  const Ctor = getAudioConstructor();
  if (!Ctor) return;

  try {
    if (!sharedAudioCtx) {
      sharedAudioCtx = new Ctor();
    }
    const ctx = sharedAudioCtx;
    if (ctx.state === 'suspended' && ctx.resume) {
      void ctx.resume();
    }

    const now = ctx.currentTime;
    const tones = [
      { freq: 880, start: 0, dur: 0.14 },
      { freq: 1174.66, start: 0.15, dur: 0.22 },
    ];

    for (const tone of tones) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(tone.freq, now + tone.start);
      gain.gain.setValueAtTime(0.001, now + tone.start);
      gain.gain.exponentialRampToValueAtTime(0.18, now + tone.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + tone.start + tone.dur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + tone.start);
      osc.stop(now + tone.start + tone.dur);
    }
  } catch {
    // Graceful no-op when audio playback is blocked
  }
}
