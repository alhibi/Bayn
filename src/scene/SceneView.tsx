import { useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_APPEARANCE } from '../../shared/appearance';
import type { DecorView, GiftView, HomeConfig, MemberView, RoomId } from '../../shared/types';
import { useT } from '../lib/i18n';
import { store, type Bubble } from '../lib/store';
import type { Trace } from './traces';
import { World } from './world';

const ENTRY_BY_ROOM: Record<RoomId, string> = {
  living: 'l.center',
  kitchen: 'k.center',
  bedroom: 'b.center',
  balcony: 'o.center',
};

interface Props {
  me: MemberView;
  partner: MemberView | null;
  config: HomeConfig;
  traces: Trace[];
  decor: DecorView[];
  gifts: GiftView[];
  bubbles: Bubble[];
  reducedMotion: boolean;
  placing: string | null;
  onOpenChat: () => void;
}

export function SceneView({
  me,
  partner,
  config,
  traces,
  decor,
  gifts,
  bubbles,
  reducedMotion,
  placing,
  onOpenChat,
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<World | null>(null);
  const bubbleNodes = useRef(new Map<string, HTMLButtonElement>());
  const partnerIdRef = useRef<string | null>(null);
  const latest = useRef({ me, partner });
  latest.current = { me, partner };
  const [failed, setFailed] = useState(false);
  const { t } = useT();

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let world: World;
    try {
      world = new World(host, config, latest.current.me.state.room, reducedMotion, {
        onObject: (id) => {
          if (id) store.openObject(id);
          else store.closeObject();
        },
        onDoor: (room) => {
          void store.moveTo(ENTRY_BY_ROOM[room], 'idle');
        },
        onGift: (id) => store.selectGift(id),
        onCharacter: (userId) => {
          if (userId !== latest.current.me.id) onOpenChat();
        },
        onFloor: (room, x, z) => {
          if (!Number.isFinite(x) || !Number.isFinite(z)) return;
          const kind = store.state.placing;
          if (!kind) return;
          void store.placeDecor(room, kind, x, z);
        },
        onBlocked: () => store.toast('home.noRoute'),
        onActorArrived: (userId, _nav, room) => {
          if (userId === latest.current.me.id) store.setSceneRoom(room);
          else store.setPartnerRoom(room);
        },
      });
    } catch (error) {
      console.error('[BAYN] the home could not be rendered', error);
      setFailed(true);
      return;
    }
    worldRef.current = world;
    return () => {
      world.dispose();
      worldRef.current = null;
    };
    // Created once; every other input is applied by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    worldRef.current?.setSelf(
      me.id,
      me.character?.appearance ?? DEFAULT_APPEARANCE,
      me.state.nav,
      me.state.pose,
      me.mood?.mood ?? null,
    );
  }, [me.id, me.character?.updatedAt, me.state.nav, me.state.pose, me.state.updatedAt, me.mood?.updatedAt]);

  useEffect(() => {
    const world = worldRef.current;
    if (!world) return;
    if (!partner) {
      if (partnerIdRef.current) world.removePartner(partnerIdRef.current);
      partnerIdRef.current = null;
      return;
    }
    partnerIdRef.current = partner.id;
    world.setPartner(
      partner.id,
      partner.character?.appearance ?? DEFAULT_APPEARANCE,
      partner.state.nav,
      partner.state.pose,
      partner.mood?.mood ?? null,
    );
  }, [
    partner?.id,
    partner?.character?.updatedAt,
    partner?.state.nav,
    partner?.state.pose,
    partner?.state.updatedAt,
    partner?.mood?.updatedAt,
  ]);

  useEffect(() => {
    worldRef.current?.setConfig(config);
  }, [config]);

  const traceKey = traces.map((trace) => `${trace.id}:${trace.room}:${trace.x}:${trace.z}`).join('|');

  useEffect(() => {
    worldRef.current?.setTraces(traces);
    // The key captures every meaningful change; the array itself is rebuilt each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [traceKey]);

  useEffect(() => {
    worldRef.current?.setDecor(decor);
  }, [decor]);

  useEffect(() => {
    worldRef.current?.setGifts(gifts);
  }, [gifts]);

  useEffect(() => {
    worldRef.current?.setPlacing(placing);
  }, [placing]);

  useEffect(() => {
    worldRef.current?.setReducedMotion(reducedMotion);
  }, [reducedMotion]);

  useEffect(() => {
    // The camera follows the intended room; the displayed room label only
    // changes when the body actually arrives (onSelfArrived).
    worldRef.current?.focusRoomAnimated(me.state.room);
  }, [me.state.room]);

  const bubbleIds = useMemo(() => bubbles.map((bubble) => bubble.id).join(','), [bubbles]);

  useEffect(() => {
    if (!bubbles.length) return;
    let frame = 0;
    const update = () => {
      const world = worldRef.current;
      const partnerId = latest.current.partner?.id;
      if (world && partnerId) {
        const point = world.getHeadScreen(partnerId);
        for (const bubble of bubbles) {
          const node = bubbleNodes.current.get(bubble.id);
          if (!node) continue;
          if (!point || !point.visible) {
            node.style.opacity = '0';
            node.style.pointerEvents = 'none';
            continue;
          }
          node.style.opacity = '1';
          node.style.pointerEvents = 'auto';
          node.style.transform = `translate3d(${Math.round(point.x)}px, ${Math.round(point.y)}px, 0) translate(-50%, -118%)`;
        }
      }
      frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bubbleIds]);

  return (
    <div className="scene-view" data-testid="scene">
      <div className="scene-canvas" ref={hostRef} />
      {failed ? (
        <div className="scene-fallback" role="alert">
          <strong>{t('home.sceneUnavailable')}</strong>
          <p>{t('error.body')}</p>
          <button type="button" className="btn btn-secondary" onClick={() => window.location.reload()}>
            {t('error.reload')}
          </button>
        </div>
      ) : null}
      <div className="scene-bubbles" aria-live="polite">
        {bubbles.map((bubble) => (
          <button
            key={bubble.id}
            type="button"
            className="speech-bubble"
            ref={(node) => {
              if (node) bubbleNodes.current.set(bubble.id, node);
              else bubbleNodes.current.delete(bubble.id);
            }}
            onClick={() => {
              store.dismissBubble(bubble.id);
              onOpenChat();
            }}
          >
            {bubble.voice ? (
              <span className="bubble-voice">
                <span className="voice-dot" aria-hidden="true" />
                {t('chat.voice')}
              </span>
            ) : (
              <span className="bubble-text">{bubble.text}</span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
