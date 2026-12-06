import {
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { DEFAULT_APPEARANCE } from '../../shared/appearance';
import type { Appearance, PresenceStatus } from '../../shared/types';
import { useT, type I18n } from '../lib/i18n';
import { useStore } from '../lib/store';
import { drawPortrait } from '../scene/character-art';

/* ------------------------------------------------------------------ */
/* Icons                                                               */
/* ------------------------------------------------------------------ */

export type IconName =
  | 'home'
  | 'chat'
  | 'book'
  | 'person'
  | 'more'
  | 'close'
  | 'send'
  | 'mic'
  | 'play'
  | 'pause'
  | 'trash'
  | 'plus'
  | 'check'
  | 'heart'
  | 'settings'
  | 'gift'
  | 'lock'
  | 'arrowLeft'
  | 'download'
  | 'logout'
  | 'sun'
  | 'moon'
  | 'vocab'
  | 'sparkle'
  | 'edit'
  | 'leaf'
  | 'arrowDown'
  | 'clock'
  | 'spark';

/* ------------------------------------------------------------------ */
/* Sigil                                                               */
/* ------------------------------------------------------------------ */

/** The house mark: one arch, one threshold, one small light. */
export function Sigil({ size = 22, className }: { size?: number; className?: string }) {
  return (
    <svg
      className={`sigil ${className ?? ''}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M4.25 20V11.1A7.75 7.75 0 0 1 19.75 11.1V20" stroke="currentColor" strokeWidth="1.15" />
      <path d="M8.1 20v-8.2a3.9 3.9 0 0 1 7.8 0V20" stroke="currentColor" strokeWidth="0.85" opacity="0.62" />
      <path d="M11.1 20h1.8" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" />
    </svg>
  );
}

const ICON_PATHS: Record<IconName, ReactNode> = {
  home: (
    <>
      <path d="M4 11.2 12 4l8 7.2" />
      <path d="M6.5 10v9.5h11V10" />
      <path d="M10 19.5v-5h4v5" />
    </>
  ),
  chat: (
    <>
      <path d="M4.5 6.5h15v10h-8l-4.5 3v-3H4.5z" />
      <path d="M8 10.5h8M8 13.5h5" />
    </>
  ),
  book: (
    <>
      <path d="M5 5.5h6.5a2.5 2.5 0 0 1 2.5 2.5v11a2 2 0 0 0-2-2H5z" />
      <path d="M19 5.5h-6.5A2.5 2.5 0 0 0 10 8v11a2 2 0 0 1 2-2h7z" />
    </>
  ),
  person: (
    <>
      <circle cx="12" cy="8" r="3.4" />
      <path d="M5.5 20c.6-3.6 3.2-5.6 6.5-5.6S18 16.4 18.5 20" />
    </>
  ),
  more: (
    <>
      <circle cx="6" cy="12" r="1.2" fill="currentColor" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" />
      <circle cx="18" cy="12" r="1.2" fill="currentColor" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6 6 18" />,
  send: <path d="M4.5 12 20 5l-4.5 15-3.5-6-7.5-2z" />,
  mic: (
    <>
      <rect x="9.2" y="4" width="5.6" height="10" rx="2.8" />
      <path d="M6 11.5a6 6 0 0 0 12 0M12 17.5V21" />
    </>
  ),
  play: <path d="M8 5.5 18 12 8 18.5z" />,
  pause: <path d="M8.5 5.5v13M15.5 5.5v13" />,
  trash: (
    <>
      <path d="M5 7.5h14M9.5 7.5V5h5v2.5M7 7.5l.8 12h8.4l.8-12" />
      <path d="M10.5 11v5M13.5 11v5" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  check: <path d="M5 12.5 10 17.5 19 6.5" />,
  heart: <path d="M12 20s-7-4.4-7-9.2A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.8C19 15.6 12 20 12 20z" />,
  settings: (
    <>
      <path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h9M17 17h3" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="12" r="2" />
      <circle cx="15" cy="17" r="2" />
    </>
  ),
  gift: (
    <>
      <path d="M4.5 10h15v9.5h-15zM3.5 6.5h17V10h-17zM12 6.5v13" />
      <path d="M12 6.5C10 6.5 8 5.5 8 3.9S9.4 2 12 4.5c2.6-2.5 4-1.3 4 .4 0 1.6-2 1.6-4 1.6z" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="9.5" rx="2" />
      <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
    </>
  ),
  arrowLeft: <path d="M19 12H5M11.5 5.5 5 12l6.5 6.5" />,
  download: <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M4.5 19.5h15" />,
  logout: <path d="M14 5.5H5.5v13H14M17 8.5l3.5 3.5L17 15.5M20 12h-8" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="3.6" />
      <path d="M12 3.2v2M12 18.8v2M20.8 12h-2M5.2 12h-2M18.2 5.8l-1.4 1.4M7.2 16.8l-1.4 1.4M18.2 18.2l-1.4-1.4M7.2 7.2 5.8 5.8" />
    </>
  ),
  moon: <path d="M20 14.2A8.2 8.2 0 1 1 9.8 4a6.8 6.8 0 0 0 10.2 10.2z" />,
  vocab: <path d="M4.5 6.5h15M4.5 12h15M4.5 17.5h9" />,
  sparkle: <path d="M12 3.5 13.7 9l5.5 1.7-5.5 1.7L12 18l-1.7-5.6L4.8 10.7 10.3 9z" />,
  edit: <path d="M5 19h3l10-10-3-3L5 16zM14 7l3 3" />,
  arrowDown: <path d="M12 4.5v15M5.5 13l6.5 6.5 6.5-6.5" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8.2" />
      <path d="M12 7.5v5l3.2 1.9" />
    </>
  ),
  spark: <path d="M12 4.2v3.1M12 16.7v3.1M4.2 12h3.1M16.7 12h3.1M6.5 6.5l2.2 2.2M15.3 15.3l2.2 2.2M17.5 6.5l-2.2 2.2M8.7 15.3l-2.2 2.2" />,
  leaf: (
    <>
      <path d="M20 4.5C10 4.5 5 8.2 5 14.5c0 2.6 1.9 4.5 4.5 4.5C15.8 19 20 14 20 4.5z" />
      <path d="M4.5 20c3-6 7.5-9 12-11" />
    </>
  ),
};

export function Icon({ name, size = 22, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {ICON_PATHS[name]}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Buttons                                                             */
/* ------------------------------------------------------------------ */

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'quiet';
  size?: 'sm' | 'md' | 'lg';
  block?: boolean;
  loading?: boolean;
  icon?: IconName;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  block,
  loading,
  icon,
  children,
  className,
  disabled,
  ...rest
}: ButtonProps) {
  return (
    <button
      type="button"
      className={[
        'btn',
        `btn-${variant}`,
        `btn-${size}`,
        block ? 'btn-block' : '',
        loading ? 'is-loading' : '',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-loading={loading || undefined}
      {...rest}
    >
      {icon ? <Icon name={icon} size={size === 'sm' ? 16 : 18} /> : null}
      <span>{children}</span>
    </button>
  );
}

export function IconButton({
  icon,
  label,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: IconName; label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`icon-btn ${className ?? ''}`}
      {...rest}
    >
      <Icon name={icon} size={20} />
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Form fields                                                         */
/* ------------------------------------------------------------------ */

export function Field({
  label,
  hint,
  error,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string }) {
  const generatedId = useId();
  const id = rest.id ?? generatedId;
  const hintId = hint && !error ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  return (
    <label className="field" htmlFor={id}>
      <span className="field-label">{label}</span>
      <input
        id={id}
        className={`field-input ${error ? 'has-error' : ''}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hintId, errorId].filter(Boolean).join(' ') || undefined}
        {...rest}
      />
      {hint && !error ? (
        <span className="field-hint" id={hintId}>
          {hint}
        </span>
      ) : null}
      {error ? (
        <span className="field-error" id={errorId} role="alert">
          {error}
        </span>
      ) : null}
    </label>
  );
}

