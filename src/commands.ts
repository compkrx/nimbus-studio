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

export function installKeybindings() {
  window.addEventListener(
    'keydown',
    (e) => {
      for (const c of registry.values()) {
        if (c.key && matches(c.key, e) && (!c.enabled || c.enabled())) {
          e.preventDefault();
          e.stopPropagation();
          c.run();
          return;
        }
      }
    },
    true,
  );
}
