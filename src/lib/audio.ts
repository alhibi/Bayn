/**
 * Voice capture is foreground-only and safety-first.
 *
 * The recording duration and the 60-second ceiling are owned by a monotonic
 * clock, never by the waveform analyser. A missing AudioContext, a failed
 * analyser or a device that cannot render a waveform must not be able to keep
 * the microphone open or defeat the limit.
 */

export const MAX_RECORDING_MS = 60_000;

export type RecorderError = 'microphone' | 'recorder' | 'limit' | null;

export interface RecorderState {
  status: 'idle' | 'recording' | 'paused' | 'stopped';
  durationMs: number;
  peaks: number[];
  blob: Blob | null;
  url: string | null;
  error: RecorderError;
}

export const EMPTY_RECORDER_STATE: RecorderState = {
  status: 'idle',
  durationMs: 0,
  peaks: [],
  blob: null,
  url: null,
  error: null,
};

type Listener = (state: RecorderState) => void;

/**
 * A pause-aware stopwatch over a monotonic source. It deliberately does not
 * use Date.now(): wall-clock changes, timezone shifts and NTP corrections must
 * never move a recording duration. Negative deltas clamp to zero.
 */
export class RecordingClock {
  private startedAt: number | null = null;
  private pausedAt: number | null = null;
  private pausedTotal = 0;
  private stoppedElapsed: number | null = null;

  constructor(private readonly now: () => number = () => performance.now()) {}

  start(at = this.now()): void {
    this.startedAt = at;
    this.pausedAt = null;
    this.pausedTotal = 0;
    this.stoppedElapsed = null;
  }

  pause(at = this.now()): void {
    if (this.startedAt === null || this.stoppedElapsed !== null || this.pausedAt !== null) return;
    this.pausedAt = at;
  }

  resume(at = this.now()): void {
    if (this.pausedAt === null || this.stoppedElapsed !== null) return;
    this.pausedTotal += Math.max(0, at - this.pausedAt);
    this.pausedAt = null;
  }

  stop(at = this.now()): void {
    if (this.startedAt === null || this.stoppedElapsed !== null) return;
    this.stoppedElapsed = this.elapsedMs(at);
    this.pausedAt = null;
  }

  elapsedMs(at = this.now()): number {
    if (this.startedAt === null) return 0;
    if (this.stoppedElapsed !== null) return this.stoppedElapsed;
    const end = this.pausedAt ?? at;
    const value = end - this.startedAt - this.pausedTotal;
    if (!Number.isFinite(value)) return 0;
    // A sane upper bound also protects against a suspended monotonic clock
    // restarting from an unrelated origin on an exotic platform.
    return Math.max(0, Math.min(value, 24 * 60 * 60 * 1000));
  }

  /** True from start() until stop()/reset(). */
  get active(): boolean {
    return this.startedAt !== null && this.stoppedElapsed === null;
  }

  get paused(): boolean {
    return this.pausedAt !== null;
  }

  reset(): void {
    this.startedAt = null;
    this.pausedAt = null;
    this.pausedTotal = 0;
    this.stoppedElapsed = null;
  }
}

function supportedMime(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  return (
    ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((type) =>
      MediaRecorder.isTypeSupported(type),
    ) ?? null
  );
}

export class VoiceRecorder {
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private context: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private raf = 0;
  private tickTimer: number | null = null;
  private clock = new RecordingClock();
  private peaks: number[] = [];
  private state: RecorderState = { ...EMPTY_RECORDER_STATE };
  private listener: Listener | null = null;
  /** Every async completion checks this token; stale work can never surface. */
  private generation = 0;
  private stopping = false;
  private mime = '';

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

  async start(): Promise<void> {
    if (this.state.status === 'recording' || this.state.status === 'paused') return;
    this.discard();

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      this.emit({ error: 'recorder' });
      return;
    }

    const generation = ++this.generation;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch {
      if (generation === this.generation) this.emit({ error: 'microphone' });
      return;
    }

