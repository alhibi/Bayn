import { useEffect, useState } from 'react';
import type {
  ActivityKey,
  GiftKind,
  MemberView,
  MoodKey,
  PoseKey,
  RoomId,
  UserSettings,
  Visibility,
} from '../../shared/types';
import { DEFAULT_HOME_CONFIG, ACTIVITY_KEYS, MOOD_KEYS, MOOD_META, NAV_BY_ID, OBJECT_BY_ID, ROOM_ORDER } from '../../shared/world';
import { copyText } from '../lib/clipboard';
import { clock, relative, shortDate } from '../lib/format';
import { useT } from '../lib/i18n';
import { store, useStore } from '../lib/store';
import { phaseAt, type DayPhase } from '../scene/ambience';
import { SceneView } from '../scene/SceneView';
import type { Trace } from '../scene/traces';
import { ChatPanel } from './chat';
import { CharacterPanel } from './character';
import { CustomizePanel } from './customize';
import { MemoriesPanel } from './memories';
import { SettingsPanel } from './settings';
import {
  Avatar,
  Button,
  Chips,
  ConnectionBanner,
  Field,
  Icon,
  IconButton,
  PresenceDot,
  Sheet,
  Sigil,
  TextArea,
  Toggle,
  type IconName,
} from './common';

const ENTRY: Record<RoomId, string> = {
  living: 'l.center',
  kitchen: 'k.center',
  bedroom: 'b.center',
  balcony: 'o.center',
};

const GIFT_KINDS: GiftKind[] = ['note', 'flower', 'giftbox', 'book', 'coffee', 'object'];

const INTERACTION_ICON: Record<string, IconName> = {
  sit: 'person',
  stand: 'person',
  note: 'edit',
  gift: 'gift',
  memories: 'book',
  lamp: 'sun',
  window: 'leaf',
  coffee: 'sun',
  tea: 'sparkle',
  cook: 'sun',
  rest: 'moon',
  sleep: 'moon',
  read: 'book',
  music: 'sparkle',
  water: 'leaf',
  open: 'arrowLeft',
  affection: 'heart',
  relax: 'leaf',
};

function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}

/**
 * What the other person left behind, derived only from state we already have.
 * Nothing is invented, and nothing is drawn at all when they hide their place.
 */
function partnerTraces(partner: MemberView | null, now: number): Trace[] {
  if (!partner || partner.state.hidden) return [];
  const nav = NAV_BY_ID[partner.state.nav];
  if (!nav) return [];
  const offline = partner.presence.status === 'offline';
  const recent = !offline || now - (partner.presence.lastSeenAt ?? 0) < 12 * 3_600_000;
  const traces: Trace[] = [];
  if (recent) {
    traces.push({
      id: `warmth.${partner.id}`,
      kind: 'warmth',
      room: partner.state.room,
      x: nav.x + 0.34,
      z: nav.z + 0.16,
      strength: offline ? 0.35 : 0.85,
      seed: 0.4,
    });
  }
  if (partner.state.pose === 'read' || partner.state.pose === 'relax' || partner.state.pose === 'sit') {
    traces.push({
      id: `book.${partner.id}`,
      kind: 'book',
      room: partner.state.room,
      x: nav.x - 0.3,
      z: nav.z + 0.26,
      y: 0.02,
      seed: 0.45,
    });
  }
  if (offline) {
    traces.push({
      id: `slippers.${partner.id}`,
      kind: 'slippers',
      room: partner.state.room,
      x: nav.x + 0.1,
      z: nav.z + 0.32,
      y: 0.02,
      seed: 0.7,
    });
  }
  return traces;
}

function greetingKey(hour: number): string {
  if (hour < 5) return 'home.greetingNight';
  if (hour < 12) return 'home.greetingMorning';
  if (hour < 17) return 'home.greetingAfternoon';
  if (hour < 22) return 'home.greetingEvening';
  return 'home.greetingNight';
}

function useReducedMotion(setting: UserSettings['reducedMotion']): boolean {
  const [system, setSystem] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const listener = () => setSystem(query.matches);
    query.addEventListener('change', listener);
    return () => query.removeEventListener('change', listener);
  }, []);
  return setting === 'always' || (setting === 'system' && system);
}

function moodLabel(t: (key: string) => string, mood: MoodKey | null | undefined): string | null {
  return mood ? t(`mood.${mood}`) : null;
}

function activityLabel(
  t: (key: string) => string,
  activity: { key: ActivityKey; label: string | null } | null | undefined,
): string | null {
  if (!activity) return null;
  if (activity.key === 'custom' && activity.label) return activity.label;
  return t(`act.${activity.key}`);
}

