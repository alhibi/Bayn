import { Component, lazy, Suspense, useEffect, type ReactNode } from 'react';
import type { Locale } from '../shared/types';
import { I18nProvider, useT } from './lib/i18n';
import { store, useStore } from './lib/store';
import { AuthScreen, Brand, JoinCard, Onboarding } from './ui/auth';
import { CharacterSetup } from './ui/character';
import { Button, Toast } from './ui/common';

// The apartment and all of its panels are a separate chunk. The sign-in and
// invitation screens should not download Three.js just to render a form.
const HomeScreen = lazy(() =>
  import('./ui/home').then((module) => ({ default: module.HomeScreen })),
);

let bootStarted = false;

function detectLocale(): Locale {
  try {
    const saved = localStorage.getItem('bayn:locale');
    if (saved === 'ar' || saved === 'en') return saved;
  } catch {
    /* private mode */
  }
  return typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('ar')
    ? 'ar'
    : 'en';
}

export function App() {
  const session = useStore((state) => state.session);
  const locale = session?.user.locale ?? detectLocale();
  return (
    <I18nProvider locale={locale}>
      <Boundary>
        <AppShell />
      </Boundary>
    </I18nProvider>
  );
}

function AppShell() {
  const { t, locale, dir } = useT();
  const boot = useStore((state) => state.boot);
  const error = useStore((state) => state.error);
  const session = useStore((state) => state.session);
  const joinToken = useStore((state) => state.joinToken);
  const invitePreview = useStore((state) => state.invitePreview);
  const panel = useStore((state) => state.panel);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = dir;
    try {
      localStorage.setItem('bayn:locale', locale);
    } catch {
      /* ignored */
    }
  }, [locale, dir]);

  useEffect(() => {
    if (bootStarted) return;
    bootStarted = true;
    void store.init();
  }, []);

  useEffect(() => {
    if (!panel) return;
    window.history.pushState({ baynPanel: panel }, '');
  }, [panel]);

  useEffect(() => {
    const onPop = () => {
      if (store.state.panel) store.setPanel(null);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  let content: ReactNode;
  if (boot === 'loading') {
    content = <BootScreen />;
  } else if (boot === 'error') {
    content = (
      <div className="boot-screen">
        <Brand compact />
        <h1>{t('error.title')}</h1>
        <p>{error ?? t('error.body')}</p>
        <Button variant="primary" onClick={() => window.location.reload()}>
          {t('error.reload')}
        </Button>
      </div>
    );
  } else if (boot === 'signedOut' || !session) {
    content = <AuthScreen />;
  } else if (!session.home) {
    content =
      joinToken && invitePreview ? (
        <JoinCard token={joinToken} preview={invitePreview} />
      ) : (
        <Onboarding session={session} />
      );
  } else if (!session.me.character) {
    content = <CharacterSetup />;
  } else {
    content = (
      <Suspense fallback={<BootScreen />}>
        <HomeScreen />
      </Suspense>
    );
  }

  return (
    <>
      {content}
      <Toast />
    </>
  );
}

function BootScreen() {
  const { t } = useT();
  return (
    <div className="boot-screen">
      <div className="boot-window">
        <Brand />
        <p className="boot-loading" role="status">{t('app.loading')}</p>
      </div>
      <span className="boot-line" aria-hidden="true" />
    </div>
  );
}

function CrashScreen() {
  const { t } = useT();
  return (
    <div className="boot-screen">
      <Brand compact />
      <h1>{t('error.title')}</h1>
      <p>{t('error.body')}</p>
      <Button variant="primary" onClick={() => window.location.reload()}>
        {t('error.reload')}
      </Button>
    </div>
  );
}

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('[BAYN] interface error', error);
  }

  render() {
    if (this.state.failed) return <CrashScreen />;
    return this.props.children;
  }
}

