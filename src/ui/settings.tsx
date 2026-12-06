import { useEffect, useState } from 'react';
import type { Locale, UserSettings } from '../../shared/types';
import { api } from '../lib/api';
import { useT } from '../lib/i18n';
import { store, useStore } from '../lib/store';
import { Avatar, Button, Field, Icon, Segmented, Sheet, Toggle } from './common';

export function SettingsPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useT();
  const session = useStore((state) => state.session);
  const [name, setName] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [password, setPassword] = useState('');

  useEffect(() => {
    if (!session) return;
    setName(session.user.displayName);
  }, [session?.user.displayName]);

  if (!session) return null;
  const settings = session.user.settings;

  function saveSettings(next: UserSettings) {
    void store.updateProfile({ settings: next }).catch((caught: unknown) => {
      store.toast(caught instanceof Error ? caught.message : t('error.generic'));
    });
  }

  async function saveName() {
    if (!name.trim()) return;
    setSavingName(true);
    try {
      await store.updateProfile({ displayName: name.trim() });
      store.toast(t('settings.profileSaved'));
    } catch (caught) {
      store.toast(caught instanceof Error ? caught.message : t('error.generic'));
    } finally {
      setSavingName(false);
    }
  }

  async function exportData() {
    setBusyAction('export');
    setError('');
    try {
      const data = await api<unknown>('/api/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `bayn-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      store.toast(t('settings.exported'));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('error.generic'));
    } finally {
      setBusyAction(null);
    }
  }

  async function leaveHome() {
    setBusyAction('leave');
    setError('');
    try {
      await store.leaveHome();
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('error.generic'));
    } finally {
      setBusyAction(null);
    }
  }

  async function deleteAccount() {
    if (!password) return;
    setBusyAction('delete');
    setError('');
    try {
      await store.deleteAccount(password);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('error.generic'));
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('settings.title')}
      subtitle={t('settings.privateSpace')}
      variant="side"
    >
      <div className="settings-profile">
        <Avatar
          appearance={session.me.character?.appearance}
          name={session.user.displayName}
          size={54}
        />
        <div>
          <strong>{session.me.character?.name ?? session.user.displayName}</strong>
          <span>{session.user.email}</span>
        </div>
        <span className="settings-profile-seal">
          <Icon name="lock" size={12} />
          {t('settings.privateAccount')}
        </span>
      </div>
      <section className="settings-section">
        <h3>{t('settings.profile')}</h3>
        <div className="name-row">
          <Field
            label={t('auth.name')}
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={40}
          />
          <Button
            variant="secondary"
            loading={savingName}
            disabled={!name.trim() || name.trim() === session.user.displayName}
            onClick={() => void saveName()}
          >
            {t('common.save')}
          </Button>
        </div>
        <div className="settings-row settings-language">
          <span className="control-label">{t('settings.language')}</span>
          <Segmented<Locale>
            options={[
              { id: 'en', label: t('settings.english') },
              { id: 'ar', label: t('settings.arabic') },
              { id: 'de', label: t('settings.german') },
            ]}
            value={session.user.locale}
            onChange={(locale) => {
              void store.updateProfile({ locale }).catch((caught: unknown) =>
                store.toast(caught instanceof Error ? caught.message : t('error.generic')),
              );
            }}
            label={t('settings.language')}
          />
        </div>
        <p className="muted small">{t('settings.languageHint')}</p>
      </section>

      <section className="settings-section">
        <h3>{t('settings.notifications')}</h3>
        <Toggle
          checked={settings.notifications.ambientBubbles}
          onChange={(value) =>
            saveSettings({
              ...settings,
              notifications: { ...settings.notifications, ambientBubbles: value },
            })
          }
          label={t('settings.ambient')}
        />
        <Toggle
          checked={settings.notifications.sounds}
          onChange={(value) =>
            saveSettings({ ...settings, notifications: { ...settings.notifications, sounds: value } })
          }
          label={t('settings.sounds')}
        />
      </section>

      <section className="settings-section">
        <h3>{t('settings.privacy')}</h3>
        <Toggle
          checked={settings.privacy.shareMood}
          onChange={(value) =>
            saveSettings({ ...settings, privacy: { ...settings.privacy, shareMood: value } })
          }
          label={t('settings.shareMood')}
        />
        <Toggle
          checked={settings.privacy.shareActivity}
          onChange={(value) =>
            saveSettings({ ...settings, privacy: { ...settings.privacy, shareActivity: value } })
          }
          label={t('settings.shareActivity')}
        />
        <Toggle
          checked={settings.privacy.shareVirtualRoom}
          onChange={(value) =>
            saveSettings({ ...settings, privacy: { ...settings.privacy, shareVirtualRoom: value } })
          }
          label={t('settings.shareRoom')}
        />
        <p className="privacy-note">
          <Icon name="lock" size={14} />
          <span>{t('settings.privacyNote')}</span>
        </p>
      </section>

      <section className="settings-section">
        <h3>{t('settings.motion')}</h3>
        <Segmented
          options={[
            { id: 'system', label: t('settings.motionSystem') },
            { id: 'always', label: t('settings.motionAlways') },
            { id: 'never', label: t('settings.motionNever') },
          ]}
          value={settings.reducedMotion}
          onChange={(value) => saveSettings({ ...settings, reducedMotion: value })}
          label={t('settings.motion')}
        />
      </section>

      <section className="settings-section">
        <h3>{t('settings.data')}</h3>
        <p className="muted small">{t('settings.exportBody')}</p>
        <Button
          variant="secondary"
          icon="download"
          loading={busyAction === 'export'}
          onClick={() => void exportData()}
        >
          {t('settings.export')}
        </Button>
      </section>

      <section className="settings-section danger-zone">
        <h3>{t('settings.danger')}</h3>
        <p className="muted small">{t('settings.leaveBody')}</p>
        {confirmLeave ? (
          <div className="confirm-box">
            <p>{t('settings.confirmLeave')}</p>
            <div className="form-row">
              <Button variant="ghost" size="sm" onClick={() => setConfirmLeave(false)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="danger"
                size="sm"
                loading={busyAction === 'leave'}
                onClick={() => void leaveHome()}
              >
                {t('settings.leaveConfirm')}
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="ghost" onClick={() => setConfirmLeave(true)}>
            {t('settings.leave')}
          </Button>
        )}
        <p className="muted small">{t('settings.deleteBody')}</p>
        {confirmDelete ? (
          <div className="confirm-box">
            <p>{t('settings.confirmDelete')}</p>
            <Field
              label={t('settings.passwordConfirm')}
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
            />
            <div className="form-row">
              <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="danger"
                size="sm"
                loading={busyAction === 'delete'}
                disabled={!password}
                onClick={() => void deleteAccount()}
              >
                {t('settings.deleteConfirm')}
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="ghost" onClick={() => setConfirmDelete(true)}>
            {t('settings.delete')}
          </Button>
        )}
        <p className="muted small">{t('settings.dangerHint')}</p>
      </section>

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}

      <Button variant="secondary" icon="logout" block onClick={() => void store.signOut()}>
        {t('auth.signOut')}
      </Button>
      <p className="muted small signed-in">
        {t('settings.signedInAs')} {session.user.email}
      </p>
    </Sheet>
  );
}
