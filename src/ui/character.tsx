import { useEffect, useRef, useState } from 'react';
import {
  ACCESSORIES,
  BOTTOM_STYLES,
  BROW_SHAPES,
  BUILDS,
  CLOTH_COLORS,
  DEFAULT_APPEARANCE,
  EYE_COLORS,
  EYE_SHAPES,
  FACE_SHAPES,
  GLASSES,
  HAIR_COLORS,
  HAIR_STYLES,
  MOUTH_SHAPES,
  SHOE_COLORS,
  SHOE_STYLES,
  SKIN_TONES,
  SLEEVES,
  TOP_STYLES,
} from '../../shared/appearance';
import type { Appearance, SessionView } from '../../shared/types';
import { useT } from '../lib/i18n';
import { store, useStore } from '../lib/store';
import {
  CHAR_H,
  CHAR_W,
  drawBlinkFor,
  drawCharacter,
} from '../scene/character-art';
import { expressionForMood, poseFor } from '../scene/poses';
import { Avatar, Button, Chips, Field, Icon, Sheet, Swatches } from './common';

type Section = 'face' | 'hair' | 'clothes' | 'extras';

function CharacterPreview({ appearance }: { appearance: Appearance }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { t } = useT();
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frameId = 0;
    const started = performance.now();
    const draw = (now: number) => {
      const time = reduced ? 1.4 : (now - started) / 1000;
      const breath = reduced ? 0 : Math.sin(time * 1.15) * 0.012;
      const frame = poseFor('idle', time, 0.44 + breath, expressionForMood('calm'));
      drawCharacter(ctx, appearance, frame, { blink: drawBlinkFor(time), flip: false });
      if (!reduced) frameId = requestAnimationFrame(draw);
    };
    draw(started);
    return () => cancelAnimationFrame(frameId);
  }, [appearance]);
  return (
    <div className="character-preview">
      <span className="preview-caption">{t('wardrobe.livePreview')}</span>
      <span className="preview-arch" aria-hidden="true" />
      <span className="preview-orbit" aria-hidden="true" />
      <canvas ref={canvasRef} width={CHAR_W} height={CHAR_H} aria-hidden="true" />
      <span className="preview-floor" aria-hidden="true" />
    </div>
  );
}

