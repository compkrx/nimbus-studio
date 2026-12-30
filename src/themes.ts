// Color themes: each one restyles the whole workbench (CSS variables) and the editor (Monaco theme).
import type * as Monaco from 'monaco-editor';

export interface Theme {
  id: string;
  label: string;
  kind: 'dark' | 'light';
  vars: Record<string, string>;
  rules: { token: string; foreground?: string; fontStyle?: string }[];
  editor: Record<string, string>;
}

const dark = (v: Partial<Record<string, string>>) => ({
  '--bg': '#1b1b22', '--bg-2': '#22222b', '--bg-3': '#2a2a35', '--editor': '#17171d', '--border': '#33333f', '--border-soft': '#2a2a34',
  '--text': '#dcdce6', '--muted': '#8b8ba0', '--hover': '#ffffff0f', '--active': '#ffffff1a', '--accent': '#7c6cff', '--accent-2': '#9d8fff',
  '--accent-soft': '#7c6cff2e', '--danger': '#f2556b', '--ok': '#3ccf91', '--warn': '#e8b64c', '--shadow': '0 12px 40px #0008',
  '--status': '#7c6cff', '--status-fg': '#ffffff', '--activity': '#16161c', '--sidebar': '#1e1e26', ...v,
}) as Record<string, string>;
const light = (v: Partial<Record<string, string>>) => ({
  '--bg': '#f3f3f7', '--bg-2': '#ebebf1', '--bg-3': '#e2e2ea', '--editor': '#ffffff', '--border': '#d3d3dd', '--border-soft': '#e1e1e8',
  '--text': '#24242e', '--muted': '#6b6b7e', '--hover': '#0000000a', '--active': '#00000014', '--accent': '#5b4be0', '--accent-2': '#4a3ad0',
  '--accent-soft': '#5b4be01f', '--danger': '#d12d45', '--ok': '#1d9a63', '--warn': '#b7861b', '--shadow': '0 12px 40px #0002',
  '--status': '#5b4be0', '--status-fg': '#ffffff', '--activity': '#e9e9f0', '--sidebar': '#f7f7fa', ...v,
}) as Record<string, string>;

