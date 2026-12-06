import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { Appearance, Locale, MessageView } from '../../shared/types';
import { EMPTY_RECORDER_STATE, normalizePeaks, VoiceRecorder, type RecorderState } from '../lib/audio';
import { clock, dayLabel, duration } from '../lib/format';
import { useT, type I18n } from '../lib/i18n';
import { store, useStore, type UiMessage } from '../lib/store';
import {
  Avatar,
  Button,
  EmptyState,
  Field,
  Icon,
  IconButton,
  PresenceDot,
  Sheet,
  TextArea,
} from './common';

const REACTIONS = ['❤️', '😂', '🥹', '👏', '✨'];

function draftKey(homeId: string): string {
  return `bayn:draft:${homeId}`;
}

function readDraft(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function writeDraft(key: string, value: string): void {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    /* drafts are a convenience, not durable storage */
  }
}

/* ------------------------------------------------------------------ */
/* Voice playback                                                      */
/* ------------------------------------------------------------------ */

function VoicePlayer({ message, t }: { message: UiMessage; t: I18n['t'] }) {
  const voice = message.voice;
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [total, setTotal] = useState((voice?.durationMs ?? 0) / 1000);
  const [rate, setRate] = useState(1);
  const [failed, setFailed] = useState(false);
  const src = message.localUrl ?? (voice ? `/api/voice/${voice.id}/audio` : '');
  const peaks = useMemo(() => normalizePeaks(voice?.peaks ?? [], 32), [voice?.peaks]);
  const progress = total > 0 ? Math.min(1, position / total) : 0;

  useEffect(() => {
    setFailed(false);
    setPlaying(false);
    setPosition(0);
    setTotal((voice?.durationMs ?? 0) / 1000);
  }, [voice?.id, voice?.durationMs]);

  async function toggle() {
    const audio = audioRef.current;
    if (!audio || failed) return;
    if (playing) {
      audio.pause();
      return;
    }
    try {
      audio.playbackRate = rate;
      await audio.play();
    } catch {
      setFailed(true);
    }
  }

  function cycleRate() {
    const next = rate >= 2 ? 1 : rate === 1 ? 1.5 : 2;
    setRate(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  }

  function seekTo(ratio: number) {
    const audio = audioRef.current;
    if (!audio || !total) return;
    const safeRatio = Math.min(1, Math.max(0, ratio));
    audio.currentTime = safeRatio * total;
    setPosition(safeRatio * total);
  }

  function seek(event: React.MouseEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    seekTo((event.clientX - rect.left) / rect.width);
  }

  function seekWithKeyboard(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!total) return;
    const step = event.shiftKey ? 10 : 3;
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      event.preventDefault();
      seekTo((position + step) / total);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      event.preventDefault();
      seekTo((position - step) / total);
    } else if (event.key === 'Home') {
      event.preventDefault();
      seekTo(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      seekTo(1);
    }
  }

  return (
    <div className={`voice-msg ${failed ? 'has-error' : ''}`}>
      <button
        type="button"
        className="voice-play"
        aria-label={playing ? t('chat.pause') : t('chat.preview')}
        onClick={() => void toggle()}
      >
        <Icon name={playing ? 'pause' : 'play'} size={16} />
      </button>
      <div className="voice-body">
        <div
          className="voice-wave"
          onClick={seek}
          onKeyDown={seekWithKeyboard}
          role="slider"
          tabIndex={0}
          aria-label={t('chat.seek')}
          aria-valuemin={0}
          aria-valuemax={Math.round(total)}
          aria-valuenow={Math.round(position)}
        >
          {peaks.map((peak, index) => (
            <span
              key={index}
              className={index / peaks.length <= progress ? 'on' : ''}
              style={{ height: `${5 + peak * 24}px` }}
            />
          ))}
        </div>
        <div className="voice-meta">
          <span>{failed ? t('chat.voiceUnavailable') : `${duration(position * 1000)} / ${duration(total * 1000)}`}</span>
          <button type="button" className="rate-btn" onClick={cycleRate} aria-label={t('chat.playbackSpeed')}>
            {rate}×
          </button>
        </div>
      </div>
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onTimeUpdate={(event) => setPosition(event.currentTarget.currentTime)}
        onLoadedMetadata={(event) => {
          const value = event.currentTarget.duration;
          if (Number.isFinite(value) && value > 0) setTotal(value);
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setPosition(0);
        }}
        onError={() => setFailed(true)}
        hidden
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* One message                                                         */
/* ------------------------------------------------------------------ */

interface RowProps {
  message: UiMessage;
  mine: boolean;
  meId: string;
  senderName: string;
  appearance: Appearance | null | undefined;
  locale: Locale;
  t: I18n['t'];
  onReact: (emoji: string) => void;
  onDelete: () => void;
  onSave: () => void;
  onRetry: () => void;
}

function MessageRow({
  message,
  mine,
  meId,
  senderName,
  appearance,
  locale,
  t,
  onReact,
  onDelete,
  onSave,
  onRetry,
}: RowProps) {
  const [actions, setActions] = useState(false);
  const deleted = message.deletedAt !== null;

  if (message.kind === 'system') {
    return (
      <div className="msg-system" role="note">
        {message.body}
      </div>
    );
  }

  return (
    <article className={`msg ${mine ? 'mine' : 'theirs'} ${deleted ? 'deleted' : ''}`}>
      {!mine ? <Avatar appearance={appearance} name={senderName} size={28} className="msg-avatar" /> : null}
      <div className="msg-column">
        {!mine ? <span className="msg-sender">{senderName}</span> : null}
        <div className="msg-bubble">
          {deleted ? (
            <span className="msg-deleted">{t('chat.deleted')}</span>
          ) : message.kind === 'voice' ? (
            <VoicePlayer message={message} t={t} />
          ) : (
            <p className="msg-text">{message.body}</p>
          )}
          <div className="msg-meta">
            <time dateTime={new Date(message.createdAt).toISOString()}>{clock(message.createdAt, locale)}</time>
            {mine ? (
              message.pending === 'sending' ? (
                <span className="msg-status">{t('chat.sending')}</span>
              ) : message.pending === 'failed' ? (
                <button type="button" className="msg-failed" onClick={onRetry}>
                  {t('chat.failed')} · {t('chat.tapToRetry')}
                </button>
              ) : (
                <span className="msg-status">{t('chat.sent')}</span>
              )
            ) : null}
            {!deleted ? (
              <button
                type="button"
                className="msg-more"
                aria-label={t('chat.actions')}
                aria-expanded={actions}
                onClick={() => setActions((value) => !value)}
              >
                <Icon name="more" size={15} />
              </button>
            ) : null}
          </div>
        </div>

        {message.reactions.length ? (
          <div className="reactions">
            {message.reactions.map((reaction) => (
              <button
                key={reaction.emoji}
                type="button"
                className={`reaction ${reaction.userIds.includes(meId) ? 'mine' : ''}`}
                onClick={() => onReact(reaction.emoji)}
                aria-label={`${reaction.emoji} ${reaction.userIds.length}`}
              >
                <span>{reaction.emoji}</span>
                <em>{reaction.userIds.length}</em>
              </button>
            ))}
          </div>
        ) : null}

        {actions ? (
          <div className="msg-actions">
            <div className="msg-react-row">
              {REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  className="react-choice"
                  aria-label={`${t('chat.react')} ${emoji}`}
                  onClick={() => {
                    onReact(emoji);
                    setActions(false);
                  }}
                >
                  {emoji}
                </button>
              ))}
            </div>
            <div className="msg-action-links">
              <button
                type="button"
                onClick={() => {
                  onSave();
                  setActions(false);
                }}
              >
                {t('chat.saveMemory')}
              </button>
              <button type="button" className="danger-link" onClick={onDelete}>
                {t('common.delete')}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </article>
  );
}

/* ------------------------------------------------------------------ */
/* Conversation panel                                                  */
/* ------------------------------------------------------------------ */

export function ChatPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, locale } = useT();
  const session = useStore((state) => state.session);
  const messages = useStore((state) => state.messages);
  const hasMore = useStore((state) => state.hasMore);
  const loadingOlder = useStore((state) => state.loadingOlder);
  const typingAt = useStore((state) => state.typingAt);
  const online = useStore((state) => state.online);
  const [draft, setDraft] = useState('');
  const [recording, setRecording] = useState(false);
  const [recState, setRecState] = useState<RecorderState>({ ...EMPTY_RECORDER_STATE });
  const [sending, setSending] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [memoryFor, setMemoryFor] = useState<UiMessage | null>(null);
  const [memoryTitle, setMemoryTitle] = useState('');
  const [memoryBody, setMemoryBody] = useState('');
  const [memoryBusy, setMemoryBusy] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const recorderRef = useRef<VoiceRecorder | null>(null);
  const nearBottom = useRef(true);
  const lastTyping = useRef(0);
  const homeId = session?.home?.id ?? 'none';
  const key = draftKey(homeId);

  useEffect(() => {
    if (!open) return;
    setDraft(readDraft(key));
  }, [open, key]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => writeDraft(key, draft), 250);
    return () => window.clearTimeout(timer);
  }, [draft, key, open]);

  useEffect(() => {
    if (!open) return;
    setAtBottom(true);
    const timer = window.setTimeout(() => {
      bottomRef.current?.scrollIntoView({ block: 'end' });
    }, 40);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (nearBottom.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, open]);

  useEffect(() => {
    if (!open) return;
    void store.markRead();
  }, [open, messages.length]);

  useEffect(() => {
    if (!recording) return;
    const recorder = new VoiceRecorder();
    recorderRef.current = recorder;
    const unsubscribe = recorder.subscribe(setRecState);
    void recorder.start();
    return () => {
      unsubscribe();
      recorder.discard();
      if (recorderRef.current === recorder) recorderRef.current = null;
    };
  }, [recording]);

  // Closing the conversation is a recording boundary. A hidden microphone
  // behind a dismissed panel is never acceptable, so the take is discarded.
  useEffect(() => {
    if (open) return;
    const recorder = recorderRef.current;
    if (!recorder) return;
    const wasRecording =
      recorder.value.status === 'recording' || recorder.value.status === 'paused';
    recorder.discard();
    recorderRef.current = null;
    setRecState({ ...EMPTY_RECORDER_STATE });
    setRecording(false);
    if (wasRecording) store.toast('chat:recordingDiscarded');
  }, [open]);

  useEffect(() => {
    if (!recording) return;
    const discardForPrivacy = () => {
      const recorder = recorderRef.current;
      if (!recorder) return;
      const wasRecording =
        recorder.value.status === 'recording' || recorder.value.status === 'paused';
      recorder.discard();
      recorderRef.current = null;
      setRecState({ ...EMPTY_RECORDER_STATE });
      setRecording(false);
      if (wasRecording) store.toast('chat:recordingDiscarded');
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') discardForPrivacy();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', discardForPrivacy);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', discardForPrivacy);
    };
  }, [recording]);

  useEffect(() => {
    if (!recState.error) return;
    if (recState.error === 'microphone') store.toast(t('chat.micDenied'));
    else if (recState.error === 'limit') store.toast(t('chat.recordingLimit'));
    else store.toast(t('chat.failed'));
    if (recState.error !== 'limit') setRecording(false);
  }, [recState.error, t]);

  useEffect(() => {
    const element = inputRef.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 132)}px`;
  }, [draft, open]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const onScroll = () => {
      const bottom = list.scrollHeight - list.scrollTop - list.clientHeight < 140;
      nearBottom.current = bottom;
      setAtBottom(bottom);
    };
    list.addEventListener('scroll', onScroll, { passive: true });
    return () => list.removeEventListener('scroll', onScroll);
  }, []);

  if (!session?.home) return null;
  const me = session.me;
  const partner = session.partner;
  const typing = typingAt !== null && Date.now() - typingAt < 3200;
  const partnerMood = partner?.mood ? t(`mood.${partner.mood.mood}`) : null;
  const partnerActivity = partner?.activity
    ? partner.activity.key === 'custom' && partner.activity.label
      ? partner.activity.label
      : t(`act.${partner.activity.key}`)
    : null;
  const partnerContext = [
    partner
      ? partner.state.hidden
        ? t('presence.privateRoom')
        : t(`home.room.${partner.state.room}`)
      : null,
    partnerMood,
    partnerActivity,
  ]
    .filter(Boolean)
    .join(' · ');

  function scrollToLatest() {
    nearBottom.current = true;
    setAtBottom(true);
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }

  function onDraftChange(value: string) {
    setDraft(value);
    const now = Date.now();
    if (value && now - lastTyping.current > 2500 && online) {
      lastTyping.current = now;
      store.typing();
    }
  }

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    writeDraft(key, '');
    nearBottom.current = true;
    await store.sendMessage(text);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submit();
    }
  }

  async function sendRecording() {
    const recorder = recorderRef.current;
    const value = recorder?.value;
    // A discarded, empty or zero-duration take is not sendable.
    if (!value?.blob || value.blob.size === 0 || value.durationMs <= 0) return;
    setSending(true);
    nearBottom.current = true;
    try {
      await store.sendVoice(value.blob, value.durationMs, value.peaks);
    } finally {
      setSending(false);
      setRecording(false);
    }
  }

  function beginMemory(message: UiMessage) {
    setMemoryFor(message);
    const fallback = message.kind === 'voice' ? t('chat.voice') : (message.body ?? '').slice(0, 60);
    setMemoryTitle(fallback);
    setMemoryBody(message.kind === 'text' ? (message.body ?? '') : '');
  }

  async function saveMemory(event: FormEvent) {
    event.preventDefault();
    if (!memoryFor || !memoryTitle.trim()) return;
    setMemoryBusy(true);
    const saved = await store.saveMemory({
      title: memoryTitle.trim(),
      body: memoryBody.trim() || null,
      room: me.state.room,
      messageId: memoryFor.id.startsWith('local:') ? null : memoryFor.id,
    });
    setMemoryBusy(false);
    if (saved) {
      store.toast(t('chat.memorySaved'));
      setMemoryFor(null);
    }
  }

  const rows: React.ReactNode[] = [];
  let currentDay = '';
  for (const message of messages) {
    const label = dayLabel(message.createdAt, locale);
    if (label !== currentDay) {
      rows.push(
        <div className="day-sep" key={`day-${message.createdAt}-${label}`}>
          <span>{label}</span>
        </div>,
      );
      currentDay = label;
    }
    const mine = message.senderId === me.id;
    rows.push(
      <MessageRow
        key={message.id}
        message={message}
        mine={mine}
        meId={me.id}
        senderName={mine ? session.user.displayName : (partner?.displayName ?? '—')}
        appearance={mine ? me.character?.appearance : partner?.character?.appearance}
        locale={locale}
        t={t}
        onReact={(emoji) => void store.toggleReaction(message.id, emoji)}
        onDelete={() => setDeleteTarget(message.id)}
        onSave={() => beginMemory(message)}
        onRetry={() => {
          if (message.clientId) void store.retryMessage(message.clientId);
        }}
      />,
    );
  }

  const voiceBars = recState.peaks.slice(-40);
  const recordingUi = (
    <div className="recorder">
      <div className="recorder-head">
        <span className={`rec-dot ${recState.status === 'paused' ? 'paused' : ''}`} />
        <strong>{recState.status === 'paused' ? t('chat.pause') : t('chat.recording')}</strong>
        <span className="rec-time">{duration(recState.durationMs)}</span>
      </div>
      <div className="rec-wave" aria-hidden="true">
        {(voiceBars.length ? voiceBars : Array.from({ length: 24 }, () => 0.16)).map((peak, index) => (
          <span key={index} style={{ height: `${4 + peak * 30}px` }} />
        ))}
      </div>
      {recState.url && recState.blob ? (
        <audio className="rec-audio" src={recState.url} controls preload="metadata" />
      ) : null}
      <div className="recorder-actions">
        {recState.blob ? (
          <>
            <Button size="sm" variant="ghost" onClick={() => setRecording(false)}>
              {t('common.discard')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              icon="send"
              loading={sending}
              onClick={() => void sendRecording()}
            >
              {t('chat.sendVoice')}
            </Button>
          </>
        ) : (
          <>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                if (recState.status === 'recording') recorderRef.current?.pause();
                else recorderRef.current?.resume();
              }}
            >
              {recState.status === 'paused' ? t('chat.resume') : t('chat.pause')}
            </Button>
            <Button size="sm" variant="primary" onClick={() => recorderRef.current?.stop()}>
              {t('chat.stop')}
            </Button>
          </>
        )}
      </div>
    </div>
  );

  const composer = (
    <div className="composer-wrap">
      {!online ? <p className="composer-note">{t('connection.offlineHint')}</p> : null}
      {!recording && online ? <p className="composer-hint">{t('chat.enterHint')}</p> : null}
      {recording ? (
        recordingUi
      ) : (
        <form className="composer" onSubmit={(event) => void submit(event)}>
          <textarea
            ref={inputRef}
            className="composer-input"
            value={draft}
            rows={1}
            maxLength={2000}
            placeholder={t('chat.placeholder')}
            aria-label={t('chat.placeholder')}
            onChange={(event) => onDraftChange(event.target.value)}
            onKeyDown={onKeyDown}
          />
          <IconButton
            icon="mic"
            label={online ? t('chat.record') : t('chat.voiceOffline')}
            disabled={!online || sending}
            onClick={() => setRecording(true)}
          />
          <button
            type="submit"
            className="send-btn"
            aria-label={t('common.send')}
            disabled={!draft.trim()}
          >
            <Icon name="send" size={20} />
          </button>
        </form>
      )}
    </div>
  );

  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        title={t('chat.title')}
        subtitle={session.home.name}
        variant="side"
        bodyClassName="chat-sheet-body"
        footer={composer}
      >
        <div className="chat">
          <div className="chat-head">
            <Avatar
              appearance={partner?.character?.appearance ?? me.character?.appearance}
              name={partner?.displayName ?? me.displayName}
              size={40}
            />
            <div className="chat-person">
              <strong>{partner?.displayName ?? t('home.partnerMissing')}</strong>
              <span className="chat-context">
                <PresenceDot status={partner?.presence.status ?? 'offline'} />
                {partnerContext ? <span>· {partnerContext}</span> : null}
              </span>
            </div>
            {typing ? (
              <span className="typing" aria-live="polite">
                <span className="typing-dots" aria-hidden="true"><i /><i /><i /></span>
                {t('home.typing')}
              </span>
            ) : null}
          </div>
          {!partner ? <p className="chat-note">{t('chat.waitingPartner')}</p> : null}
          <div
            className="chat-list"
            ref={listRef}
            role="log"
            aria-live="polite"
            aria-relevant="additions text"
            aria-label={t('chat.title')}
          >
            {hasMore ? (
              <Button
                size="sm"
                variant="ghost"
                block
                loading={loadingOlder}
                onClick={() => void store.loadOlder()}
              >
                {t('chat.older')}
              </Button>
            ) : null}
            {messages.length === 0 ? (
              <EmptyState
                icon="chat"
                title={t('chat.empty')}
                body={partner ? t('chat.emptyPartner') : undefined}
                action={
                  <Button
                    size="sm"
                    variant="secondary"
                    icon="edit"
                    onClick={() => inputRef.current?.focus()}
                  >
                    {t('chat.writeFirst')}
                  </Button>
                }
              />
            ) : (
              rows
            )}
            <div ref={bottomRef} />
          </div>
          {!atBottom && messages.length ? (
            <button
              type="button"
              className="chat-jump"
              onClick={scrollToLatest}
              aria-label={t('chat.latest')}
            >
              <Icon name="arrowDown" size={14} />
              {t('chat.latest')}
            </button>
          ) : null}
        </div>
      </Sheet>

      <Sheet
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title={t('chat.deleteConfirm')}
        variant="center"
        footer={
          <div className="footer-actions">
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (deleteTarget) void store.deleteMessage(deleteTarget);
                setDeleteTarget(null);
              }}
            >
              {t('common.delete')}
            </Button>
          </div>
        }
      >
        <p className="muted">{t('chat.deleted')}</p>
      </Sheet>

      <Sheet
        open={memoryFor !== null}
        onClose={() => setMemoryFor(null)}
        title={t('memories.save')}
        variant="center"
        footer={
          <div className="footer-actions">
            <Button variant="ghost" onClick={() => setMemoryFor(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              form="memory-form"
              variant="primary"
              loading={memoryBusy}
              disabled={!memoryTitle.trim()}
            >
              {t('common.save')}
            </Button>
          </div>
        }
      >
        <form id="memory-form" className="stack" onSubmit={(event) => void saveMemory(event)}>
          <Field
            label={t('memories.titleField')}
            value={memoryTitle}
            onChange={(event) => setMemoryTitle(event.target.value)}
            maxLength={90}
            required
          />
          <TextArea
            label={t('memories.bodyField')}
            value={memoryBody}
            onChange={(event) => setMemoryBody(event.target.value)}
            rows={3}
            maxLength={800}
          />
          <p className="muted small">
            {t('memories.room')}: {t(`home.room.${me.state.room}`)}
          </p>
        </form>
      </Sheet>
    </>
  );
}

export type { MessageView };