export function TextArea({
  label,
  hint,
  error,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label: string;
  hint?: string;
  error?: string;
}) {
  const generatedId = useId();
  const id = rest.id ?? generatedId;
  const hintId = hint && !error ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  return (
    <label className="field" htmlFor={id}>
      <span className="field-label">{label}</span>
      <textarea
        id={id}
        className={`field-input field-area ${error ? 'has-error' : ''}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hintId, errorId].filter(Boolean).join(' ') || undefined}
        rows={3}
        {...rest}
      />
      {hint && !error ? (
        <span className="field-hint" id={hintId}>
          {hint}
        </span>
      ) : null}
      {error ? (
        <span className="field-error" id={errorId} role="alert">
          {error}
        </span>
      ) : null}
    </label>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <div className="toggle-row">
      <div className="toggle-copy">
        <span className="toggle-label">{label}</span>
        {hint ? <span className="toggle-hint">{hint}</span> : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        className={`switch ${checked ? 'on' : ''}`}
        onClick={() => onChange(!checked)}
      >
        <span className="switch-knob" />
      </button>
    </div>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { id: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          className={`segment ${value === option.id ? 'active' : ''}`}
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Swatches({
  options,
  value,
  onChange,
  label,
}: {
  options: { id: string; hex: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
  label: string;
}) {
  return (
    <div className="swatches" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={value === option.id}
          aria-label={option.label}
          title={option.label}
          className={`swatch ${value === option.id ? 'active' : ''}`}
          style={{ background: option.hex }}
          onClick={() => onChange(option.id)}
        />
      ))}
    </div>
  );
}

export function Chips<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { id: T; label: string }[];
  value: T | null;
  onChange: (value: T | null) => void;
  label: string;
}) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          className={`chip ${value === option.id ? 'active' : ''}`}
          aria-pressed={value === option.id}
          onClick={() => onChange(value === option.id ? null : option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Avatar + presence                                                   */
/* ------------------------------------------------------------------ */

export function Avatar({
  appearance,
  name,
  size = 44,
  className,
}: {
  appearance: Appearance | null | undefined;
  name: string;
  size?: number;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawPortrait(ctx, appearance ?? DEFAULT_APPEARANCE, size);
  }, [appearance, size]);
  return (
    <span
      className={`avatar ${className ?? ''}`}
      style={{ width: size, height: size, borderRadius: size / 2 }}
      title={name}
    >
      <canvas ref={ref} width={size} height={size} aria-hidden="true" />
      <span className="visually-hidden">{name}</span>
    </span>
  );
}

const PRESENCE_COLOR: Record<PresenceStatus, string> = {
  online: 'var(--sage)',
  idle: 'var(--brass)',
  away: 'var(--muted)',
  offline: 'var(--muted-2)',
};

export function PresenceDot({ status, label }: { status: PresenceStatus; label?: string }) {
  const { t } = useT();
  return (
    <span className={`presence presence-${status}`} title={label ?? t(`presence.${status}`)}>
      <span className="presence-dot" style={{ background: PRESENCE_COLOR[status] }} />
      <span className="presence-label">{label ?? t(`presence.${status}`)}</span>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Sheet                                                               */
/* ------------------------------------------------------------------ */

export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  variant = 'bottom',
  labelledBy,
  bodyClassName,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  variant?: 'bottom' | 'side' | 'center';
  labelledBy?: string;
  bodyClassName?: string;
}) {
  const { t } = useT();
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const focusables = () =>
      Array.from(
        panelRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((element) => element.offsetParent !== null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusables();
      if (!items.length) {
        event.preventDefault();
        panelRef.current?.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    document.body.classList.add('sheet-open');
    const focusTarget = panelRef.current?.querySelector<HTMLElement>(
      '[data-autofocus], input, textarea, button, [href], select, [tabindex]:not([tabindex="-1"])',
    );
    focusTarget?.focus({ preventScroll: true });
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.classList.remove('sheet-open');
      previouslyFocused?.focus?.({ preventScroll: true });
    };
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div
      className={`sheet-layer sheet-${variant}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
      aria-label={labelledBy ? undefined : title}
    >
      <div className="sheet-backdrop" aria-hidden="true" onClick={onClose} />
      <div className="sheet" ref={panelRef} tabIndex={-1}>
        <div className="sheet-grab" aria-hidden="true" />
        <header className="sheet-header">
          <div>
            <h2 className="sheet-title" id={labelledBy}>
              {title}
            </h2>
            {subtitle ? <p className="sheet-subtitle">{subtitle}</p> : null}
          </div>
          <IconButton icon="close" label={t('common.close')} onClick={onClose} />
        </header>
        <div className={`sheet-body ${bodyClassName ?? ''}`}>{children}</div>
        {footer ? <footer className="sheet-footer">{footer}</footer> : null}
      </div>
    </div>,
    document.body,
  );
}

/* ------------------------------------------------------------------ */
/* Misc                                                                */
/* ------------------------------------------------------------------ */

export function EmptyState({
  icon = 'sparkle',
  title,
  body,
  action,
}: {
  icon?: IconName;
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon name={icon} size={26} />
      </span>
      <h3>{title}</h3>
      {body ? <p>{body}</p> : null}
      {action ? <div className="empty-action">{action}</div> : null}
    </div>
  );
}

export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="skeleton" aria-hidden="true">
      {Array.from({ length: lines }, (_, index) => (
        <span key={index} style={{ width: `${88 - index * 13}%` }} />
      ))}
    </div>
  );
}