/* ------------------------------------------------------------------ */
/* Home                                                                */
/* ------------------------------------------------------------------ */

export function HomeScreen() {
  const { t, locale } = useT();
  const session = useStore((state) => state.session);
  const panel = useStore((state) => state.panel);
  const bubbles = useStore((state) => state.bubbles);
  const decor = useStore((state) => state.decor);
  const gifts = useStore((state) => state.gifts);
  const placing = useStore((state) => state.placing);
  const refreshing = useStore((state) => state.refreshing);
  const unread = useStore((state) => state.unread);
  const socket = useStore((state) => state.socket);
  const sceneRoom = useStore((state) => state.sceneRoom);
  const partnerSceneRoom = useStore((state) => state.partnerSceneRoom);
  const [moodOpen, setMoodOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [roomsOpen, setRoomsOpen] = useState(false);
  const [giftDraft, setGiftDraft] = useState<{ room: RoomId; nav: string; kind: GiftKind } | null>(null);
  const now = useNow();
  // The threshold moment belongs to a visit, not to every re-render. It is
  // remembered for the tab session so a refresh does not replay the greeting.
  const [arrival, setArrival] = useState(() => {
    try {
      return sessionStorage.getItem('bayn:arrived') !== '1';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    if (!arrival) return;
    try {
      sessionStorage.setItem('bayn:arrived', '1');
    } catch {
      /* private mode */
    }
    const timer = window.setTimeout(() => setArrival(false), 5200);
    return () => window.clearTimeout(timer);
  }, [arrival]);

  if (!session?.home) return null;
  const me = session.me;
  const partner = session.partner;
  const home = session.home;
  const reducedMotion = useReducedMotion(session.user.settings.reducedMotion);
  const room = me.state.room;
  const inTransit = sceneRoom !== room;
  const waiting = gifts.filter((gift) => gift.toId === me.id && !gift.openedAt);
  const myMood = moodLabel(t, me.mood?.mood);
  const myActivity = activityLabel(t, me.activity);
  const greeting = t(greetingKey(new Date(now).getHours()));
  const dayCount = Math.max(1, Math.floor((now - home.createdAt) / 86_400_000) + 1);
  const timeLabel = clock(now, locale);
  const roomLabel = t(`home.room.${sceneRoom}`);
  const partnerRoom = partnerSceneRoom ?? partner?.state.room;
  const partnerWalking = Boolean(partner && partnerRoom && partnerRoom !== partner.state.room);
  const phase = phaseAt(new Date(now));
  const traces = partnerTraces(partner, now);

  function openGiftSheet(gift: { room: RoomId; nav: string; kind: GiftKind }) {
    setGiftDraft(gift);
  }

  return (
    <div className="app-shell" data-phase={phase}>
      <ConnectionBanner />
      {arrival ? (
        <ArrivalVeil name={home.name} day={dayCount} phase={phase} partner={partner} />
      ) : null}
      <header className="hud">
        <div className="hud-brand">
          <span className="hud-sigil">
            <Sigil size={21} />
          </span>
          <div className="hud-titles">
            <div className="hud-kicker">
              <span>BAYN</span>
              <span className="hud-kicker-rule" aria-hidden="true" />
              <time dateTime={new Date(now).toISOString()}>{timeLabel}</time>
            </div>
            <h1>{home.name}</h1>
          </div>
        </div>
        <div className="hud-actions">
          <span className="hud-day">{t('home.dayCount', { count: dayCount })}</span>
          <span className={`socket-dot ${socket === 'open' ? 'on' : ''}`} title={t('connection.connected')} />
          <button
            type="button"
            className="hud-rooms"
            onClick={() => setRoomsOpen(true)}
            aria-label={t('home.rooms')}
          >
            <Icon name="home" size={13} />
            <span>{t('home.rooms')}</span>
          </button>
          <IconButton icon="settings" label={t('home.settings')} onClick={() => store.setPanel('settings')} />
        </div>
      </header>

      <main className={`stage ${placing ? 'is-placing' : ''}`}>
        <SceneView
          me={me}
          partner={partner}
          traces={traces}
          config={home.config ?? DEFAULT_HOME_CONFIG}
          decor={decor}
          gifts={gifts}
          bubbles={bubbles}
          reducedMotion={reducedMotion}
          placing={placing}
          onOpenChat={() => store.setPanel('chat')}
        />

        <div className="stage-overlay">
          <div className="stage-topline">
            <div className="home-greeting" aria-live="polite">
              <span className="eyebrow">{greeting}</span>
              <p>
                {inTransit
                  ? t('home.walkingTo', { room: t(`home.room.${room}`) })
                  : t('home.roomNow', { room: roomLabel })}
              </p>
              {partner && !partner.state.hidden ? (
                <span className="home-trace">
                  {partnerWalking
                    ? t('home.walkingTo', { room: t(`home.room.${partner.state.room}`) })
                    : partner.presence.status === 'offline'
                      ? t('home.traceAway', { room: t(`home.room.${partnerRoom}`) })
                      : t('home.traceHere', { room: t(`home.room.${partnerRoom}`) })}
                </span>
              ) : null}
            </div>

            {partner ? (
              <button
                type="button"
                className="partner-card is-compact"
                onClick={() => store.setPanel('chat')}
                aria-label={t('home.openChat')}
              >
                <span className="partner-avatar-wrap">
                  <Avatar appearance={partner.character?.appearance} name={partner.displayName} size={44} />
                  <span className={`partner-presence ${partner.presence.status}`} aria-hidden="true" />
                </span>
                <div className="partner-copy">
                  <span className="partner-overline">{t('home.yourPerson')}</span>
                  <strong>{partner.displayName}</strong>
                  <span className="partner-where">
                    {partner.state.hidden
                      ? t('presence.privateRoom')
                      : partnerWalking
                        ? t('home.walkingTo', { room: t(`home.room.${partner.state.room}`) })
                        : t(`home.room.${partnerRoom}`)}
                    {partner.mood ? ` · ${moodLabel(t, partner.mood.mood)}` : ''}
                    {partner.activity ? ` · ${activityLabel(t, partner.activity)}` : ''}
                  </span>
                </div>
                <div className="partner-aside">
                  <PresenceDot
                    status={partner.presence.status}
                    label={
                      partner.presence.status === 'offline' && partner.presence.lastSeenAt
                        ? relative(partner.presence.lastSeenAt, session.user.locale)
                        : undefined
                    }
                  />
                  {unread > 0 ? <span className="badge">{unread > 9 ? '9+' : unread}</span> : null}
                </div>
              </button>
            ) : (
              <button
                type="button"
                className="partner-card empty"
                onClick={() => setInviteOpen(true)}
                aria-label={t('home.invitePartner')}
              >
                <span className="invite-orb">
                  <Sigil size={19} />
                </span>
                <div className="partner-copy">
                  <span className="partner-overline">{t('home.secondSeat')}</span>
                  <strong className="invite-long">{t('home.invitePartner')}</strong>
                  <strong className="invite-short">{t('home.inviteShort')}</strong>
                  <span className="partner-where">{t('home.inviteHint')}</span>
                </div>
                <span className="partner-cta"><Icon name="plus" size={15} /></span>
              </button>
            )}
          </div>

          {waiting.length ? (
            <button
              type="button"
              className="gift-notice"
              onClick={() => store.selectGift(waiting[0].id)}
            >
              <Icon name="gift" size={16} />
              <span>{t('home.giftCount', { count: waiting.length })}</span>
              <em>{t('home.viewGift')}</em>
            </button>
          ) : null}

          {refreshing ? <span className="sync-pill">{t('connection.syncing')}</span> : null}
          {placing ? (
            <div className="placement-bar" role="status">
              <span>{t('home.placingHint')}</span>
              <button type="button" className="text-link inverse" onClick={() => store.setPlacing(null)}>
                {t('common.cancel')}
              </button>
            </div>
          ) : null}

          <div className="stage-console">
            <div className="self-bar is-compact">
              <button
                type="button"
                className="self-identity"
                onClick={() => store.setPanel('wardrobe')}
                aria-label={t('home.wardrobe')}
              >
                <span className="self-avatar-wrap">
                  <Avatar appearance={me.character?.appearance} name={me.displayName} size={40} />
                  <span className="self-room-mark" aria-hidden="true">
                    <Icon name="home" size={9} />
                  </span>
                </span>
                <div className="self-copy">
                  <span className="self-overline">{t('home.youAreHere')}</span>
                  <strong>{me.character?.name ?? me.displayName}</strong>
                  <span className="self-room">{roomLabel}</span>
                </div>
              </button>
              <div className="self-actions">
                <button type="button" className="chip-btn" onClick={() => setMoodOpen(true)}>
                  <Icon name="moon" size={13} />
                  <strong>{myMood ?? t('home.mood')}</strong>
                  {me.mood?.visibility === 'private' ? <Icon name="lock" size={11} /> : null}
                </button>
                <button type="button" className="chip-btn" onClick={() => setActivityOpen(true)}>
                  <Icon name="spark" size={13} />
                  <strong>{myActivity ?? t('home.activity')}</strong>
                  {me.activity?.visibility === 'private' ? <Icon name="lock" size={11} /> : null}
                </button>
              </div>
            </div>
          </div>
        </div>
      </main>

      <nav className="tabbar" aria-label={t('nav.home')}>
        <Tab icon="home" label={t('nav.home')} active={!panel} onClick={() => store.setPanel(null)} />
        <Tab
          icon="chat"
          label={t('nav.chat')}
          active={panel === 'chat'}
          badge={unread}
          onClick={() => store.setPanel('chat')}
        />
        <Tab
          icon="book"
          label={t('nav.memories')}
          active={panel === 'memories'}
          onClick={() => store.setPanel('memories')}
        />
        <Tab
          icon="more"
          label={t('nav.more')}
          active={panel === 'more' || panel === 'settings' || panel === 'customize'}
          onClick={() => store.setPanel('more')}
        />
      </nav>

      <ChatPanel open={panel === 'chat'} onClose={() => store.setPanel(null)} />
      <MemoriesPanel open={panel === 'memories'} onClose={() => store.setPanel(null)} />
      <CharacterPanel open={panel === 'wardrobe'} onClose={() => store.setPanel(null)} />
      <RoomMapSheet open={roomsOpen} onClose={() => setRoomsOpen(false)} />
      <CustomizePanel open={panel === 'customize'} onClose={() => store.setPanel(null)} />
      <SettingsPanel open={panel === 'settings'} onClose={() => store.setPanel(null)} />
      <MorePanel
        open={panel === 'more'}
        onClose={() => store.setPanel(null)}
        onInvite={() => setInviteOpen(true)}
      />

      <ObjectMenu onGift={openGiftSheet} />
      <MoodSheet open={moodOpen} onClose={() => setMoodOpen(false)} />
      <ActivitySheet open={activityOpen} onClose={() => setActivityOpen(false)} />
      <GiftSheet draft={giftDraft} onClose={() => setGiftDraft(null)} />
      <GiftOpenSheet />
      <InviteSheet open={inviteOpen} onClose={() => setInviteOpen(false)} />
    </div>
  );
}

function ArrivalVeil({
  name,
  day,
  phase,
  partner,
}: {
  name: string;
  day: number;
  phase: DayPhase;
  partner: MemberView | null;
}) {
  const { t, locale } = useT();
  const line = partner
    ? partner.presence.status === 'offline'
      ? t('arrival.away', {
          name: partner.displayName,
          time: partner.presence.lastSeenAt
            ? relative(partner.presence.lastSeenAt, locale)
            : t('presence.offline'),
        })
      : t('arrival.here', {
          name: partner.displayName,
          room: t(`home.room.${partner.state.room}`),
        })
    : t('arrival.alone');
  return (
    <div className="arrival" role="status" data-phase={phase}>
      <div className="arrival-inner">
        <span className="arrival-sigil">
          <Sigil size={30} />
        </span>
        <span className="arrival-kicker">BAYN · {t('home.dayCount', { count: day })}</span>
        <h2 className="arrival-name">{name}</h2>
        <span className="arrival-rule" aria-hidden="true" />
        <p className="arrival-line">{line}</p>
        <span className="arrival-phase">{t(`phase.${phase}`)}</span>
      </div>
    </div>
  );
}

function RoomMapSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useT();
  const session = useStore((state) => state.session);
  const sceneRoom = useStore((state) => state.sceneRoom);
  if (!session) return null;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('home.rooms')}
      subtitle={t('home.roomNow', { room: t(`home.room.${sceneRoom}`) })}
      variant="center"
    >
      <div className="room-map">
        {ROOM_ORDER.map((id) => {
          const current = sceneRoom === id;
          return (
            <button
              key={id}
              type="button"
              className={`room-map-item ${current ? 'current' : ''}`}
              aria-current={current ? 'true' : undefined}
              onClick={() => {
                if (!current) void store.moveTo(ENTRY[id], 'idle');
                onClose();
              }}
            >
              <span className="room-map-glyph">
                <Icon
                  name={
                    id === 'kitchen' ? 'spark' : id === 'bedroom' ? 'moon' : id === 'balcony' ? 'leaf' : 'home'
                  }
                  size={18}
                />
              </span>
              <span className="room-map-copy">
                <strong>{t(`home.room.${id}`)}</strong>
                <em>{current ? t('home.youAreHere') : ''}</em>
              </span>
              {current ? (
                <Icon name="check" size={16} />
              ) : (
                <Icon name="arrowLeft" size={15} className="more-row-arrow" />
              )}
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}

function Tab({
  icon,
  label,
  active,
  badge,
  onClick,
}: {
  icon: IconName;
  label: string;
  active: boolean;
  badge?: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`tab ${active ? 'active' : ''}`}
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      aria-label={badge ? `${label}, ${badge} unread` : label}
    >
      <span className="tab-icon">
        <Icon name={icon} size={22} />
        {badge ? <span className="tab-badge" aria-hidden="true">{badge > 9 ? '9+' : badge}</span> : null}
      </span>
      <span className="tab-label">{label}</span>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Room objects                                                        */
/* ------------------------------------------------------------------ */

function ObjectMenu({
  onGift,
}: {
  onGift: (gift: { room: RoomId; nav: string; kind: GiftKind }) => void;
}) {
  const { t } = useT();
  const selected = useStore((state) => state.selectedObject);
  const session = useStore((state) => state.session);
  const [seatPose, setSeatPose] = useState<PoseKey | null>(null);
  const object = selected ? OBJECT_BY_ID[selected] : null;

  useEffect(() => {
    setSeatPose(null);
  }, [selected]);

  if (!object || !session) return null;
  const homeConfig = session.home?.config ?? DEFAULT_HOME_CONFIG;

  function close() {
    store.closeObject();
  }

  function move(nav: string, pose: PoseKey) {
    void store.moveTo(nav, pose);
    close();
  }

  function act(interaction: string) {
    if (!object) return;
    if (interaction === 'sit' || interaction === 'rest' || interaction === 'sleep') {
      if (object.seats?.length) {
        setSeatPose(interaction === 'sleep' ? 'sleep' : interaction === 'rest' ? 'relax' : 'sit');
        return;
      }
      move(object.stand, interaction === 'sleep' ? 'sleep' : interaction === 'rest' ? 'relax' : 'sit');
      return;
    }
    if (interaction === 'stand') return move(object.stand, 'stand');
    if (interaction === 'read') return move(object.stand, 'read');
    if (interaction === 'relax') return move(object.stand, 'relax');
    if (interaction === 'affection') return move(object.stand, 'affection');
    if (interaction === 'cook') {
      toastAfter(t('object.cooked'));
      return move(object.stand, 'cook');
    }
    if (interaction === 'coffee') {
      toastAfter(t('object.madeCoffee'));
      return move(object.stand, 'sit');
    }
    if (interaction === 'tea') {
      toastAfter(t('object.madeTea'));
      return move(object.stand, 'sit');
    }
    if (interaction === 'water') {
      toastAfter(t('object.watered'));
      return move(object.stand, 'relax');
    }
    if (interaction === 'music') {
      toastAfter(t('object.record'));
      return move('l.rug', 'relax');
    }
    if (interaction === 'window') {
      toastAfter(t('object.windowView'));
      return move(object.stand, 'idle');
    }
    if (interaction === 'memories') {
      close();
      store.setPanel('memories');
      return;
    }
    if (interaction === 'open') {
      close();
      if (object.kind === 'wardrobe') store.setPanel('wardrobe');
      else store.toast(t('object.nothing'));
      return;
    }
    if (interaction === 'note') {
      close();
      onGift({ room: object.room, nav: object.stand, kind: 'note' });
      return;
    }
    if (interaction === 'gift') {
      close();
      onGift({ room: object.room, nav: object.stand, kind: 'giftbox' });
      return;
    }
    if (interaction === 'lamp') {
      const config = homeConfig;
      const order: (typeof config.lamp)[] = ['warm', 'soft', 'cool'];
      const next = order[(order.indexOf(config.lamp) + 1) % order.length];
      void store.updateHome({ config: { ...config, lamp: next } });
      store.toast(t(`customize.lamp${next === 'warm' ? 'Warm' : next === 'soft' ? 'Soft' : 'Cool'}`));
      close();
    }
  }

  function toastAfter(message: string) {
    window.setTimeout(() => store.toast(message), 900);
  }

  return (
    <Sheet open onClose={close} title={object.label} subtitle={t(`home.room.${object.room}`)}>
      {seatPose ? (
        <div className="seat-picker">
          <p className="muted small">{t('object.chooseSeat')}</p>
          <div className="seat-options">
            {(object.seats ?? []).map((seatId) => (
              <Button
                key={seatId}
                variant="secondary"
                onClick={() => move(seatId, seatPose)}
              >
                {NAV_BY_ID[seatId]?.label ?? seatId}
              </Button>
            ))}
          </div>
        </div>
      ) : (
        <div className="object-grid">
          {object.interactions.map((interaction) => (
            <button
              key={interaction}
              type="button"
              className="object-action"
              onClick={() => act(interaction)}
            >
              <span className="object-action-icon">
                <Icon name={INTERACTION_ICON[interaction] ?? 'sparkle'} size={20} />
              </span>
              <span>{t(`int.${interaction}`)}</span>
            </button>
          ))}
        </div>
      )}
    </Sheet>
  );
}

/* ------------------------------------------------------------------ */
/* Mood                                                               */
/* ------------------------------------------------------------------ */

function MoodSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useT();
  const session = useStore((state) => state.session);
  const [mood, setMood] = useState<MoodKey | null>(null);
  const [note, setNote] = useState('');
  const [visibility, setVisibility] = useState<Visibility>('shared');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !session) return;
    setMood(session.me.mood?.mood ?? null);
    setNote(session.me.mood?.note ?? '');
    setVisibility(
      session.me.mood?.visibility ??
        (session.user.settings.privacy.shareMood ? 'shared' : 'private'),
    );
    // Reset only when the sheet opens or the stored mood changes, never while typing.
  }, [open, session?.me.mood?.updatedAt, session?.me.id]);

  if (!session) return null;

  async function save() {
    if (!mood) return;
    setBusy(true);
    await store.setMood(mood, note.trim() || null, visibility);
    setBusy(false);
    onClose();
  }

  async function clear() {
    setBusy(true);
    await store.setMood(null, null, 'shared');
    setBusy(false);
    onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('home.setMood')}
      footer={
        <div className="footer-actions">
          <Button variant="ghost" onClick={() => void clear()} loading={busy}>
            {t('home.clear')}
          </Button>
          <Button variant="primary" onClick={() => void save()} disabled={!mood} loading={busy}>
            {t('common.save')}
          </Button>
        </div>
      }
    >
      <div className="mood-grid" role="radiogroup" aria-label={t('home.mood')}>
        {MOOD_KEYS.map((key) => (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={mood === key}
            className={`mood-option ${mood === key ? 'active' : ''}`}
            onClick={() => setMood(key)}
          >
            <span className="mood-swatch" style={{ background: MOOD_META[key].tone }} />
            <span>{t(`mood.${key}`)}</span>
          </button>
        ))}
      </div>
      <TextArea
        label={t('home.moodNote')}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        maxLength={120}
        rows={2}
      />
      <Toggle
        checked={visibility === 'shared'}
        onChange={(value) => setVisibility(value ? 'shared' : 'private')}
        label={t('home.shareMood')}
      />
    </Sheet>
  );
}

