import { describe, expect, it } from 'vitest';
import { parseByteRange } from '../../worker/byte-range';

describe('parseByteRange', () => {
  const size = 1000;

  it('serves the whole object when no range is requested', () => {
    expect(parseByteRange(null, size)).toBeNull();
    expect(parseByteRange('', size)).toBeNull();
  });

  it('parses a normal inclusive range', () => {
    expect(parseByteRange('bytes=0-499', size)).toEqual({ start: 0, end: 499 });
    expect(parseByteRange('bytes=500-999', size)).toEqual({ start: 500, end: 999 });
    expect(parseByteRange('Bytes = 10 - 20', size)).toEqual({ start: 10, end: 20 });
  });

  it('clamps an end beyond the object instead of failing', () => {
    expect(parseByteRange('bytes=900-5000', size)).toEqual({ start: 900, end: 999 });
  });

  it('parses an open-ended range through the final byte', () => {
    expect(parseByteRange('bytes=900-', size)).toEqual({ start: 900, end: 999 });
    expect(parseByteRange('bytes=0-', size)).toEqual({ start: 0, end: 999 });
  });

  it('treats a suffix range as the LAST N bytes', () => {
    expect(parseByteRange('bytes=-500', size)).toEqual({ start: 500, end: 999 });
    expect(parseByteRange('bytes=-1', size)).toEqual({ start: 999, end: 999 });
    expect(parseByteRange('bytes=-5000', size)).toEqual({ start: 0, end: 999 });
  });

  it('rejects unsatisfiable ranges', () => {
    expect(parseByteRange('bytes=1000-', size)).toBe('unsatisfiable');
    expect(parseByteRange('bytes=1000-1200', size)).toBe('unsatisfiable');
    expect(parseByteRange('bytes=500-400', size)).toBe('unsatisfiable');
    expect(parseByteRange('bytes=-0', size)).toBe('unsatisfiable');
    expect(parseByteRange('bytes=-', size)).toBe('unsatisfiable');
    expect(parseByteRange('bytes=abc-def', size)).toBe('unsatisfiable');
    expect(parseByteRange('bytes=0-10,20-30', size)).toBe('unsatisfiable');
    expect(parseByteRange('bytes=', size)).toBe('unsatisfiable');
    expect(parseByteRange('bytes=-100', 0)).toBe('unsatisfiable');
    expect(parseByteRange('bytes=0-0', 0)).toBe('unsatisfiable');
  });

  it('ignores a non-bytes unit rather than inventing a range', () => {
    expect(parseByteRange('items=0-10', size)).toBeNull();
    expect(parseByteRange('seconds=0-10', size)).toBeNull();
  });

  it('handles a single-byte object and a zero-length page boundary', () => {
    expect(parseByteRange('bytes=0-0', 1)).toEqual({ start: 0, end: 0 });
    expect(parseByteRange('bytes=0-10', 1)).toEqual({ start: 0, end: 0 });
    expect(parseByteRange('bytes=-1', 1)).toEqual({ start: 0, end: 0 });
  });
});
