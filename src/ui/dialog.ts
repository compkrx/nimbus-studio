import { h, icon } from '../dom';

function modal(content: HTMLElement, onDismiss: () => void) {
  const backdrop = h('div', { class: 'modal-backdrop' }, content);
  backdrop.addEventListener('mousedown', (e) => e.target === backdrop && close());
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
  };
  function close() {
    window.removeEventListener('keydown', onKey, true);
    backdrop.remove();
    onDismiss();
  }
  window.addEventListener('keydown', onKey, true);
  document.body.append(backdrop);
  return () => { window.removeEventListener('keydown', onKey, true); backdrop.remove(); };
}

export function prompt(title: string, opts: { value?: string; placeholder?: string; detail?: string; ok?: string; validate?: (v: string) => string | null; select?: [number, number] } = {}) {
  return new Promise<string | null>((resolve) => {
    const input = h('input', { class: 'input', value: opts.value ?? '', placeholder: opts.placeholder ?? '', spellcheck: 'false' });
    const error = h('div', { class: 'dialog-error' });
    const ok = h('button', { class: 'btn primary' }, opts.ok ?? 'OK');
    const cancel = h('button', { class: 'btn' }, 'Cancel');
    const box = h('form', { class: 'dialog' },
      h('h2', {}, title),
      opts.detail ? h('p', { class: 'muted' }, opts.detail) : null,
      input, error,
      h('div', { class: 'dialog-actions' }, cancel, ok),
    );
    const check = () => {
      const msg = opts.validate?.(input.value.trim()) ?? null;
      error.textContent = msg ?? '';
      ok.disabled = !!msg;
      return !msg;
    };
    input.addEventListener('input', check);
    const dispose = modal(box, () => resolve(null));
    cancel.addEventListener('click', (e) => { e.preventDefault(); dispose(); resolve(null); });
    box.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!check()) return;
      dispose();
      resolve(input.value.trim());
    });
    requestAnimationFrame(() => {
      input.focus();
      if (opts.select) input.setSelectionRange(...opts.select);
      else input.select();
    });
  });
}

export function confirm(title: string, message: string, buttons: string[] = ['OK', 'Cancel'], danger = false) {
  return new Promise<string | null>((resolve) => {
    const btns = buttons.map((b, i) =>
      h('button', { class: `btn ${i === 0 ? (danger ? 'danger' : 'primary') : ''}`, type: 'button', onclick: () => { dispose(); resolve(b); } }, b),
    );
    const box = h('div', { class: 'dialog' },
      h('h2', {}, title),
      h('p', { class: 'muted' }, message),
      h('div', { class: 'dialog-actions' }, ...btns.slice().reverse()),
    );
    const dispose = modal(box, () => resolve(null));
    requestAnimationFrame(() => btns[0].focus());
  });
}

export function showPanel(title: string, body: HTMLElement, wide = false) {
  const box = h('div', { class: `dialog ${wide ? 'wide' : ''}` },
    h('div', { class: 'dialog-head' }, h('h2', {}, title),
      h('button', { class: 'icon-btn', title: 'Close', onclick: () => dispose() }, icon('close'))),
    body,
  );
  const dispose = modal(box, () => {});
  return dispose;
}

let toastHost: HTMLElement | null = null;
export function toast(message: string, kind: 'info' | 'error' | 'ok' = 'info') {
  toastHost ??= document.body.appendChild(h('div', { class: 'toasts' }));
  const el = h('div', { class: `toast ${kind}` },
    icon(kind === 'error' ? 'error' : kind === 'ok' ? 'pass' : 'info'), h('span', {}, message));
  toastHost.append(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, kind === 'error' ? 5000 : 2600);
}

export interface MenuItem {
  label?: string;
  icon?: string;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  run?: () => void;
  separator?: boolean;
}

export function contextMenu(x: number, y: number, items: MenuItem[]) {
  document.querySelector('.ctx-menu')?.remove();
  const menu = h('div', { class: 'menu-dropdown ctx-menu', role: 'menu' },
    items.map((it) => it.separator
      ? h('div', { class: 'menu-sep' })
      : h('button', {
          class: `menu-item ${it.danger ? 'danger' : ''}`, disabled: it.disabled, role: 'menuitem',
          onclick: () => { close(); it.run?.(); },
        }, h('span', { class: 'menu-icon' }, it.icon ? icon(it.icon) : null), h('span', { class: 'menu-label' }, it.label), h('span', { class: 'menu-key' }, it.hint ?? ''))),
  );
  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = `${Math.min(x, innerWidth - r.width - 4)}px`;
  menu.style.top = `${Math.min(y, innerHeight - r.height - 4)}px`;
  const close = () => { menu.remove(); window.removeEventListener('mousedown', outside, true); window.removeEventListener('keydown', esc, true); };
  const outside = (e: MouseEvent) => !menu.contains(e.target as Node) && close();
  const esc = (e: KeyboardEvent) => e.key === 'Escape' && close();
  setTimeout(() => { window.addEventListener('mousedown', outside, true); window.addEventListener('keydown', esc, true); });
}