/* ------------------------------------------------------------------ */
/* Activity                                                            */
/* ------------------------------------------------------------------ */

const DURATIONS = [
  { id: '15', label: '15' },
  { id: '30', label: '30' },
  { id: '60', label: '60' },
  { id: '120', label: '120' },
];

function ActivitySheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useT();
  const session = useStore((state) => state.session);
  const [key, setKey] = useState<ActivityKey | null>(null);
  const [custom, setCustom] = useState('');
  const [minutes, setMinutes] = useState<string | null>(null);
  const [visibility, setVisibility] = useState<Visibility>('shared');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !session) return;
    const activity = session.me.activity;
    setKey(activity?.key ?? null);
    setCustom(activity?.key === 'custom' ? (activity.label ?? '') : '');
    setMinutes(activity?.minutes ? String(activity.minutes) : null);
    setVisibility(
      activity?.visibility ??
        (session.user.settings.privacy.shareActivity ? 'shared' : 'private'),
    );
    // Reset only when the sheet opens or the stored activity changes.
  }, [open, session?.me.activity?.startedAt, session?.me.id]);

  if (!session) return null;

  async function save() {
    if (!key) return;
    setBusy(true);
    await store.setActivity(
      key,
      key === 'custom' ? custom.trim() || null : null,
      minutes ? Number(minutes) : null,
      visibility,
    );
    setBusy(false);
    onClose();
  }

  async function clear() {
    setBusy(true);
    await store.setActivity(null, null, null, 'shared');
    setBusy(false);
    onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('home.setActivity')}
      footer={
        <div className="footer-actions">
          <Button variant="ghost" onClick={() => void clear()} loading={busy}>
            {t('home.clear')}
          </Button>
          <Button variant="primary" onClick={() => void save()} disabled={!key} loading={busy}>
            {t('common.save')}
          </Button>
        </div>
      }
    >
      <div className="chips">
        {ACTIVITY_KEYS.map((activity) => (
          <button
            key={activity}
            type="button"
            className={`chip ${key === activity ? 'active' : ''}`}
            aria-pressed={key === activity}
            onClick={() => setKey(activity)}
          >
            {t(`act.${activity}`)}
          </button>
        ))}
      </div>
      {key === 'custom' ? (
        <Field
          label={t('home.customActivity')}
          value={custom}
          onChange={(event) => setCustom(event.target.value)}
          maxLength={40}
        />
      ) : null}
      <label className="control-label">{t('home.duration')}</label>
      <Chips
        options={DURATIONS}
        value={minutes}
        onChange={setMinutes}
        label={t('home.duration')}
      />
      <Toggle
        checked={visibility === 'shared'}
        onChange={(value) => setVisibility(value ? 'shared' : 'private')}
        label={t('home.shareMood')}
      />
    </Sheet>
  );
}

