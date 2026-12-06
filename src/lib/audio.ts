export interface RecorderState {
  status: 'idle' | 'recording' | 'paused' | 'stopped';
  durationMs: number;
  peaks: number[];
  blob: Blob | null;
  url: string | null;
  error: string | null;
}

type Listener = (state: RecorderState) => void;

/**
 * Explicit, foreground-only voice capture. Nothing is recorded until
 * `start()` is called from a user gesture, and the microphone is released
 * the moment the recording is stopped or discarded.
 */
export class VoiceRecorder {
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private context: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private raf = 0;
  private startedAt = 0;
  private pausedTotal = 0;
  private pausedAt = 0;
  private peaks: number[] = [];
  private state: RecorderState = {
    status: 'idle',
    durationMs: 0,
    peaks: [],
    blob: null,
    url: null,
    error: null,
  };
  private listener: Listener | null = null;

  subscribe(listener: Listener): () => void {
    this.listener = listener;
    listener(this.state);
    return () => {
      if (this.listener === listener) this.listener = null;
    };
  }

  private emit(patch: Partial<RecorderState>): void {
    this.state = { ...this.state, ...patch };
    this.listener?.(this.state);
  }

  private elapsed(): number {
    if (!this.startedAt) return 0;
    const pause = this.pausedAt ? Date.now() - this.pausedAt : 0;
    return Date.now() - this.startedAt - this.pausedTotal - pause;
  }

  async start(): Promise<void> {
    if (this.state.status === 'recording' || this.state.status === 'paused') return;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch {
      this.emit({ error: 'microphone' });
      return;
    }
    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((type) =>
      typeof MediaRecorder !== 'undefined' ? MediaRecorder.isTypeSupported(type) : false,
    );
    this.chunks = [];
    this.peaks = [];
    this.pausedTotal = 0;
    this.pausedAt = 0;
    this.recorder = new MediaRecorder(this.stream, mime ? { mimeType: mime } : undefined);
    this.recorder.ondataavailable = (event) => {
      if (event.data.size > 0) this.chunks.push(event.data);
    };
    this.recorder.onstop = () => this.finalize();
    this.startedAt = Date.now();
    this.recorder.start(200);
    this.setupAnalyser();
    this.emit({ status: 'recording', error: null, durationMs: 0, peaks: [], blob: null, url: null });
  }

  private setupAnalyser(): void {
    if (!this.stream) return;
    try {
      const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.context = new Context();
      const source = this.context.createMediaStreamSource(this.stream);
      this.analyser = this.context.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.smoothingTimeConstant = 0.7;
      source.connect(this.analyser);
    } catch {
      this.analyser = null;
    }
    const data = new Uint8Array(this.analyser?.frequencyBinCount ?? 128);
    let lastSample = 0;
    const tick = () => {
      if (!this.analyser) return;
      this.analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const value = (data[i] - 128) / 128;
        sum += value * value;
      }
      const rms = Math.sqrt(sum / data.length);
      const now = Date.now();
      if (now - lastSample > 70) {
        lastSample = now;
        this.peaks.push(Math.min(1, rms * 3.4));
        if (this.peaks.length > 96) this.peaks.shift();
      }
      this.emit({
        durationMs: this.elapsed(),
        peaks: [...this.peaks],
      });
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  pause(): void {
    if (this.recorder?.state === 'recording') {
      this.recorder.pause();
      this.pausedAt = Date.now();
      this.emit({ status: 'paused', durationMs: this.elapsed() });
    }
  }

  resume(): void {
    if (this.recorder?.state === 'paused') {
      this.recorder.resume();
      if (this.pausedAt) this.pausedTotal += Date.now() - this.pausedAt;
      this.pausedAt = 0;
      this.emit({ status: 'recording' });
    }
  }

  stop(): void {
    if (this.recorder && this.recorder.state !== 'inactive') {
      this.recorder.stop();
    }
    this.emit({ status: 'stopped', durationMs: this.elapsed() });
  }

  private finalize(): void {
    const type = this.recorder?.mimeType || 'audio/webm';
    const blob = new Blob(this.chunks, { type });
    const url = URL.createObjectURL(blob);
    this.teardownStream();
    this.emit({ status: 'stopped', blob, url, durationMs: this.elapsed(), peaks: [...this.peaks] });
  }

  private teardownStream(): void {
    cancelAnimationFrame(this.raf);
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    void this.context?.close().catch(() => undefined);
    this.context = null;
    this.analyser = null;
  }

  discard(): void {
    if (this.recorder && this.recorder.state !== 'inactive') {
      this.recorder.onstop = null;
      this.recorder.stop();
    }
    this.teardownStream();
    if (this.state.url) URL.revokeObjectURL(this.state.url);
    this.recorder = null;
    this.startedAt = 0;
    this.pausedAt = 0;
    this.pausedTotal = 0;
    this.chunks = [];
    this.peaks = [];
    this.emit({
      status: 'idle',
      durationMs: 0,
      peaks: [],
      blob: null,
      url: null,
      error: null,
    });
  }

  get value(): RecorderState {
    return this.state;
  }
}

/** Renders a stable, symmetric waveform from peak samples. */
export function normalizePeaks(peaks: number[], bars = 28): number[] {
  if (!peaks.length) return Array.from({ length: bars }, (_, i) => 0.18 + 0.1 * Math.sin(i));
  const out: number[] = [];
  const bucket = peaks.length / bars;
  for (let i = 0; i < bars; i++) {
    const start = Math.floor(i * bucket);
    const end = Math.max(start + 1, Math.floor((i + 1) * bucket));
    let max = 0;
    for (let j = start; j < end; j++) max = Math.max(max, peaks[j] ?? 0);
    out.push(Math.max(0.12, Math.min(1, max)));
  }
  return out;
}
