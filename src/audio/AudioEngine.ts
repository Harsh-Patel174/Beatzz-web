import type { EqualizerSettings } from '../types/music.ts';

export const EQ_PRESETS: Record<string, { bands: number[]; bassBoost: number; compressor: boolean }> = {
  Flat: { bands: [0, 0, 0, 0, 0], bassBoost: 0, compressor: false },
  'Bass Boost': { bands: [5, 3, 0, 1, 2], bassBoost: 6, compressor: true },
  'Vocal Clarity': { bands: [-2, -1, 3.5, 4, 2], bassBoost: 0, compressor: true },
  Electronic: { bands: [4.5, 2, -1, 2.5, 4.5], bassBoost: 4, compressor: true },
  Acoustic: { bands: [2, 1.5, 1, 2, 2.5], bassBoost: 1, compressor: false },
  'Late Night': { bands: [2, 1, 0, -1, -2], bassBoost: 2, compressor: true },
};

export class AudioEngine {
  private audio: HTMLAudioElement;
  private ctx: AudioContext | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private bassNode: BiquadFilterNode | null = null;
  private eqNodes: BiquadFilterNode[] = [];
  private compressorNode: DynamicsCompressorNode | null = null;
  private gainNode: GainNode | null = null;
  private activeObjectUrl: string | null = null;
  private currentEq: EqualizerSettings;
  private loadSeq = 0;

  constructor(initialEq: EqualizerSettings, initialVolume = 0.9) {
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.audio.crossOrigin = 'anonymous';
    this.audio.volume = Math.max(0, Math.min(1, initialVolume));
    this.currentEq = initialEq;
  }

  private ensureWebAudioGraph() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      const src = ctx.createMediaElementSource(this.audio);

      const bass = ctx.createBiquadFilter();
      bass.type = 'lowshelf';
      bass.frequency.value = 85;
      bass.gain.value = 0;

      const bands = this.currentEq.bands.map((b, idx) => {
        const filter = ctx.createBiquadFilter();
        filter.type =
          idx === 0 ? 'lowshelf' : idx === this.currentEq.bands.length - 1 ? 'highshelf' : 'peaking';
        filter.frequency.value = b.frequency;
        filter.Q.value = 1.1;
        filter.gain.value = 0;
        return filter;
      });

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.knee.value = 24;
      comp.ratio.value = 1;
      comp.attack.value = 0.005;
      comp.release.value = 0.25;

      const gain = ctx.createGain();
      gain.gain.value = 1;

      // Connect chain: src -> bass -> eqBands... -> comp -> gain -> destination
      let prev: AudioNode = src;
      prev.connect(bass);
      prev = bass;
      for (const band of bands) {
        prev.connect(band);
        prev = band;
      }
      prev.connect(comp);
      comp.connect(gain);
      gain.connect(ctx.destination);

      this.ctx = ctx;
      this.sourceNode = src;
      this.bassNode = bass;
      this.eqNodes = bands;
      this.compressorNode = comp;
      this.gainNode = gain;

      this.applyEqualizer(this.currentEq);
    } catch {
      // Fallback to native HTMLAudioElement output if Web Audio fails
    }
  }

  applyEqualizer(settings: EqualizerSettings) {
    this.currentEq = settings;
    if (!this.ctx || !this.bassNode || !this.compressorNode || !this.gainNode) return;

    const now = this.ctx.currentTime;
    if (!settings.enabled) {
      this.bassNode.gain.setTargetAtTime(0, now, 0.02);
      this.eqNodes.forEach((node) => node.gain.setTargetAtTime(0, now, 0.02));
      this.compressorNode.ratio.setTargetAtTime(1, now, 0.02);
      this.gainNode.gain.setTargetAtTime(1, now, 0.02);
      return;
    }

    this.bassNode.gain.setTargetAtTime(settings.bassBoost, now, 0.02);
    settings.bands.forEach((band, idx) => {
      const node = this.eqNodes[idx];
      if (node) {
        node.gain.setTargetAtTime(band.gainDb, now, 0.02);
      }
    });
    if (settings.loudnessCompressor) {
      this.compressorNode.threshold.setTargetAtTime(-20, now, 0.02);
      this.compressorNode.ratio.setTargetAtTime(4.5, now, 0.02);
      this.gainNode.gain.setTargetAtTime(1.18, now, 0.02);
    } else {
      this.compressorNode.ratio.setTargetAtTime(1, now, 0.02);
      this.gainNode.gain.setTargetAtTime(1, now, 0.02);
    }
  }

  getElement(): HTMLAudioElement {
    return this.audio;
  }

  async loadAndPlay(url: string, useProxyForRemote = true): Promise<void> {
    const seq = ++this.loadSeq;

    if (this.activeObjectUrl && this.activeObjectUrl !== url) {
      URL.revokeObjectURL(this.activeObjectUrl);
      this.activeObjectUrl = null;
    }
    if (url.startsWith('blob:')) {
      this.activeObjectUrl = url;
    }

    const isRemoteHttp = /^https?:\/\//i.test(url);
    const finalSrc =
      isRemoteHttp && useProxyForRemote
        ? `/api/audio-proxy?url=${encodeURIComponent(url)}`
        : url;

    if (useProxyForRemote || url.startsWith('blob:') || url.startsWith('/')) {
      this.audio.crossOrigin = 'anonymous';
      this.ensureWebAudioGraph();
    } else {
      // Direct fallback without CORS attribute if proxy failed
      this.audio.removeAttribute('crossorigin');
    }

    // Resume AudioContext before assigning src so there is no async gap before play()
    if (this.ctx?.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
    }
    if (seq !== this.loadSeq) return;

    this.audio.pause();
    this.audio.src = finalSrc;

    try {
      await this.audio.play();
    } catch (err) {
      // Ignore AbortError when a newer loadAndPlay superseded this one
      if (
        seq !== this.loadSeq ||
        (err instanceof DOMException && err.name === 'AbortError')
      ) {
        return;
      }
      throw err;
    }
  }

  async play(): Promise<void> {
    if (this.ctx?.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
    }
    await this.audio.play();
  }

  pause(): void {
    this.audio.pause();
  }

  seek(seconds: number): void {
    if (!Number.isFinite(seconds)) return;
    const clamped = Math.max(0, Math.min(this.audio.duration || seconds, seconds));
    this.audio.currentTime = clamped;
  }

  setVolume(volume: number): void {
    this.audio.volume = Math.max(0, Math.min(1, volume));
  }

  destroy(): void {
    this.audio.pause();
    this.audio.src = '';
    if (this.activeObjectUrl) {
      URL.revokeObjectURL(this.activeObjectUrl);
      this.activeObjectUrl = null;
    }
    if (this.sourceNode) {
      this.sourceNode.disconnect();
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
    }
  }
}
