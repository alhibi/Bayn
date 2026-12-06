import { describe, expect, it } from 'vitest';
import { DEFAULT_APPEARANCE, SECOND_APPEARANCE, validateAppearance } from '../../shared/appearance';

describe('character appearance validation', () => {
  it('accepts the two curated default characters', () => {
    expect(validateAppearance(DEFAULT_APPEARANCE)).toEqual(DEFAULT_APPEARANCE);
    expect(validateAppearance(SECOND_APPEARANCE)).toEqual(SECOND_APPEARANCE);
  });

  it('rounds height to the stored precision', () => {
    const result = validateAppearance({ ...DEFAULT_APPEARANCE, height: 1.037 });
    expect(result?.height).toBe(1.04);
  });

  it('rejects heights outside the safe range', () => {
    expect(validateAppearance({ ...DEFAULT_APPEARANCE, height: 1.4 })).toBeNull();
    expect(validateAppearance({ ...DEFAULT_APPEARANCE, height: 0.7 })).toBeNull();
  });

  it('rejects colours outside the palette', () => {
    expect(validateAppearance({ ...DEFAULT_APPEARANCE, hairColor: '#ff0000' })).toBeNull();
    expect(validateAppearance({ ...DEFAULT_APPEARANCE, topColor: 'neon' })).toBeNull();
  });

  it('rejects unknown styles and malformed input', () => {
    expect(validateAppearance({ ...DEFAULT_APPEARANCE, hairStyle: 'spikes' })).toBeNull();
    expect(validateAppearance(null)).toBeNull();
    expect(validateAppearance('character')).toBeNull();
    expect(validateAppearance({ v: 1 })).toBeNull();
  });
});
