import { describe, expect, it } from 'vitest';
import {
  panelFromHistoryState,
  planOverlayTransition,
} from '../../src/lib/overlay-history';

describe('overlay history contract', () => {
  it('pushes exactly one entry when the first panel opens', () => {
    expect(planOverlayTransition(null, 'chat', false)).toBe('push');
  });

  it('replaces the entry when switching between panels', () => {
    expect(planOverlayTransition('chat', 'settings', true)).toBe('replace');
  });

  it('goes Back when a panel closes and our entry is current', () => {
    expect(planOverlayTransition('chat', null, true)).toBe('back');
  });

  it('does not navigate when no panel closes or nothing changes', () => {
    expect(planOverlayTransition(null, null, false)).toBe('none');
    expect(planOverlayTransition('chat', 'chat', true)).toBe('none');
    expect(planOverlayTransition('chat', null, false)).toBe('none');
  });

  it('reads only a plausible panel out of a history state', () => {
    expect(panelFromHistoryState({ baynPanel: 'memories' })).toBe('memories');
    expect(panelFromHistoryState({ baynPanel: 42 })).toBeNull();
    expect(panelFromHistoryState({ baynPanel: '' })).toBeNull();
    expect(panelFromHistoryState(null)).toBeNull();
    expect(panelFromHistoryState('chat')).toBeNull();
  });
});
