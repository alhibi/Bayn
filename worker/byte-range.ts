export type ByteRange = { start: number; end: number } | 'unsatisfiable' | null;

/**
 * Parse one HTTP byte range against a known object size.
 *
 * - `bytes=start-end` -> inclusive range, end clamped to the object
 * - `bytes=start-`    -> through the end
 * - `bytes=-suffix`   -> the LAST suffix bytes (not bytes 0..suffix)
 * - unsatisfiable / malformed / multi-range -> 'unsatisfiable' (416)
 * - no Range or a non-bytes unit -> null (serve the whole object)
 */
export function parseByteRange(header: string | null, size: number): ByteRange {
  if (!header) return null;
  const unit = /^\s*bytes\s*=\s*(.*)$/i.exec(header);
  if (!unit) return null;
  // Tolerate optional whitespace inside the range, then validate strictly.
  const spec = unit[1].replace(/\s+/g, '');
  if (!spec) return 'unsatisfiable';
  if (spec.includes(',')) return 'unsatisfiable';
  const parts = /^(\d*)-(\d*)$/.exec(spec);
  if (!parts) return 'unsatisfiable';
  const [, rawStart, rawEnd] = parts;
  if (!rawStart && !rawEnd) return 'unsatisfiable';
  if (!Number.isFinite(size) || size <= 0) return 'unsatisfiable';

  if (!rawStart) {
    const suffix = Number(rawEnd);
    if (!Number.isFinite(suffix) || suffix <= 0) return 'unsatisfiable';
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }

  const start = Number(rawStart);
  if (!Number.isFinite(start) || start >= size) return 'unsatisfiable';
  if (!rawEnd) return { start, end: size - 1 };
  const requestedEnd = Number(rawEnd);
  if (!Number.isFinite(requestedEnd) || requestedEnd < start) return 'unsatisfiable';
  return { start, end: Math.min(requestedEnd, size - 1) };
}