    // The panel may have closed while the permission prompt was open.
    if (generation !== this.generation) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }

    this.stream = stream;
    this.chunks = [];
    this.peaks = [];
    this.stopping = false;
    const mime = supportedMime();
    this.mime = mime ?? '';

    try {
      const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      this.recorder = recorder;
      recorder.ondataavailable = (event) => {
        if (generation !== this.generation) return;
        if (event.data.size > 0) this.chunks.push(event.data);
      };
      recorder.onstop = () => this.finalize(generation);
      recorder.onerror = () => {
        if (generation !== this.generation) return;
        this.abort('recorder');
      };
      recorder.start(200);
    } catch {
      // Permission was granted, so the stream is live: release it before the
      // UI is told anything.
      this.abort('recorder');
      return;
    }

    this.clock.start();
    this.startTicker(generation);
    this.setupAnalyser(generation);
    this.emit({
      status: 'recording',
      error: null,
      durationMs: 0,
      peaks: [],
      blob: null,
      url: null,
    });
  }

  /**
   * A single interval owns state emission and the duration ceiling. The
   * waveform, when available, only fills `peaks`; it never advances time.
   */
  private startTicker(generation: number): void {
    this.clearTicker();
    this.tickTimer = window.setInterval(() => {
      if (generation !== this.generation) return;
      if (this.state.status !== 'recording' && this.state.status !== 'paused') return;
      const duration = this.clock.elapsedMs();
      if (duration >= MAX_RECORDING_MS) {
        this.emit({ durationMs: MAX_RECORDING_MS });
        this.stopInternal(true);
        return;
      }
      this.emit({ durationMs: duration, peaks: [...this.peaks] });
    }, 200);
  }

  private clearTicker(): void {
    if (this.tickTimer !== null) {
      window.clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  private setupAnalyser(generation: number): void {
    if (!this.stream) return;
    try {
      const Context =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Context) return;
      const context = new Context();
      this.context = context;
      void context.resume().catch(() => undefined);
      const source = context.createMediaStreamSource(this.stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.7;
      source.connect(analyser);
      this.analyser = analyser;
    } catch {
      // Decoration only. The clock keeps running.
      this.analyser = null;
      return;
    }

    const data = new Uint8Array(this.analyser?.frequencyBinCount ?? 128);
    let lastSample = 0;
    const tick = () => {
      if (generation !== this.generation) return;
      const analyser = this.analyser;
      if (!analyser) {
        this.raf = 0;
        return;
      }
      if (this.state.status === 'recording') {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const value = (data[i] - 128) / 128;
          sum += value * value;
        }
        const rms = Math.sqrt(sum / data.length);
        const now = performance.now();
        if (now - lastSample > 70) {
          lastSample = now;
          this.peaks.push(Math.min(1, rms * 3.4));
          if (this.peaks.length > 96) this.peaks.shift();
        }
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  pause(): void {
    if (this.recorder?.state === 'recording' && !this.stopping) {
      this.recorder.pause();
      this.clock.pause();
      this.emit({ status: 'paused', durationMs: this.clock.elapsedMs() });
    }
  }

  resume(): void {
    if (this.recorder?.state === 'paused' && !this.stopping) {
      this.recorder.resume();
      this.clock.resume();
      this.emit({ status: 'recording', durationMs: this.clock.elapsedMs() });
    }
  }

  /** Idempotent. Time stops immediately; the take is finalized by `onstop`. */
  stop(): void {
    this.stopInternal(false);
  }

  private stopInternal(limitReached: boolean): void {
    if (this.stopping) return;
    if (!this.recorder || this.recorder.state === 'inactive') return;
    this.stopping = true;
    this.clock.stop();
    const durationMs = Math.min(MAX_RECORDING_MS, this.clock.elapsedMs());
    this.emit({
      status: 'stopped',
      durationMs,
      error: limitReached ? 'limit' : this.state.error,
    });
    try {
      this.recorder.stop();
    } catch {
      this.finalize(this.generation);
    }
  }

  private finalize(generation: number): void {
    if (generation !== this.generation) return;
    if (!this.recorder) return;
    this.clock.stop();
    const mime = this.recorder.mimeType || this.mime || 'audio/webm';
    const durationMs = Math.min(MAX_RECORDING_MS, this.clock.elapsedMs());
    const blob = new Blob(this.chunks, { type: mime });
    this.recorder = null;
    this.stopping = false;
    this.teardownStream();

    if (blob.size === 0) {
      this.emit({
        status: 'stopped',
        blob: null,
        url: null,
        durationMs,
        peaks: [...this.peaks],
        error: this.state.error ?? 'recorder',
      });
      return;
    }
    const url = URL.createObjectURL(blob);
    this.emit({
      status: 'stopped',
      blob,
      url,
      durationMs,
      peaks: [...this.peaks],
      error: this.state.error,
    });
  }

  /** Release every hardware and audio resource. Idempotent. */
  private teardownStream(): void {
    this.clearTicker();
    if (this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
    this.analyser = null;
    if (this.context) {
      void this.context.close().catch(() => undefined);
      this.context = null;
    }
  }

  /** Internal hard failure: silence callbacks, then tear everything down. */
  private abort(error: Exclude<RecorderError, 'limit'>): void {
    this.generation += 1;
    this.clearTicker();
    const recorder = this.recorder;
    this.recorder = null;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          /* already stopped */
        }
      }
    }
    this.teardownStream();
    this.stopping = false;
    this.emit({
      status: 'idle',
      durationMs: 0,
      peaks: [],
      blob: null,
      url: null,
      error,
    });
  }

  /**
   * Cancel the take and return to idle. Tracks stop before this method
   * returns; no late onstop can resurrect the discarded recording.
   */
  discard(): void {
    this.generation += 1;
    this.clearTicker();
    const recorder = this.recorder;
    this.recorder = null;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          /* already stopped */
        }
      }
    }
    this.teardownStream();
    if (this.state.url) URL.revokeObjectURL(this.state.url);
    this.clock.reset();
    this.chunks = [];
    this.peaks = [];
    this.stopping = false;
    this.mime = '';
    this.emit({ ...EMPTY_RECORDER_STATE, peaks: [] });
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