/* ------------------------------------------------------------------ */
/* Gifts                                                              */
/* ------------------------------------------------------------------ */

function GiftSheet({
  draft,
  onClose,
}: {
  draft: { room: RoomId; nav: string; kind: GiftKind } | null;
  onClose: () => void;
}) {
  const { t } = useT();
  const online = useStore((state) => state.online);
  const [kind, setKind] = useState<GiftKind>('note');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!draft) return;
    setKind(draft.kind);
    setNote('');
  }, [draft]);

  if (!draft) return null;

  async function leave() {
    if (!draft) return;
    setBusy(true);
    const ok = await store.leaveGift({
      kind,
      note: note.trim() || null,
      room: draft.room,
      nav: draft.nav,
    });
    setBusy(false);
    if (ok) {
      store.toast(t('gift.leftToast'));
      onClose();
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={t('gift.title')}
      subtitle={t(`home.room.${draft.room}`)}
      footer={
        <Button variant="primary" block loading={busy} disabled={!online} onClick={() => void leave()}>
          {t('gift.leave')}
        </Button>
      }
    >
      <p className="muted">{t('gift.body')}</p>
      <div className="chips">
        {GIFT_KINDS.map((item) => (
          <button
            key={item}
            type="button"
            className={`chip ${kind === item ? 'active' : ''}`}
            aria-pressed={kind === item}
            onClick={() => setKind(item)}
          >
            {t(`gift.kind.${item}`)}
          </button>
        ))}
      </div>
      <TextArea
        label={t('gift.note')}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        maxLength={240}
        rows={3}
        hint={t('common.optional')}
      />
    </Sheet>
  );
}