export const THEMES: Theme[] = [
  {
    id: 'dark', label: 'Nimbus Dark', kind: 'dark', vars: dark({}),
    rules: [
      { token: 'comment', foreground: '6a7a8c', fontStyle: 'italic' }, { token: 'keyword', foreground: 'b39dff' },
      { token: 'string', foreground: 'e6b673' }, { token: 'number', foreground: '7fd4c1' }, { token: 'type', foreground: '6cc3ff' },
    ],
    editor: { 'editor.background': '#17171d', 'editor.selectionBackground': '#7c6cff44', 'editorCursor.foreground': '#9d8fff', 'editorLineNumber.foreground': '#4b4b5c', 'editorLineNumber.activeForeground': '#a9a9c4', 'editorWidget.background': '#202028', 'minimap.background': '#17171d', 'editorStickyScroll.background': '#17171d' },
  },
  {
    id: 'modern-dark', label: 'Modern Dark', kind: 'dark',
    vars: dark({ '--bg': '#181818', '--bg-2': '#1f1f1f', '--bg-3': '#2b2b2b', '--editor': '#1f1f1f', '--border': '#2b2b2b', '--border-soft': '#262626', '--text': '#cccccc', '--muted': '#9d9d9d', '--accent': '#0078d4', '--accent-2': '#4daafc', '--accent-soft': '#0078d433', '--status': '#181818', '--status-fg': '#cccccc', '--activity': '#181818', '--sidebar': '#181818' }),
    rules: [
      { token: 'comment', foreground: '6a9955' }, { token: 'keyword', foreground: '569cd6' }, { token: 'string', foreground: 'ce9178' },
      { token: 'number', foreground: 'b5cea8' }, { token: 'type', foreground: '4ec9b0' }, { token: 'identifier', foreground: '9cdcfe' },
    ],
    editor: { 'editor.background': '#1f1f1f', 'editorWidget.background': '#202020', 'minimap.background': '#1f1f1f', 'editorStickyScroll.background': '#1f1f1f', 'editorLineNumber.activeForeground': '#cccccc' },
  },
  {
    id: 'modern-light', label: 'Modern Light', kind: 'light',
    vars: light({ '--bg': '#f8f8f8', '--bg-2': '#f3f3f3', '--bg-3': '#e5e5e5', '--border': '#e5e5e5', '--border-soft': '#ececec', '--text': '#3b3b3b', '--muted': '#717171', '--accent': '#005fb8', '--accent-2': '#0064c8', '--accent-soft': '#005fb81f', '--status': '#f8f8f8', '--status-fg': '#3b3b3b', '--activity': '#f8f8f8', '--sidebar': '#f8f8f8' }),
    rules: [
      { token: 'comment', foreground: '008000' }, { token: 'keyword', foreground: '0000ff' }, { token: 'string', foreground: 'a31515' },
      { token: 'number', foreground: '098658' }, { token: 'type', foreground: '267f99' },
    ],
    editor: { 'editor.background': '#ffffff' },
  },
  {
    id: 'light', label: 'Nimbus Light', kind: 'light', vars: light({}),
    rules: [{ token: 'comment', foreground: '6a737d', fontStyle: 'italic' }],
    editor: { 'editor.background': '#ffffff', 'editor.selectionBackground': '#7c6cff33', 'editorCursor.foreground': '#5b4be0' },
  },
  {
    id: 'monokai', label: 'Monokai Classic', kind: 'dark',
    vars: dark({ '--bg': '#1e1f1c', '--bg-2': '#272822', '--bg-3': '#3e3d32', '--editor': '#272822', '--border': '#3e3d32', '--border-soft': '#34352d', '--text': '#f8f8f2', '--muted': '#a59f85', '--accent': '#a6e22e', '--accent-2': '#c1f05c', '--accent-soft': '#a6e22e2b', '--status': '#414339', '--status-fg': '#f8f8f2', '--activity': '#1e1f1c', '--sidebar': '#1e1f1c' }),
    rules: [
      { token: 'comment', foreground: '88846f' }, { token: 'keyword', foreground: 'f92672' }, { token: 'string', foreground: 'e6db74' },
      { token: 'number', foreground: 'ae81ff' }, { token: 'type', foreground: '66d9ef', fontStyle: 'italic' }, { token: 'tag', foreground: 'f92672' }, { token: 'attribute.name', foreground: 'a6e22e' },
    ],
    editor: { 'editor.background': '#272822', 'editorCursor.foreground': '#f8f8f0', 'editor.selectionBackground': '#878b9180', 'editor.lineHighlightBackground': '#3e3d3266', 'minimap.background': '#272822', 'editorStickyScroll.background': '#272822' },
  },
  {
    id: 'solarized-dark', label: 'Solarized Dark', kind: 'dark',
    vars: dark({ '--bg': '#00212b', '--bg-2': '#002b36', '--bg-3': '#073642', '--editor': '#002b36', '--border': '#0b4452', '--border-soft': '#073642', '--text': '#bfc9c9', '--muted': '#839496', '--accent': '#2aa198', '--accent-2': '#35c0b5', '--accent-soft': '#2aa19833', '--status': '#00212b', '--status-fg': '#93a1a1', '--activity': '#003847', '--sidebar': '#00212b' }),
    rules: [
      { token: 'comment', foreground: '586e75', fontStyle: 'italic' }, { token: 'keyword', foreground: '859900' }, { token: 'string', foreground: '2aa198' },
      { token: 'number', foreground: 'd33682' }, { token: 'type', foreground: 'b58900' }, { token: 'tag', foreground: '268bd2' },
    ],
    editor: { 'editor.background': '#002b36', 'editor.lineHighlightBackground': '#073642', 'minimap.background': '#002b36', 'editorStickyScroll.background': '#002b36' },
  },
  {
    id: 'nord', label: 'Arctic Frost', kind: 'dark',
    vars: dark({ '--bg': '#2e3440', '--bg-2': '#3b4252', '--bg-3': '#434c5e', '--editor': '#2e3440', '--border': '#3b4252', '--border-soft': '#383f4c', '--text': '#d8dee9', '--muted': '#8f9bb3', '--accent': '#88c0d0', '--accent-2': '#8fbcbb', '--accent-soft': '#88c0d033', '--status': '#3b4252', '--status-fg': '#d8dee9', '--activity': '#2e3440', '--sidebar': '#2e3440' }),
    rules: [
      { token: 'comment', foreground: '616e88', fontStyle: 'italic' }, { token: 'keyword', foreground: '81a1c1' }, { token: 'string', foreground: 'a3be8c' },
      { token: 'number', foreground: 'b48ead' }, { token: 'type', foreground: '8fbcbb' },
    ],
    editor: { 'editor.background': '#2e3440', 'editor.lineHighlightBackground': '#3b425299', 'minimap.background': '#2e3440', 'editorStickyScroll.background': '#2e3440' },
  },
  {
    id: 'hc-dark', label: 'High Contrast', kind: 'dark',
    vars: dark({ '--bg': '#000000', '--bg-2': '#000000', '--bg-3': '#0c0c0c', '--editor': '#000000', '--border': '#6fc3df', '--border-soft': '#6fc3df66', '--text': '#ffffff', '--muted': '#d0d0d0', '--accent': '#f38518', '--accent-2': '#ffa64d', '--accent-soft': '#f3851840', '--status': '#000000', '--status-fg': '#ffffff', '--activity': '#000000', '--sidebar': '#000000' }),
    rules: [], editor: {},
  },
];

export const themeById = (id: string) => THEMES.find((t) => t.id === id) ?? THEMES[0];

let defined = false;
/** Register every theme with Monaco (once Monaco is loaded). */
export function defineMonacoThemes(monaco: typeof Monaco) {
  if (defined) return;
  defined = true;
  for (const t of THEMES) {
    monaco.editor.defineTheme(`nimbus-${t.id}`, {
      base: t.id === 'hc-dark' ? 'hc-black' : t.kind === 'dark' ? 'vs-dark' : 'vs',
      inherit: true,
      rules: t.rules,
      colors: t.editor,
    });
  }
}
export const monacoThemeName = (id: string) => `nimbus-${themeById(id).id}`;

/** Apply a theme's workbench colors (works before Monaco loads, e.g. on the start page). */
export function applyThemeVars(id: string) {
  const t = themeById(id);
  const root = document.documentElement;
  root.dataset.theme = t.kind;
  root.dataset.themeId = t.id;
  for (const [k, v] of Object.entries(t.vars)) root.style.setProperty(k, v);
  root.style.colorScheme = t.kind;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.vars['--bg']);
}
