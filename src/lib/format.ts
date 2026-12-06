import type { Locale } from '../../shared/types';

export function clock(timestamp: number, locale: Locale): string {
  try {
    return new Intl.DateTimeFormat(locale === 'ar' ? 'ar' : 'en', {
      hour: 'numeric',
      minute: '2-digit',
    }).format(timestamp);
  } catch {
    return new Date(timestamp).toISOString().slice(11, 16);
  }
}

export function dayLabel(timestamp: number, locale: Locale): string {
  const date = new Date(timestamp);
  const today = new Date();
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diff = Math.round((startOfToday - startOfDate) / 86_400_000);
  const ar = locale === 'ar';
  if (diff === 0) return ar ? 'اليوم' : 'Today';
  if (diff === 1) return ar ? 'أمس' : 'Yesterday';
  try {
    return new Intl.DateTimeFormat(ar ? 'ar' : 'en', {
      day: 'numeric',
      month: 'long',
      ...(date.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}),
    }).format(date);
  } catch {
    return date.toDateString();
  }
}

export function relative(timestamp: number, locale: Locale): string {
  const diff = Date.now() - timestamp;
  const ar = locale === 'ar';
  if (diff < 60_000) return ar ? 'الآن' : 'just now';
  if (diff < 3_600_000) {
    const mins = Math.floor(diff / 60_000);
    if (ar) return `قبل ${mins} دقيقة`;
    return `${mins} min ago`;
  }
  if (diff < 86_400_000) {
    const hours = Math.floor(diff / 3_600_000);
    if (ar) return `قبل ${hours} ساعة`;
    return `${hours} h ago`;
  }
  return dayLabel(timestamp, locale);
}

export function duration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function shortDate(timestamp: number, locale: Locale): string {
  try {
    return new Intl.DateTimeFormat(locale === 'ar' ? 'ar' : 'en', {
      day: 'numeric',
      month: 'short',
    }).format(timestamp);
  } catch {
    return new Date(timestamp).toDateString();
  }
}

export function fullDate(timestamp: number, locale: Locale): string {
  try {
    return new Intl.DateTimeFormat(locale === 'ar' ? 'ar' : 'en', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(timestamp);
  } catch {
    return new Date(timestamp).toDateString();
  }
}