function GiftOpenSheet() {
  const { t } = useT();
  const selected = useStore((state) => state.selectedGift);
  const gifts = useStore((state) => state.gifts);
  const session = useStore((state) => state.session);
  const gift = gifts.find((entry) => entry.id === selected);
  if (!gift || !session) return null;
  const incoming = gift.toId === session.me.id;
  const fromName =
    gift.fromId === session.me.id
      ? t('common.you')
      : (session.partner?.displayName ?? t('home.partnerMissing'));
  const opened = gift.openedAt !== null;

  return (
    <Sheet
      open
      onClose={() => store.selectGift(null)}
      title={`${t('gift.from')} ${fromName}`}
      subtitle={opened ? t('gift.opened') : t('gift.waitingFor')}
      footer={
        incoming && !opened ? (
          <Button variant="primary" block icon="gift" onClick={() => void store.openGift(gift.id)}>
            {t('gift.open')}
          </Button>
        ) : (
          <Button variant="ghost" block onClick={() => store.selectGift(null)}>
            {t('common.close')}
          </Button>
        )
      }
    >
      <div className="gift-card">
        <span className="gift-kind">{t(`gift.kind.${gift.kind}`)}</span>
        {gift.note ? <blockquote className="gift-note">“{gift.note}”</blockquote> : null}
        <span className="muted small">
          {t(`home.room.${gift.room}`)} · {shortDate(gift.createdAt, session.user.locale)}
        </span>
        {!incoming ? <span className="eyebrow">{t('gift.myGift')}</span> : null}
        {opened ? (
          <span className="eyebrow">
            {t('gift.openedOn', { date: shortDate(gift.openedAt ?? Date.now(), session.user.locale) })}
          </span>
        ) : null}
      </div>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ */
/* Invitation                                                          */
/* ------------------------------------------------------------------ */

function InviteSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, locale } = useT();
  const session = useStore((state) => state.session);
  const invite = useStore((state) => state.invite);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!session) return null;
  const full = Boolean(session.partner);
  const url = invite
    ? invite.url.startsWith('http')
      ? invite.url
      : `${window.location.origin}${invite.url.startsWith('/') ? '' : '/'}${invite.url}`
    : '';

  async function generate() {
    setBusy(true);
    setError('');
    try {
      await store.createInvite();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('onboarding.inviteTitle')}
      subtitle={session.home?.name}
      variant="center"
    >
      {full ? (
        <p className="muted">{t('onboarding.inviteSecond')}</p>
      ) : (
        <>
          <p className="muted">{t('home.inviteBody')}</p>
          {url ? (
            <div className="invite-link">
              <input readOnly value={url} aria-label={t('onboarding.inviteOne')} onFocus={(event) => event.currentTarget.select()} />
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  void copyText(url).then((ok) => {
                    if (ok) store.toast(t('onboarding.copied'));
                  });
                }}
              >
                {t('onboarding.copy')}
              </Button>
            </div>
          ) : null}
          {invite ? (
            <p className="muted small">
              {t('home.inviteExpires', { date: shortDate(invite.expiresAt, locale) })}
            </p>
          ) : null}
          <Button
            variant="primary"
            block
            loading={busy}
            onClick={() => {
              if (url) {
                void copyText(url).then((ok) => {
                  if (ok) store.toast(t('onboarding.copied'));
                });
              } else {
                void generate();
              }
            }}
          >
            {invite ? t('onboarding.copy') : t('onboarding.inviteOne')}
          </Button>
          {invite ? <p className="waiting-line">{t('onboarding.waiting')}</p> : null}
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
        </>
      )}
    </Sheet>
  );
}