export function CharacterEditor({ setup = false }: { setup?: boolean }) {
  const { t } = useT();
  const session = useStore((state) => state.session);
  const outfits = useStore((state) => state.outfits);
  const [draft, setDraft] = useState<Appearance>(
    session?.me.character?.appearance ?? DEFAULT_APPEARANCE,
  );
  const [name, setName] = useState(session?.me.character?.name ?? session?.me.displayName ?? '');
  const [section, setSection] = useState<Section>('face');
  const [busy, setBusy] = useState(false);
  const [lookName, setLookName] = useState('');
  const [showLook, setShowLook] = useState(false);

  function update<K extends keyof Appearance>(key: K, value: Appearance[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  async function save() {
    if (!name.trim()) {
      store.toast(t('error.characterName'));
      return;
    }
    setBusy(true);
    try {
      await store.saveCharacter(name.trim(), draft);
    } catch (error) {
      store.toast(error instanceof Error ? error.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  async function saveLook() {
    if (!lookName.trim()) return;
    setBusy(true);
    try {
      await store.saveCharacter(name.trim() || (session?.me.displayName ?? 'Me'), draft);
      await store.saveOutfit(lookName.trim());
      setLookName('');
      setShowLook(false);
      store.toast(t('wardrobe.lookSaved'));
    } catch (error) {
      store.toast(error instanceof Error ? error.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  async function wear(id: string, appearance: Appearance) {
    try {
      await store.wearOutfit(id);
      setDraft(appearance);
    } catch (error) {
      store.toast(error instanceof Error ? error.message : t('error.generic'));
    }
  }

  return (
    <div className={`character-editor ${setup ? 'setup' : ''}`}>
      <div className="editor-preview">
        <CharacterPreview appearance={draft} />
        <Field
          label={t('wardrobe.name')}
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={28}
        />
        <Button variant="primary" size="lg" block loading={busy} onClick={() => void save()}>
          {session?.me.character ? t('wardrobe.save') : t('onboarding.makeCharacter')}
        </Button>
        {setup ? null : (
          <p className="editor-hint">
            <Icon name="sparkle" size={14} /> {t('wardrobe.saveHint')}
          </p>
        )}
      </div>

      <div className="editor-controls">
        <div className="editor-tabs" role="tablist" aria-label={t('wardrobe.title')}>
          {(['face', 'hair', 'clothes', 'extras'] as Section[]).map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={section === key}
              className={`editor-tab ${section === key ? 'active' : ''}`}
              onClick={() => setSection(key)}
            >
              {t(
                key === 'face'
                  ? 'wardrobe.face'
                  : key === 'hair'
                    ? 'wardrobe.hair'
                    : key === 'clothes'
                      ? 'wardrobe.clothes'
                      : 'wardrobe.extras',
              )}
            </button>
          ))}
        </div>

        {section === 'face' ? (
          <div className="editor-section">
            <label className="control-label">{t('wardrobe.shape')}</label>
            <Chips options={FACE_SHAPES} value={draft.face} onChange={(value) => value && update('face', value)} label={t('wardrobe.shape')} />
            <label className="control-label">{t('wardrobe.skin')}</label>
            <Swatches options={SKIN_TONES} value={draft.skin} onChange={(value) => update('skin', value)} label={t('wardrobe.skin')} />
            <label className="control-label">{t('wardrobe.eyeShape')}</label>
            <Chips options={EYE_SHAPES} value={draft.eyeShape} onChange={(value) => value && update('eyeShape', value)} label={t('wardrobe.eyeShape')} />
            <label className="control-label">{t('wardrobe.eyeColor')}</label>
            <Swatches options={EYE_COLORS} value={draft.eyeColor} onChange={(value) => update('eyeColor', value)} label={t('wardrobe.eyeColor')} />
            <label className="control-label">{t('wardrobe.brows')}</label>
            <Chips options={BROW_SHAPES} value={draft.brows} onChange={(value) => value && update('brows', value)} label={t('wardrobe.brows')} />
            <label className="control-label">{t('wardrobe.mouth')}</label>
            <Chips options={MOUTH_SHAPES} value={draft.mouth} onChange={(value) => value && update('mouth', value)} label={t('wardrobe.mouth')} />
          </div>
        ) : null}

        {section === 'hair' ? (
          <div className="editor-section">
            <label className="control-label">{t('wardrobe.hairStyle')}</label>
            <Chips options={HAIR_STYLES} value={draft.hairStyle} onChange={(value) => value && update('hairStyle', value)} label={t('wardrobe.hairStyle')} />
            <label className="control-label">{t('wardrobe.hairColor')}</label>
            <Swatches options={HAIR_COLORS} value={draft.hairColor} onChange={(value) => update('hairColor', value)} label={t('wardrobe.hairColor')} />
            <label className="control-label">{t('wardrobe.build')}</label>
            <Chips options={BUILDS} value={draft.build} onChange={(value) => value && update('build', value)} label={t('wardrobe.build')} />
            <label className="control-label" htmlFor="height-range">
              {t('wardrobe.height')} · {draft.height.toFixed(2)}×
            </label>
            <input
              id="height-range"
              className="range"
              type="range"
              min={0.94}
              max={1.06}
              step={0.01}
              value={draft.height}
              onChange={(event) => update('height', Number(event.target.value))}
            />
          </div>
        ) : null}

        {section === 'clothes' ? (
          <div className="editor-section">
            <label className="control-label">{t('wardrobe.top')}</label>
            <Chips options={TOP_STYLES} value={draft.topStyle} onChange={(value) => value && update('topStyle', value)} label={t('wardrobe.top')} />
            <Swatches options={CLOTH_COLORS} value={draft.topColor} onChange={(value) => update('topColor', value)} label={t('wardrobe.top')} />
            <label className="control-label">{t('wardrobe.sleeve')}</label>
            <Chips options={SLEEVES} value={draft.sleeve} onChange={(value) => value && update('sleeve', value)} label={t('wardrobe.sleeve')} />
            <label className="control-label">{t('wardrobe.bottom')}</label>
            <Chips options={BOTTOM_STYLES} value={draft.bottomStyle} onChange={(value) => value && update('bottomStyle', value)} label={t('wardrobe.bottom')} />
            <Swatches options={CLOTH_COLORS} value={draft.bottomColor} onChange={(value) => update('bottomColor', value)} label={t('wardrobe.bottom')} />
            <label className="control-label">{t('wardrobe.shoes')}</label>
            <Chips options={SHOE_STYLES} value={draft.shoes} onChange={(value) => value && update('shoes', value)} label={t('wardrobe.shoes')} />
            <Swatches options={SHOE_COLORS} value={draft.shoeColor} onChange={(value) => update('shoeColor', value)} label={t('wardrobe.shoes')} />
          </div>
        ) : null}

        {section === 'extras' ? (
          <div className="editor-section">
            <label className="control-label">{t('wardrobe.glasses')}</label>
            <Chips options={GLASSES} value={draft.glasses} onChange={(value) => value && update('glasses', value)} label={t('wardrobe.glasses')} />
            <label className="control-label">{t('wardrobe.accessory')}</label>
            <Chips options={ACCESSORIES} value={draft.accessory} onChange={(value) => value && update('accessory', value)} label={t('wardrobe.accessory')} />
            <Swatches options={CLOTH_COLORS} value={draft.accessoryColor} onChange={(value) => update('accessoryColor', value)} label={t('wardrobe.accessory')} />
          </div>
        ) : null}

        <section className="looks">
          <div className="looks-head">
            <h3>{t('wardrobe.outfits')}</h3>
            <Button size="sm" variant="ghost" icon="plus" onClick={() => setShowLook((value) => !value)}>
              {t('wardrobe.saveLook')}
            </Button>
          </div>
          {showLook ? (
            <div className="look-form">
              <Field
                label={t('wardrobe.outfitName')}
                value={lookName}
                onChange={(event) => setLookName(event.target.value)}
                maxLength={30}
              />
              <Button size="sm" variant="primary" loading={busy} onClick={() => void saveLook()}>
                {t('wardrobe.saveOutfit')}
              </Button>
            </div>
          ) : null}
          {outfits.length ? (
            <ul className="look-list">
              {outfits.map((outfit) => (
                <li key={outfit.id}>
                  <Avatar appearance={outfit.appearance} name={outfit.name} size={34} />
                  <span className="look-name">{outfit.name}</span>
                  <Button size="sm" variant="quiet" onClick={() => void wear(outfit.id, outfit.appearance)}>
                    {t('wardrobe.wear')}
                  </Button>
                  <button
                    type="button"
                    className="look-delete"
                    aria-label={`${t('common.delete')} ${outfit.name}`}
                    onClick={() =>
                      void store
                        .deleteOutfit(outfit.id)
                        .then(() => store.toast(t('wardrobe.lookDeleted')))
                    }
                  >
                    <Icon name="trash" size={15} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">{t('wardrobe.noOutfits')}</p>
          )}
        </section>
      </div>
    </div>
  );
}

export function PartnerLook({ session }: { session: SessionView }) {
  const { t } = useT();
  const partner = session.partner;
  if (!partner) return null;
  return (
    <section className="partner-look">
      <span className="eyebrow">{t('wardrobe.partnerLooks')}</span>
      <div className="partner-look-row">
        <Avatar appearance={partner.character?.appearance} name={partner.displayName} size={52} />
        <div>
          <strong>{partner.character?.name ?? partner.displayName}</strong>
          <p className="muted small">
            {partner.character ? t('wardrobe.editPartner') : t('wardrobe.partnerEmpty')}
          </p>
        </div>
      </div>
    </section>
  );
}

export function CharacterPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useT();
  const session = useStore((state) => state.session);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('wardrobe.title')}
      subtitle={t('wardrobe.subtitle')}
      variant="side"
    >
      <CharacterEditor />
      {session ? <PartnerLook session={session} /> : null}
    </Sheet>
  );
}

export function CharacterSetup() {
  const { t } = useT();
  return (
    <div className="setup-screen">
      <div className="setup-inner">
        <div className="setup-head">
          <span className="brand-mark">BAYN</span>
          <span className="eyebrow">{t('onboarding.makeCharacter')}</span>
          <h1>{t('onboarding.characterBody')}</h1>
        </div>
        <CharacterEditor setup />
      </div>
    </div>
  );
}
