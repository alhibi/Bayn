import { useState, type FormEvent } from 'react';
import type { SessionView } from '../../shared/types';
import type { InvitePreview } from '../lib/store';
import { ApiRequestError } from '../lib/api';
import { copyText } from '../lib/clipboard';
import { useT, type I18n } from '../lib/i18n';
import { store, useStore } from '../lib/store';
import { Button, Field, Icon, Sigil, Skeleton } from './common';

export function Brand({ compact = false }: { compact?: boolean }) {
  const { t } = useT();
  return (
    <div className={`brand ${compact ? 'brand-compact' : ''}`}>
      <span className="brand-lockup">
        <Sigil className="brand-sigil" size={compact ? 18 : 24} />
        <span className="brand-mark">BAYN</span>
      </span>
      <span className="brand-rule" aria-hidden="true" />
      <span className="brand-sub">{t('app.tagline')}</span>
    </div>
  );
}

function authError(error: unknown, t: I18n['t']): string {
  if (error instanceof ApiRequestError) {
    if (error.status === 401) return t('error.invalidCredentials');
    if (error.status === 409) return t('error.emailTaken');
    if (error.status === 429) return t('error.rateLimited');
    if (error.offline) return t('connection.offline');
    return error.message;
  }
  return t('error.generic');
}

function inviteProblem(preview: InvitePreview | null, t: I18n['t']): string {
  if (!preview || preview.valid) return '';
  switch (preview.reason) {
    case 'used':
      return t('error.inviteUsed');
    case 'expired':
      return t('error.inviteExpired');
    case 'full':
      return t('error.homeFull');
    default:
      return t('error.inviteInvalid');
  }
}

