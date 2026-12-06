import { describe, expect, it } from 'vitest';
import { RecordingClock, MAX_RECORDING_MS } from '../../src/lib/audio';

function clockAt(start = 1_000) {
  let value = start;
  const clock = new RecordingClock(() => value);
  return {
    clock,
    advance(ms: number) {
      value += ms;
    },
    set(ms: number) {
      value = ms;
    },
  };
}

describe('RecordingClock', () => {
  it('measures monotonic elapsed time from start', () => {
    const { clock, advance } = clockAt();
    clock.start();
    expect(clock.elapsedMs()).toBe(0);
    advance(1_250);
    expect(clock.elapsedMs()).toBe(1_250);
    expect(clock.active).toBe(true);
  });

  it('freezes while paused and excludes the paused interval on resume', () => {
    const { clock, advance } = clockAt();
    clock.start();
    advance(1_500);
    clock.pause();
    advance(9_000);
    expect(clock.elapsedMs()).toBe(1_500);
    expect(clock.paused).toBe(true);
    clock.resume();
    advance(500);
    expect(clock.elapsedMs()).toBe(2_000);
    expect(clock.paused).toBe(false);
  });

  it('freezes permanently after stop', () => {
    const { clock, advance } = clockAt();
    clock.start();
    advance(4_000);
    clock.stop();
    advance(60_000);
    expect(clock.elapsedMs()).toBe(4_000);
    expect(clock.active).toBe(false);
    // A second stop must not move the recorded duration.
    clock.stop();
    expect(clock.elapsedMs()).toBe(4_000);
  });

  it('never returns a negative duration when the clock steps backwards', () => {
    const { clock, set } = clockAt();
    clock.start();
    set(500);
    expect(clock.elapsedMs()).toBe(0);
    set(-50_000);
    expect(clock.elapsedMs()).toBe(0);
  });

  it('resets cleanly for the next take', () => {
    const { clock, advance } = clockAt();
    clock.start();
    advance(12_000);
    clock.stop();
    clock.reset();
    expect(clock.elapsedMs()).toBe(0);
    expect(clock.active).toBe(false);
    clock.start();
    advance(300);
    expect(clock.elapsedMs()).toBe(300);
  });

  it('ignores pause/resume when no take is running or paused', () => {
    const { clock, advance } = clockAt();
    clock.pause();
    clock.resume();
    expect(clock.elapsedMs()).toBe(0);
    clock.start();
    advance(100);
    clock.resume(); // not paused
    expect(clock.elapsedMs()).toBe(100);
  });

  it('reports elapsed time past the 60 second ceiling so the recorder can stop', () => {
    const { clock, advance } = clockAt();
    clock.start();
    advance(MAX_RECORDING_MS + 250);
    expect(clock.elapsedMs()).toBeGreaterThan(MAX_RECORDING_MS);
  });
});
