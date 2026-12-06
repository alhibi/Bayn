import { useState, type FormEvent } from 'react';
import type {
  MemoryView,
  RitualKind,
  RitualView,
  RoomId,
  SessionView,
  WishCategory,
  WishView,
  Locale,
} from '../../shared/types';
import { RITUAL_META, RITUAL_PROMPTS, ROOM_ORDER } from '../../shared/world';
import { fullDate, shortDate } from '../lib/format';
import { useT, type I18n } from '../lib/i18n';
import { store, useStore } from '../lib/store';
import {
  Avatar,
  Button,
  EmptyState,
  Field,
  Icon,
  Segmented,
  Sheet,
  TextArea,
} from './common';

type Tab = 'moments' | 'wishlist' | 'rituals';
type StatusFilter = 'open' | 'done' | 'archived';

const WISH_CATEGORIES: WishCategory[] = [
  'place',
  'food',
  'film',
  'activity',
  'book',
  'travel',
  'dream',
];

function authorName(session: SessionView, userId: string): string {
  if (userId === session.me.id) return session.user.displayName;
  return session.partner?.displayName ?? '—';
}

function authorAppearance(session: SessionView, userId: string) {
  if (userId === session.me.id) return session.me.character?.appearance;
  return session.partner?.character?.appearance;
}

/* ------------------------------------------------------------------ */
/* Moments                                                             */
/* ------------------------------------------------------------------ */