function extractToken(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  const match = /\/join\/([A-Za-z0-9_-]+)/.exec(trimmed);
  return match ? match[1] : trimmed.replace(/^#/, '');
}

/* ------------------------------------------------------------------ */
/* Sign in / create account                                            */
/* ------------------------------------------------------------------ */

export function AuthScreen() {
  const { t } = useT();
  const invitePreview = useStore((state) => state.invitePreview);
  const joinToken = useStore((state) => state.joinToken);
  const [mode, setMode] = useState<'signin' | 'register'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const problem = joinToken ? inviteProblem(invitePreview, t) : '';

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!email.trim() || !password) {
      setError(t('error.invalidCredentials'));
      return;
    }
    if (mode === 'register' && !name.trim()) {
      setError(t('error.characterName'));
      return;
    }
    setBusy(true);
    try {
      if (mode === 'signin') await store.signIn(email.trim(), password);
      else await store.register(email.trim(), password, name.trim());
    } catch (caught) {
      setError(authError(caught, t));
    } finally {
      setBusy(false);
    }
  }

  function switchMode(next: 'signin' | 'register') {
    setMode(next);
    setError('');
  }

  return (
    <div className="auth-screen">
      <aside className="auth-art" aria-hidden="true">
        <div className="auth-art-head">
          <span className="auth-art-kicker">BAYN · {t('app.tagline')}</span>
          <span className="auth-art-year">EST. FOR TWO</span>
        </div>
        <div className="auth-window">
          <span className="auth-window-bar" />
          <span className="auth-window-bar" />
          <span className="auth-window-light" />
          <span className="auth-window-sill" />
        </div>
        <div className="auth-art-copy">
          <p className="auth-quote">“{t('auth.quote')}”</p>
          <p className="auth-quote-sub">{t('auth.quoteSub')}</p>
        </div>
        <ul className="auth-proof">
          <li>
            <span className="auth-proof-index">I</span>
            <span>
              <strong>{t('auth.proofOne')}</strong>
              <em>{t('auth.proofOneBody')}</em>
            </span>
          </li>
          <li>
            <span className="auth-proof-index">II</span>
            <span>
              <strong>{t('auth.proofTwo')}</strong>
              <em>{t('auth.proofTwoBody')}</em>
            </span>
          </li>
          <li>
            <span className="auth-proof-index">III</span>
            <span>
              <strong>{t('auth.proofThree')}</strong>
              <em>{t('auth.proofThreeBody')}</em>
            </span>
          </li>
        </ul>
      </aside>

      <main className="auth-main">
        <div className="auth-brand-row">
          <Brand />
          <span className="auth-seal">
            <Icon name="lock" size={13} />
            {t('auth.privateSeal')}
          </span>
        </div>

        <div className="auth-card paper">
          <div className="auth-mode" role="tablist" aria-label={t('auth.chooseMode')}>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signin'}
              className={`auth-mode-tab ${mode === 'signin' ? 'active' : ''}`}
              onClick={() => switchMode('signin')}
            >
              {t('auth.signIn')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              className={`auth-mode-tab ${mode === 'register' ? 'active' : ''}`}
              onClick={() => switchMode('register')}
            >
              {t('auth.create')}
            </button>
          </div>

          {joinToken && invitePreview?.valid ? (
            <div className="auth-invite">
              <span className="auth-invite-mark" aria-hidden="true">
                <Sigil size={18} />
              </span>
              <span>
                <span className="eyebrow">{t('auth.joining')}</span>
                <strong>{invitePreview.homeName}</strong>
                <span className="auth-invite-from">
                  {t('gift.from')} {invitePreview.inviterName}
                </span>
              </span>
            </div>
          ) : null}
          {joinToken && problem ? (
            <div className="auth-invite invalid" role="alert">
              <Icon name="lock" size={16} />
              <span>{problem}</span>
            </div>
          ) : null}

          <header className="auth-form-head">
            <span className="eyebrow">{mode === 'signin' ? t('auth.returning') : t('auth.beginning')}</span>
            <h1>{mode === 'signin' ? t('auth.welcome') : t('onboarding.title')}</h1>
            <p className="auth-body">
              {mode === 'signin' ? t('auth.body') : t('auth.registerBody')}
            </p>
          </header>

          <form className="auth-form" onSubmit={submit}>
            {mode === 'register' ? (
              <Field
                label={t('auth.name')}
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoComplete="name"
                maxLength={40}
                required
              />
            ) : null}
            <Field
              label={t('auth.email')}
              type="email"
              inputMode="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              required
            />
            <Field
              label={t('auth.password')}
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              minLength={8}
              hint={mode === 'register' ? t('auth.passwordHint') : undefined}
              required
            />
            {error ? (
              <p className="form-error auth-error" role="alert">
                <span aria-hidden="true">↳</span> {error}
              </p>
            ) : null}
            <Button type="submit" variant="primary" size="lg" block loading={busy}>
              {mode === 'signin' ? t('auth.signIn') : t('auth.create')}
            </Button>
            <p className="auth-form-note">
              <Icon name="lock" size={12} />
              {t('auth.privateNote')}
            </p>
          </form>
        </div>

        <footer className="auth-footer">
          <span>{t('app.private')}</span>
          <span>{t('auth.footer')}</span>
        </footer>
      </main>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Accepting an invitation while signed in                             */
/* ------------------------------------------------------------------ */

export function JoinCard({
  token,
  preview,
}: {
  token: string;
  preview: InvitePreview | null;
}) {
  const { t } = useT();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const problem = preview ? inviteProblem(preview, t) : '';

  async function accept() {
    setError('');
    setBusy(true);
    try {
      await store.acceptInvite(token);
    } catch (caught) {
      setError(authError(caught, t));
    } finally {
      setBusy(false);
    }
  }

  function startFresh() {
    window.history.replaceState({}, '', '/');
    window.location.reload();
  }

  if (!preview) {
    return (
      <div className="gate-screen">
        <div className="gate-card paper">
          <Brand compact />
          <Skeleton lines={3} />
        </div>
      </div>
    );
  }

  return (
    <div className="gate-screen gate-screen-invite">
      <div className="gate-orbit" aria-hidden="true">
        <span />
        <span />
        <Sigil size={38} />
      </div>
      <div className="gate-card paper gate-invite-card">
        <Brand compact />
        <span className="gate-step">{t('onboarding.stepInvite')}</span>
        {preview.valid ? (
          <>
            <span className="eyebrow">{t('auth.joining')}</span>
            <h1>{preview.homeName}</h1>
            <p className="gate-body">
              {t('gift.from')} {preview.inviterName}. {t('auth.joiningBody')}
            </p>
            <Button variant="primary" size="lg" block loading={busy} onClick={() => void accept()}>
              {t('onboarding.join')}
            </Button>
          </>
        ) : (
          <>
            <span className="eyebrow">{t('auth.joining')}</span>
            <h1>{t('error.inviteInvalid')}</h1>
            <p className="gate-body">{problem}</p>
          </>
        )}
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        {!preview.valid ? (
          <Button variant="secondary" block onClick={startFresh}>
            {t('onboarding.createHome')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* First-run: create a home or join one                                */
/* ------------------------------------------------------------------ */

export function Onboarding({ session }: { session: SessionView }) {
  const { t } = useT();
  const [name, setName] = useState('');
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'create' | 'join' | null>(null);

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    setError('');
    setBusy('create');
    try {
      await store.createHome(name.trim());
    } catch (caught) {
      setError(authError(caught, t));
    } finally {
      setBusy(null);
    }
  }

  async function join(event: FormEvent) {
    event.preventDefault();
    const token = extractToken(link);
    if (!token) return;
    setError('');
    setBusy('join');
    try {
      const preview = await store.previewInvite(token);
      if (!preview.valid) {
        setError(inviteProblem(preview, t));
        return;
      }
      await store.acceptInvite(token);
    } catch (caught) {
      setError(authError(caught, t));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="gate-screen">
      <header className="gate-top">
        <Brand />
        <div className="gate-user">
          <span className="gate-user-mark" aria-hidden="true">
            {session.user.displayName.slice(0, 1).toUpperCase()}
          </span>
          <span>{session.user.displayName}</span>
          <button type="button" className="text-link" onClick={() => void store.signOut()}>
            {t('auth.signOut')}
          </button>
        </div>
      </header>
      <div className="gate-intro">
        <span className="eyebrow">{t('onboarding.firstDoor')}</span>
        <h1>{t('onboarding.title')}</h1>
        <p>{t('onboarding.firstDoorBody')}</p>
      </div>
      <div className="gate-grid">
        <section className="gate-card paper gate-card-create">
          <div className="gate-card-head">
            <span className="gate-step">{t('onboarding.stepOne')}</span>
            <Sigil size={22} />
          </div>
          <span className="eyebrow">{t('onboarding.createTitle')}</span>
          <h2>{t('onboarding.createCardTitle')}</h2>
          <p className="gate-body">{t('onboarding.createBody')}</p>
          <form onSubmit={(event) => void create(event)} className="gate-form">
            <Field
              label={t('onboarding.homeName')}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t('onboarding.homePlaceholder')}
              maxLength={48}
              required
            />
            <Button type="submit" variant="primary" size="lg" block loading={busy === 'create'}>
              {t('onboarding.createHome')}
            </Button>
          </form>
        </section>

        <section className="gate-card quiet-card gate-card-join">
          <div className="gate-card-head">
            <span className="gate-step">{t('onboarding.stepTwo')}</span>
            <span className="gate-card-icon" aria-hidden="true">
              <Icon name="gift" size={20} />
            </span>
          </div>
          <span className="eyebrow">{t('onboarding.haveCode')}</span>
          <h2>{t('onboarding.inviteOne')}</h2>
          <p className="gate-body">{t('onboarding.joinBody')}</p>
          <form onSubmit={(event) => void join(event)} className="gate-form">
            <Field
              label={t('onboarding.pasteCode')}
              value={link}
              onChange={(event) => setLink(event.target.value)}
              spellCheck={false}
              autoCapitalize="off"
            />
            <Button
              type="submit"
              variant="secondary"
              size="lg"
              block
              loading={busy === 'join'}
              disabled={!link.trim()}
            >
              {t('onboarding.join')}
            </Button>
          </form>
        </section>
      </div>
      {error ? (
        <p className="form-error gate-error" role="alert">
          {error}
        </p>
      ) : null}
      <footer className="gate-footer">
        <span>{t('app.private')}</span>
        <span>{t('onboarding.leaveHint')}</span>
      </footer>
    </div>
  );
}

export function copyInvite(url: string, t: I18n['t']) {
  void copyText(url).then((ok) => {
    if (ok) store.toast(t('onboarding.copied'));
  });
}
