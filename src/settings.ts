export interface Settings {
  theme: string;
  fontSize: number;
  tabSize: number;
  wordWrap: boolean;
  minimap: boolean;
  autoSave: boolean;
  formatOnSave: boolean;
  saveBeforeRun: boolean;
  liveReload: boolean;
  stickyScroll: boolean;
  bracketColors: boolean;
  ligatures: boolean;
  smoothCaret: boolean;
  linkedEditing: boolean;
  inlayHints: boolean;
}

const KEY = 'nimbus:settings';
const DEFAULTS: Settings = {
  theme: matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark',
  fontSize: 14,
  tabSize: 2,
  wordWrap: false,
  minimap: true,
  autoSave: false,
  formatOnSave: false,
  saveBeforeRun: true,
  liveReload: true,
  stickyScroll: true,
  bracketColors: true,
  ligatures: true,
  smoothCaret: true,
  linkedEditing: true,
  inlayHints: false,
};

let stored: Partial<Settings> = {};
try { stored = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* ignore */ }

export const settings: Settings = { ...DEFAULTS, ...stored };
const listeners = new Set<(s: Settings) => void>();

export function updateSettings(patch: Partial<Settings>) {
  Object.assign(settings, patch);
  localStorage.setItem(KEY, JSON.stringify(settings));
  listeners.forEach((fn) => fn(settings));
}

export function onSettings(fn: (s: Settings) => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
