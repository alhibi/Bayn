import { useEffect, useState } from 'react';
import type { HomeConfig, RoomId } from '../../shared/types';
import { DEFAULT_HOME_CONFIG, HOME_CONFIG_OPTIONS, ROOM_ORDER } from '../../shared/world';
import { useT } from '../lib/i18n';
import { store, useStore } from '../lib/store';
import { Button, Field, Sheet, Swatches } from './common';

const SWATCHES: Record<keyof HomeConfig, Record<string, string>> = {
  sofaFabric: {
    oat: '#ddcdb4',
    sage: '#9aa585',
    clay: '#b76b4c',
    dusk: '#5b6b7c',
    charcoal: '#2f2b28',
  },
  wallTone: {
    chalk: '#e9e2d6',
    'warm-white': '#f0e6d6',
    sand: '#d9c7a8',
    olive: '#b9b79b',
  },
  rug: { sand: '#cbb89a', clay: '#ad6a4e', dusk: '#5b6b7c', cream: '#e8dfcf' },
  lamp: { warm: '#e2a866', soft: '#efc9a2', cool: '#b9cbdc' },
  plants: { green: '#5f7448', olive: '#7d8361', variegated: '#9aa585' },
  bedding: { linen: '#e7ddcb', sage: '#9aa585', clay: '#b76b4c', dusk: '#5b6b7c' },
  balcony: { teak: '#a97c50', charcoal: '#3a3632', cream: '#ddd2bf' },
  art: { terracotta: '#b56b4a', olive: '#7d8361', dusk: '#5b6b7c', ink: '#2a2724' },
};

const DECOR_KINDS = ['plant', 'vase', 'books', 'candle', 'frame', 'cushion', 'lantern', 'flowers'] as const;

export function CustomizePanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useT();
  const session = useStore((state) => state.session);
  const decor = useStore((state) => state.decor);
  const [homeName, setHomeName] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !session?.home) return;
    setHomeName(session.home.name);
  }, [open, session?.home?.name]);

  if (!session?.home) return null;
  const config = session.home.config ?? DEFAULT_HOME_CONFIG;

  function apply(patch: Partial<HomeConfig>) {
    void store
      .updateHome({ config: { ...config, ...patch } })
      .catch((error: unknown) =>
        store.toast(error instanceof Error ? error.message : t('error.generic')),
      );
  }

  async function saveName() {
    if (!homeName.trim()) return;
    setBusy(true);
    try {
      await store.updateHome({ name: homeName.trim() });
      store.toast(t('customize.nameSaved'));
    } catch (error) {
      store.toast(error instanceof Error ? error.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  function place(kind: string) {
    store.setPlacing(kind);
    onClose();
  }

  const palette = [
    { key: 'sofaFabric', color: SWATCHES.sofaFabric[config.sofaFabric] },
    { key: 'wallTone', color: SWATCHES.wallTone[config.wallTone] },
    { key: 'rug', color: SWATCHES.rug[config.rug] },
    { key: 'lamp', color: SWATCHES.lamp[config.lamp] },
    { key: 'art', color: SWATCHES.art[config.art] },
  ];

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('customize.title')}
      subtitle={t('customize.body')}
      variant="side"
    >
      <div className="home-palette" aria-label={t('customize.currentPalette')}>
        <div className="home-palette-swatches" aria-hidden="true">
          {palette.map((entry) => (
            <span key={entry.key} style={{ background: entry.color }} />
          ))}
        </div>
        <div>
          <span className="eyebrow">{t('customize.currentPalette')}</span>
          <p>{t('customize.paletteNote')}</p>
        </div>
        <span className="home-palette-rooms">{ROOM_ORDER.length} {t('home.rooms')}</span>
      </div>

      <section className="customize-section">
        <h3>{t('customize.name')}</h3>
        <div className="name-row">
          <Field
            label={t('onboarding.homeName')}
            value={homeName}
            onChange={(event) => setHomeName(event.target.value)}
            maxLength={48}
          />
          <Button
            variant="secondary"
            loading={busy}
            disabled={!homeName.trim() || homeName.trim() === session.home?.name}
            onClick={() => void saveName()}
          >
            {t('common.save')}
          </Button>
        </div>
      </section>

      <section className="customize-section">
        <h3>{t('customize.styles')}</h3>
        {(Object.keys(SWATCHES) as (keyof HomeConfig)[]).map((key) => (
          <div className="style-group" key={key}>
            <span className="control-label">{t(`customize.${key}`)}</span>
            <Swatches
              options={HOME_CONFIG_OPTIONS[key].map((id) => ({
                id,
                hex: SWATCHES[key][id] ?? '#888',
                label: id,
              }))}
              value={config[key]}
              onChange={(value) => apply({ [key]: value } as Partial<HomeConfig>)}
              label={t(`customize.${key}`)}
            />
          </div>
        ))}
      </section>

      <section className="customize-section">
        <h3>{t('customize.objects')}</h3>
        <p className="muted small">{t('customize.placing')}</p>
        <div className="chips">
          {DECOR_KINDS.map((kind) => (
            <button key={kind} type="button" className="chip" onClick={() => place(kind)}>
              + {t(`customize.kind.${kind}`)}
            </button>
          ))}
        </div>
        {decor.length ? (
          <>
            <h4 className="subhead">{t('customize.placedObjects')}</h4>
            <ul className="decor-list">
              {decor.map((item) => (
                <li key={item.id}>
                  <span>{t(`customize.kind.${item.kind}`) || item.kind}</span>
                  <span className="muted small">{t(`home.room.${item.room}`)}</span>
                  <button
                    type="button"
                    className="text-link danger-link"
                    onClick={() => void store.removeDecor(item.id)}
                  >
                    {t('common.remove')}
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="muted small">{t('customize.noDecor')}</p>
        )}
      </section>

      <p className="muted small">
        {t('home.rooms')}: {ROOM_ORDER.map((room: RoomId) => t(`home.room.${room}`)).join(' · ')}
      </p>
    </Sheet>
  );
}