function toastText(t: I18n['t'], message: string): string {
  if (message.startsWith('activity:')) {
    return `${t('home.activity')} · ${t(`act.${message.slice(9)}`)}`;
  }
  const mapped: Record<string, string> = {
    characterSaved: 'toast.characterSaved',
    outfitWorn: 'toast.outfitWorn',
    'gift:incoming': 'home.giftWaiting',
    'chat:savedOffline': 'chat.draftSaved',
    decorPlaced: 'customize.placed',
  };
  if (mapped[message]) return t(mapped[message]);
  const translated = t(message);
  return translated === message ? message : translated;
}

export function Toast() {
  const toast = useStore((state) => state.toast);
  const { t } = useT();
  if (!toast) return null;
  return (
    <div className="toast" role="status" aria-live="polite" key={toast.id}>
      <span className="toast-mark" aria-hidden="true">
        <Icon name="spark" size={14} />
      </span>
      <span>{toastText(t, toast.message)}</span>
      <span className="toast-progress" aria-hidden="true" />
    </div>
  );
}

export function ConnectionBanner() {
  const online = useStore((state) => state.online);
  const socket = useStore((state) => state.socket);
  const hydrated = useStore((state) => state.hydrated);
  const { t } = useT();
  if (!online) {
    return (
      <div className="connection-banner offline" role="status">
        <Icon name="lock" size={14} />
        <span>{t('connection.offline')}</span>
        <em>{t('connection.offlineHint')}</em>
      </div>
    );
  }
  if (hydrated && socket !== 'open') {
    return (
      <div className="connection-banner" role="status">
        <span className="pulse-dot" />
        <span>{t('connection.reconnecting')}</span>
      </div>
    );
  }
  return null;
}

export function localText(t: I18n['t'], key: string, fallback?: string): string {
  const translated = t(key);
  return translated === key ? (fallback ?? key) : translated;
}
