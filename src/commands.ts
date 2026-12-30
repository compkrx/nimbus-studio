export interface Command {
  id: string;
  title: string;
  category?: string;
  icon?: string;
  /** Global shortcut handled by the app, e.g. "Ctrl+Shift+P". */
  key?: string;
  /** Shortcut shown in menus but handled by the editor itself. */
  label?: string;
  run: () => unknown;
  enabled?: () => boolean;
}

const registry = new Map<string, Command>();

export function register(...cmds: Command[]) {
  for (const c of cmds) registry.set(c.id, c);
}

export function get(id: string) {
  return registry.get(id);
}

export function all() {
  return [...registry.values()];
}

export function run(id: string) {
  const c = registry.get(id);
  if (c && (!c.enabled || c.enabled())) return c.run();
}

export const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

export function shortcutText(c: Command) {
  const k = c.key ?? c.label;
  if (!k) return '';
  return isMac ? k.replace(/Ctrl\+/g, '⌘').replace(/Alt\+/g, '⌥').replace(/Shift\+/g, '⇧') : k;
}

function matches(binding: string, e: KeyboardEvent) {
  const parts = binding.toLowerCase().split('+');
  const key = parts.pop()!;
  const want = { ctrl: parts.includes('ctrl'), shift: parts.includes('shift'), alt: parts.includes('alt') };
  const ctrl = isMac ? e.metaKey : e.ctrlKey;
  if (ctrl !== want.ctrl || e.shiftKey !== want.shift || e.altKey !== want.alt) return false;
  const pressed = e.key.length === 1 ? e.key.toLowerCase() : e.key.toLowerCase();
  if (pressed === key) return true;
  // Shift changes e.key for symbols/letters; fall back to the physical key code.
  return e.code.toLowerCase() === `key${key}` || e.code.toLowerCase() === `digit${key}` || (key === '`' && e.code === 'Backquote') || (key === '=' && e.code === 'Equal') || (key === '-' && e.code === 'Minus');
}

// Chords ("Ctrl+K Ctrl+T"): the first stroke is remembered for a moment. Inside the code editor the
// first stroke is left to Monaco (it has its own Ctrl+K chords); the shell registers chord
// commands with Monaco separately.
let pending: string | null = null;
let pendingAt = 0;

export function installKeybindings() {
  window.addEventListener(
    'keydown',
    (e) => {
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
      const stop = () => { e.preventDefault(); e.stopPropagation(); };
      if (pending && Date.now() - pendingAt < 1500) {
        const first = pending;
        pending = null;
        for (const c of registry.values()) {
          const [a, b] = c.key?.split(' ') ?? [];
          if (b && a === first && matches(b, e) && (!c.enabled || c.enabled())) { stop(); c.run(); return; }
        }
      }
      pending = null;
      for (const c of registry.values()) {
        if (c.key && !c.key.includes(' ') && matches(c.key, e) && (!c.enabled || c.enabled())) { stop(); c.run(); return; }
      }
      const inEditor = (e.target as HTMLElement | null)?.closest?.('.monaco-editor');
      if (inEditor) return;
      for (const c of registry.values()) {
        const [a, b] = c.key?.split(' ') ?? [];
        if (b && matches(a, e)) { stop(); pending = a; pendingAt = Date.now(); return; }
      }
    },
    true,
  );
}