/* ------------------------------------------------------------------ */
/* More                                                               */
/* ------------------------------------------------------------------ */

function MorePanel({
  open,
  onClose,
  onInvite,
}: {
  open: boolean;
  onClose: () => void;
  onInvite: () => void;
}) {
  const { t, locale } = useT();
  const session = useStore((state) => state.session);
  const memories = useStore((state) => state.memories);
  const wishes = useStore((state) => state.wishes);
  const rituals = useStore((state) => state.rituals);
  if (!session) return null;
  const days = Math.max(
    1,
    Math.floor((Date.now() - (session.home?.createdAt ?? Date.now())) / 86_400_000) + 1,
  );
  const formatter = new Intl.NumberFormat(locale);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('more.title')}
      variant="side"
      subtitle={session.home?.name}
    >
      <div className="more-profile">
        <Avatar appearance={session.me.character?.appearance} name={session.me.displayName} size={58} />
        <div className="more-profile-copy">
          <span className="eyebrow">{t('more.personalCorner')}</span>
          <strong>{session.me.character?.name ?? session.me.displayName}</strong>
          <span className="more-email">{session.user.email}</span>
        </div>
      </div>
      <div className="more-stats" aria-label={t('more.atAGlance')}>
        <span>
          <strong>{formatter.format(memories.length)}</strong>
          <em>{t('more.moments')}</em>
        </span>
        <span>
          <strong>{formatter.format(wishes.filter((wish) => wish.status === 'open').length)}</strong>
          <em>{t('more.wishes')}</em>
        </span>
        <span>
          <strong>{formatter.format(rituals.length)}</strong>
          <em>{t('more.rituals')}</em>
        </span>
        <span>
          <strong>{formatter.format(days)}</strong>
          <em>{t('more.days')}</em>
        </span>
      </div>
      <div className="more-list">
        <MoreRow icon="person" label={t('nav.wardrobe')} onClick={() => store.setPanel('wardrobe')} />
        <MoreRow icon="home" label={t('home.customize')} onClick={() => store.setPanel('customize')} />
        <MoreRow icon="settings" label={t('home.settings')} onClick={() => store.setPanel('settings')} />
        {!session.partner ? (
          <MoreRow icon="gift" label={t('more.invite')} onClick={onInvite} />
        ) : null}
        <MoreRow icon="logout" label={t('more.signOut')} onClick={() => void store.signOut()} />
      </div>
      <section className="about">
        <span className="about-mark">
          <Sigil size={24} />
        </span>
        <div>
          <span className="eyebrow">{t('more.about')}</span>
          <p className="muted small">{t('more.aboutBody')}</p>
          <span className="muted small about-private">{t('app.private')}</span>
        </div>
      </section>
    </Sheet>
  );
}

function MoreRow({ icon, label, onClick }: { icon: IconName; label: string; onClick: () => void }) {
  return (
    <button type="button" className="more-row" onClick={onClick}>
      <span className="more-row-icon">
        <Icon name={icon} size={19} />
      </span>
      <span>{label}</span>
      <Icon name="arrowLeft" size={15} className="more-row-arrow" />
    </button>
  );
}

