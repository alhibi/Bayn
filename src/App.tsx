import { Component, lazy, Suspense, useEffect, useRef, type ReactNode } from 'react';
import type { Locale } from '../shared/types';
import { I18nProvider, useT } from './lib/i18n';
import { panelFromHistoryState, planOverlayTransition } from './lib/overlay-history';
import { store, useStore, type Panel } from './lib/store';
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
    if (saved === 'ar' || saved === 'en' || saved === 'de') return saved;
  } catch {
    /* private mode */
  }
  const preferred =
    typeof navigator !== 'undefined' ? navigator.language.toLowerCase() : '';
  if (preferred.startsWith('ar')) return 'ar';
  if (preferred.startsWith('de')) return 'de';
  return 'en';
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

  // One history entry per open overlay. Switching panels replaces it instead
  // of stacking entries; closing through the UI consumes it with Back.
  const appliedPanel = useRef<string | null>(null);

  // A reload closes the visible overlay, so a persisted overlay entry would
  // otherwise make the first Back press do nothing visible.
  useEffect(() => {
    const state = window.history.state as { baynOverlay?: unknown } | null;
    if (state && typeof state === 'object' && state.baynOverlay === true) {
      window.history.replaceState({ baynOverlay: false }, '');
    }
  }, []);

  useEffect(() => {
    if (panel === appliedPanel.current) return;
    const previous = appliedPanel.current;
    appliedPanel.current = panel;
    const state = window.history.state as { baynOverlay?: unknown } | null;
    const hasEntry = Boolean(state && typeof state === 'object' && state.baynOverlay === true);
    const action = planOverlayTransition(previous, panel, hasEntry);
    if (action === 'push') {
      window.history.pushState({ baynOverlay: true, baynPanel: panel }, '');
    } else if (action === 'replace') {
      window.history.replaceState({ baynOverlay: true, baynPanel: panel }, '');
    } else if (action === 'back') {
      window.history.back();
    }
  }, [panel]);

  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      const next = panelFromHistoryState(event.state) as Panel;
      // The panel change came from history, so the effect above must not
      // perform another navigation for it.
      appliedPanel.current = next;
      store.setPanel(next);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // No optimistic blob URL may outlive the mounted app.
  useEffect(() => () => store.releaseMedia(), []);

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

