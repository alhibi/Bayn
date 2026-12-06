/**
 * A single modal stack shared by every Sheet.
 *
 * Only the topmost layer answers Escape and contains Tab focus. The page
 * scroll lock is reference counted by the stack itself, so closing a nested
 * confirmation can never unlock the page while the parent sheet is still open.
 * The app root is made inert while any layer is open and focus returns to the
 * control that opened the layer that just closed.
 */

interface Layer {
  id: number;
  close: () => void;
  dismissible: boolean;
  element: () => HTMLElement | null;
  restore: HTMLElement | null;
}

function focusableIn(element: HTMLElement | null): HTMLElement[] {
  if (!element) return [];
  return Array.from(
    element.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((node) => node.offsetParent !== null);
}

class ModalStack {
  private layers: Layer[] = [];
  private nextId = 1;
  private listening = false;

  get depth(): number {
    return this.layers.length;
  }

  get top(): Layer | null {
    return this.layers[this.layers.length - 1] ?? null;
  }

  push(input: {
    close: () => void;
    element: () => HTMLElement | null;
    dismissible?: boolean;
  }): () => void {
    const layer: Layer = {
      id: this.nextId++,
      close: input.close,
      dismissible: input.dismissible !== false,
      element: input.element,
      restore:
        typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null,
    };
    this.layers.push(layer);
    this.sync();
    return () => this.remove(layer.id);
  }

  dismissTop(): boolean {
    const top = this.top;
    if (!top || !top.dismissible) return false;
    top.close();
    return true;
  }

  private remove(id: number): void {
    const index = this.layers.findIndex((layer) => layer.id === id);
    if (index === -1) return;
    const wasTop = index === this.layers.length - 1;
    const [layer] = this.layers.splice(index, 1);
    this.sync();
    if (wasTop) {
      const restore = layer.restore;
      if (restore && restore.isConnected) restore.focus({ preventScroll: true });
    }
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    const top = this.top;
    if (!top) return;
    if (event.key === 'Escape') {
      if (!top.dismissible) return;
      event.preventDefault();
      event.stopPropagation();
      top.close();
      return;
    }
    if (event.key !== 'Tab') return;
    const element = top.element();
    if (!element) return;
    const items = focusableIn(element);
    if (!items.length) {
      event.preventDefault();
      element.focus({ preventScroll: true });
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (!element.contains(active)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
      return;
    }
    if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  private sync(): void {
    if (typeof document === 'undefined') return;
    const open = this.layers.length > 0;
    document.body.classList.toggle('sheet-open', open);
    // Make the app behind the dialog inert, but leave the live toast region
    // reachable so feedback from inside a sheet is still announced.
    const root = document.getElementById('root');
    if (root) {
      for (const child of Array.from(root.children)) {
        if (!(child instanceof HTMLElement) || child.classList.contains('toast')) continue;
        if (open) child.setAttribute('inert', '');
        else child.removeAttribute('inert');
      }
    }
    if (open && !this.listening) {
      document.addEventListener('keydown', this.onKeyDown, true);
      this.listening = true;
    } else if (!open && this.listening) {
      document.removeEventListener('keydown', this.onKeyDown, true);
      this.listening = false;
    }
  }
}

export const modalStack = new ModalStack();