function MomentsTab({
  session,
  memories,
  locale,
  t,
}: {
  session: SessionView;
  memories: MemoryView[];
  locale: Locale;
  t: I18n['t'];
}) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [room, setRoom] = useState<RoomId | ''>(session.me.state.room);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    const saved = await store.saveMemory({
      title: title.trim(),
      body: body.trim() || null,
      room: room || null,
    });
    setBusy(false);
    if (saved) {
      setTitle('');
      setBody('');
      setAdding(false);
    }
  }

  return (
    <div className="memory-tab">
      <div className="panel-toolbar">
        <h3>{t('memories.moments')}</h3>
        <Button size="sm" variant="secondary" icon="plus" onClick={() => setAdding((value) => !value)}>
          {t('memories.save')}
        </Button>
      </div>

      {adding ? (
        <form className="form-card" onSubmit={(event) => void save(event)}>
          <Field
            label={t('memories.titleField')}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={90}
            required
          />
          <TextArea
            label={t('memories.bodyField')}
            value={body}
            onChange={(event) => setBody(event.target.value)}
            rows={3}
            maxLength={800}
          />
          <label className="field" htmlFor="memory-room">
            <span className="field-label">{t('memories.room')}</span>
            <select
              id="memory-room"
              className="field-input"
              value={room}
              onChange={(event) => setRoom(event.target.value as RoomId | '')}
            >
              <option value="">{t('memories.noRoom')}</option>
              {ROOM_ORDER.map((id) => (
                <option key={id} value={id}>
                  {t(`home.room.${id}`)}
                </option>
              ))}
            </select>
          </label>
          <div className="form-row">
            <Button variant="ghost" onClick={() => setAdding(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={busy} disabled={!title.trim()}>
              {t('common.save')}
            </Button>
          </div>
        </form>
      ) : null}

      {memories.length === 0 ? (
        <EmptyState
          icon="book"
          title={t('memories.empty')}
          body={t('memories.emptyBody')}
          action={
            <Button size="sm" variant="secondary" icon="plus" onClick={() => setAdding(true)}>
              {t('memories.save')}
            </Button>
          }
        />
      ) : (
        <ul className="memory-list">
          {memories.map((memory) => (
            <li key={memory.id} className="memory-card">
              <div className="memory-head">
                <h4>{memory.title}</h4>
                <span className="muted small">{shortDate(memory.createdAt, locale)}</span>
              </div>
              {memory.body ? <p className="memory-body">{memory.body}</p> : null}
              <div className="memory-foot">
                <Avatar
                  appearance={authorAppearance(session, memory.createdBy)}
                  name={authorName(session, memory.createdBy)}
                  size={22}
                />
                <span className="muted small">
                  {t('memories.by', { name: authorName(session, memory.createdBy) })}
                  {memory.room ? ` · ${t(`home.room.${memory.room}`)}` : ''}
                </span>
                {memory.messageId ? <span className="pill">{t('memories.messageRef')}</span> : null}
                {memory.createdBy === session.me.id ? (
                  confirm === memory.id ? (
                    <span className="inline-confirm">
                      <button
                        type="button"
                        className="danger-link"
                        onClick={() => {
                          void store.deleteMemory(memory.id);
                          setConfirm(null);
                        }}
                      >
                        {t('common.confirm')}
                      </button>
                      <button type="button" onClick={() => setConfirm(null)}>
                        {t('common.cancel')}
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="memory-delete"
                      aria-label={t('memories.removeConfirm')}
                      onClick={() => setConfirm(memory.id)}
                    >
                      <Icon name="trash" size={15} />
                    </button>
                  )
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Wishlist                                                            */
/* ------------------------------------------------------------------ */

function WishlistTab({ wishes, locale, t }: { wishes: WishView[]; locale: Locale; t: I18n['t'] }) {
  const [status, setStatus] = useState<StatusFilter>('open');
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<WishCategory>('place');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const filtered = wishes.filter((wish) => wish.status === status);

  async function add(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    await store.addWish(title.trim(), category, notes.trim() || null);
    setBusy(false);
    setTitle('');
    setNotes('');
    setAdding(false);
    store.toast(t('memories.wishAdded'));
  }

  return (
    <div className="memory-tab">
      <div className="panel-toolbar">
        <h3>{t('memories.wishlist')}</h3>
        <Button size="sm" variant="secondary" icon="plus" onClick={() => setAdding((value) => !value)}>
          {t('memories.addWish')}
        </Button>
      </div>

      <Segmented
        options={[
          { id: 'open', label: t('memories.status.open') },
          { id: 'done', label: t('memories.status.done') },
          { id: 'archived', label: t('memories.status.archived') },
        ]}
        value={status}
        onChange={setStatus}
        label={t('memories.wishlist')}
      />

      {adding ? (
        <form className="form-card" onSubmit={(event) => void add(event)}>
          <Field
            label={t('memories.wishTitle')}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={80}
            required
          />
          <label className="field" htmlFor="wish-category">
            <span className="field-label">{t('memories.category')}</span>
            <select
              id="wish-category"
              className="field-input"
              value={category}
              onChange={(event) => setCategory(event.target.value as WishCategory)}
            >
              {WISH_CATEGORIES.map((item) => (
                <option key={item} value={item}>
                  {t(`memories.category.${item}`)}
                </option>
              ))}
            </select>
          </label>
          <TextArea
            label={t('memories.wishNotes')}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            rows={2}
            maxLength={300}
          />
          <div className="form-row">
            <Button variant="ghost" onClick={() => setAdding(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={busy} disabled={!title.trim()}>
              {t('common.add')}
            </Button>
          </div>
        </form>
      ) : null}

      {filtered.length === 0 ? (
        <EmptyState
          icon="sparkle"
          title={t('memories.wishEmpty')}
          body={t('memories.wishEmptyBody')}
          action={
            <Button size="sm" variant="secondary" icon="plus" onClick={() => setAdding(true)}>
              {t('memories.addWish')}
            </Button>
          }
        />
      ) : (
        <ul className="wish-list">
          {filtered.map((wish) => (
            <li key={wish.id} className={`wish-card status-${wish.status}`}>
              <div className="wish-head">
                <span className={`wish-mark ${wish.status}`} aria-hidden="true" />
                <div>
                  <h4>{wish.title}</h4>
                  <span className="muted small">
                    {t(`memories.category.${wish.category}`)} · {shortDate(wish.createdAt, locale)}
                  </span>
                </div>
              </div>
              {wish.notes ? <p className="memory-body">{wish.notes}</p> : null}
              <div className="wish-actions">
                {wish.status === 'open' ? (
                  <>
                    <Button
                      size="sm"
                      variant="quiet"
                      icon="check"
                      onClick={() => void store.updateWish(wish.id, { status: 'done' })}
                    >
                      {t('memories.markDone')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void store.updateWish(wish.id, { status: 'archived' })}
                    >
                      {t('memories.archive')}
                    </Button>
                  </>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void store.updateWish(wish.id, { status: 'open' })}
                  >
                    {t('memories.reopen')}
                  </Button>
                )}
                {wish.completedAt ? (
                  <span className="muted small">
                    {t('memories.done')} · {shortDate(wish.completedAt, locale)}
                  </span>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Rituals                                                             */
/* ------------------------------------------------------------------ */

function latestFor(rituals: RitualView[], kind: RitualKind): RitualView | undefined {
  return rituals
    .filter((ritual) => ritual.kind === kind)
    .sort((a, b) => b.createdAt - a.createdAt)[0];
}

function RitualsTab({
  session,
  rituals,
  t,
}: {
  session: SessionView;
  rituals: RitualView[];
  t: I18n['t'];
}) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  async function answer(kind: RitualKind) {
    const text = (drafts[kind] ?? '').trim();
    if (!text) return;
    setBusy(kind);
    await store.answerRitual(kind, text);
    setBusy(null);
    setDrafts((current) => ({ ...current, [kind]: '' }));
  }

  return (
    <div className="memory-tab">
      <div className="panel-toolbar">
        <h3>{t('memories.rituals')}</h3>
      </div>
      {!session.partner ? <p className="muted small">{t('memories.noPartner')}</p> : null}
      <ul className="ritual-list">
        {(Object.keys(RITUAL_META) as RitualKind[]).map((kind) => {
          const latest = latestFor(rituals, kind);
          const prompt = latest?.prompt ?? RITUAL_PROMPTS[kind][0];
          const entries = [...(latest?.entries ?? [])].sort((a, b) => a.at - b.at);
          const mine = entries.find((entry) => entry.userId === session.me.id);
          return (
            <li key={kind} className="ritual-card">
              <div className="ritual-head">
                <span className="eyebrow">{t(`ritual.${kind}`)}</span>
                {latest ? <span className="muted small">{shortDate(latest.createdAt, session.user.locale)}</span> : null}
              </div>
              <p className="ritual-prompt">{prompt}</p>
              {entries.length ? (
                <ul className="ritual-entries">
                  {entries.map((entry) => (
                    <li key={entry.userId}>
                      <Avatar
                        appearance={authorAppearance(session, entry.userId)}
                        name={authorName(session, entry.userId)}
                        size={24}
                      />
                      <div>
                        <span className="ritual-name">{authorName(session, entry.userId)}</span>
                        <p>{entry.text}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}
              {mine ? (
                <span className="pill done">{t('memories.ritualSaved')}</span>
              ) : (
                <form
                  className="ritual-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void answer(kind);
                  }}
                >
                  <input
                    className="field-input"
                    value={drafts[kind] ?? ''}
                    onChange={(event) =>
                      setDrafts((current) => ({ ...current, [kind]: event.target.value }))
                    }
                    placeholder={t('memories.ritualWrite')}
                    aria-label={t('memories.ritualAnswer')}
                    maxLength={280}
                  />
                  <Button
                    type="submit"
                    size="sm"
                    variant="secondary"
                    loading={busy === kind}
                    disabled={!(drafts[kind] ?? '').trim()}
                  >
                    {t('common.save')}
                  </Button>
                </form>
              )}
            </li>
          );
        })}
      </ul>
      <p className="muted small ritual-foot">
        {fullDate(Date.now(), session.user.locale)}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Panel                                                               */
/* ------------------------------------------------------------------ */

export function MemoriesPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, locale } = useT();
  const session = useStore((state) => state.session);
  const memories = useStore((state) => state.memories);
  const wishes = useStore((state) => state.wishes);
  const rituals = useStore((state) => state.rituals);
  const [tab, setTab] = useState<Tab>('moments');

  if (!session?.home) return null;

  const openWishes = wishes.filter((wish) => wish.status === 'open').length;
  const count = (value: number) => (value ? ` · ${value}` : '');

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('memories.title')}
      subtitle={t('memories.subtitle', { home: session.home.name })}
      bodyClassName="memories-body"
      variant="side"
    >
      <div className="memories-summary">
        <span>
          <strong>{memories.length}</strong>
          <em>{t('memories.moments')}</em>
        </span>
        <span>
          <strong>{openWishes}</strong>
          <em>{t('memories.openWishes')}</em>
        </span>
        <span>
          <strong>{rituals.length}</strong>
          <em>{t('memories.rituals')}</em>
        </span>
      </div>
      <Segmented
        options={[
          { id: 'moments', label: `${t('memories.moments')}${count(memories.length)}` },
          { id: 'wishlist', label: `${t('memories.wishlist')}${count(openWishes)}` },
          { id: 'rituals', label: `${t('memories.rituals')}${count(rituals.length)}` },
        ]}
        value={tab}
        onChange={setTab}
        label={t('memories.title')}
      />
      {tab === 'moments' ? (
        <MomentsTab session={session} memories={memories} locale={locale} t={t} />
      ) : tab === 'wishlist' ? (
        <WishlistTab wishes={wishes} locale={locale} t={t} />
      ) : (
        <RitualsTab session={session} rituals={rituals} t={t} />
      )}
    </Sheet>
  );
}
