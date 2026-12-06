/**
 * One history entry per open overlay.
 *
 * - opening a panel from no-panel pushes one entry;
 * - switching panels replaces that entry instead of stacking another;
 * - closing through the UI goes Back so the entry is consumed;
 * - a popstate that already changed the panel performs no further navigation.
 */
export type OverlayAction = 'push' | 'replace' | 'back' | 'none';

export function planOverlayTransition(
  previous: string | null,
  next: string | null,
  hasHistoryEntry: boolean,
): OverlayAction {
  if (previous === next) return 'none';
  if (next === null) return hasHistoryEntry ? 'back' : 'none';
  if (previous === null) return 'push';
  return 'replace';
}

/** Read the panel out of a history state object without trusting its shape. */
export function panelFromHistoryState(state: unknown): string | null {
  if (!state || typeof state !== 'object') return null;
  const value = (state as { baynPanel?: unknown }).baynPanel;
  return typeof value === 'string' && value.length > 0 && value.length <= 32 ? value : null;
}
