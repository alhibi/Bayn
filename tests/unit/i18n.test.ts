import { describe, expect, it } from 'vitest';
import { translations } from '../../src/lib/i18n';

const locales = ['en', 'ar', 'de'] as const;
const english = translations.en;

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{([a-zA-Z0-9_]+)\}/g)]
    .map((match) => match[1])
    .sort();
}

describe('localization completeness', () => {
  for (const locale of locales) {
    it(`${locale} covers exactly the English key set`, () => {
      const expected = Object.keys(english).sort();
      const actual = Object.keys(translations[locale]).sort();
      expect(expected.filter((key) => !actual.includes(key))).toEqual([]);
      expect(actual.filter((key) => !expected.includes(key))).toEqual([]);
    });

    it(`${locale} has no empty copy`, () => {
      const empty = Object.entries(translations[locale])
        .filter(([, value]) => !value.trim())
        .map(([key]) => key);
      expect(empty).toEqual([]);
    });

    it(`${locale} preserves every interpolation placeholder`, () => {
      const mismatched = Object.keys(english).filter((key) => {
        const expected = placeholders(english[key]);
        const actual = placeholders(translations[locale][key]);
        return expected.join('|') !== actual.join('|');
      });
      expect(mismatched).toEqual([]);
    });
  }

  it('German is a real, distinct translation rather than a copy of English', () => {
    // Autonyms, the brand, and words that are genuinely identical in German
    // may legitimately match the English source.
    const allowed = new Set([
      'app.name',
      'settings.english',
      'settings.arabic',
      'settings.german',
      'common.optional',
      'memories.category.film',
    ]);
    const untranslated = Object.keys(english).filter(
      (key) => translations.de[key] === english[key] && !allowed.has(key),
    );
    expect(untranslated).toEqual([]);
  });

  it('uses the expected German product vocabulary', () => {
    expect(translations.de['home.room.kitchen']).toBe('Küche');
    expect(translations.de['home.room.bedroom']).toBe('Schlafzimmer');
    expect(translations.de['common.cancel']).toBe('Abbrechen');
    expect(translations.de['chat:queued']).toContain('Wartet');
  });
});
