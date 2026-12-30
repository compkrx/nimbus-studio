import { get, set, del } from 'idb-keyval';

export type Source = 'browser' | 'disk';

export interface ProjectMeta {
  id: string;
  name: string;
  template: string;
  updatedAt: number;
  source: Source;
}

export interface Project extends ProjectMeta {
  createdAt: number;
  files: Record<string, string>;
  folders: string[];
  handle?: FileSystemDirectoryHandle;
  /** false for projects imported from someone else's share link until the user agrees to run them */
  trusted?: boolean;
}

const INDEX = 'nimbus:index';
const pkey = (id: string) => `nimbus:project:${id}`;

export async function listProjects(): Promise<ProjectMeta[]> {
  return (await get<ProjectMeta[]>(INDEX)) ?? [];
}

export async function saveProject(p: Project) {
  p.updatedAt = Date.now();
  await set(pkey(p.id), p);
  const idx = (await listProjects()).filter((m) => m.id !== p.id);
  idx.unshift({ id: p.id, name: p.name, template: p.template, updatedAt: p.updatedAt, source: p.source });
  await set(INDEX, idx.slice(0, 100));
}

export async function loadProject(id: string) {
  return get<Project>(pkey(id));
}

export async function removeProject(id: string) {
  await del(pkey(id));
  await del(`nimbus:history:${id}`);
  await del(`nimbus:vcs:${id}`);
  await set(INDEX, (await listProjects()).filter((m) => m.id !== id));
}

export async function renameProject(id: string, name: string) {
  const p = await loadProject(id);
  if (!p) return;
  p.name = name;
  await saveProject(p);
}

export async function duplicateProject(id: string) {
  const p = await loadProject(id);
  if (!p) return null;
  const copy = newProject(`${p.name} copy`, p.template, { ...p.files });
  for (const f of p.folders) if (!copy.folders.includes(f)) copy.folders.push(f);
  await saveProject(copy);
  return copy;
}

export function newProject(name: string, template: string, files: Record<string, string>, source: Source = 'browser'): Project {
  const now = Date.now();
  const folders = new Set<string>();
  for (const path of Object.keys(files)) for (const d of ancestors(path)) folders.add(d);
  return { id: crypto.randomUUID(), name, template, source, createdAt: now, updatedAt: now, files, folders: [...folders] };
}

// ---------- paths ----------
export const basename = (p: string) => p.slice(p.lastIndexOf('/') + 1);
export const dirname = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
export const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
export function extname(p: string) {
  const b = basename(p);
  const i = b.lastIndexOf('.');
  return i > 0 ? b.slice(i + 1).toLowerCase() : '';
}
export function ancestors(p: string) {
  const parts = p.split('/');
  const out: string[] = [];
  for (let i = 1; i < parts.length; i++) out.push(parts.slice(0, i).join('/'));
  return out;
}
export function normalizePath(p: string) {
  return p.replace(/\\/g, '/').split('/').filter((s) => s && s !== '.').join('/');
}
export function isValidName(name: string) {
  return !!name && !/[<>:"|?*\\]/.test(name) && !name.split('/').some((s) => s === '..' || s === '');
}

const LANG: Record<string, string> = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
  ts: 'typescript', tsx: 'typescript', mts: 'typescript', json: 'json', jsonc: 'json',
  html: 'html', htm: 'html', css: 'css', scss: 'scss', less: 'less', md: 'markdown',
  py: 'python', java: 'java', c: 'c', h: 'c', cpp: 'cpp', hpp: 'cpp', cs: 'csharp',
  go: 'go', rs: 'rust', rb: 'ruby', php: 'php', sh: 'shell', bash: 'shell', ps1: 'powershell',
  yml: 'yaml', yaml: 'yaml', xml: 'xml', svg: 'xml', sql: 'sql', kt: 'kotlin', swift: 'swift',
  lua: 'lua', dart: 'dart', r: 'r', ini: 'ini', toml: 'ini', dockerfile: 'dockerfile', txt: 'plaintext',
};
export function languageOf(path: string) {
  if (basename(path).toLowerCase() === 'dockerfile') return 'dockerfile';
  return LANG[extname(path)] ?? 'plaintext';
}

const MIME: Record<string, string> = {
  html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript',
  jsx: 'text/javascript', ts: 'text/javascript', tsx: 'text/javascript', json: 'application/json',
  svg: 'image/svg+xml', md: 'text/markdown', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', ico: 'image/x-icon', bmp: 'image/bmp', avif: 'image/avif', txt: 'text/plain', xml: 'application/xml',
};
export const mimeOf = (path: string) => { const m = MIME[extname(path)] ?? 'text/plain'; return m.startsWith('image/') && m !== 'image/svg+xml' ? m : m + '; charset=utf-8'; };

const ICONS: Record<string, [string, string]> = {
  html: ['code', 'c-orange'], htm: ['code', 'c-orange'], css: ['symbol-color', 'c-blue'], scss: ['symbol-color', 'c-pink'],
  js: ['symbol-method', 'c-yellow'], mjs: ['symbol-method', 'c-yellow'], jsx: ['symbol-method', 'c-yellow'],
  ts: ['symbol-method', 'c-blue'], tsx: ['symbol-method', 'c-blue'], json: ['json', 'c-yellow'],
  md: ['markdown', 'c-blue'], py: ['symbol-namespace', 'c-green'], svg: ['file-media', 'c-orange'],
  png: ['file-media', 'c-purple'], jpg: ['file-media', 'c-purple'], gif: ['file-media', 'c-purple'],
  txt: ['file', ''], cs: ['symbol-class', 'c-purple'], go: ['symbol-namespace', 'c-blue'], rs: ['symbol-namespace', 'c-orange'],
};
export const fileIcon = (path: string) => ICONS[extname(path)] ?? ['file', ''];

// ---------- local disk (File System Access API) ----------
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.cache', '__pycache__']);
const BINARY = /\.(pdf|zip|gz|tar|7z|exe|dll|so|wasm|mp3|mp4|mov|woff2?|ttf|otf|eot)$/i;
const IMAGE = /\.(png|jpe?g|gif|webp|ico|bmp|avif)$/i;
/** Files we can't store at all (images are fine: they're kept as data URLs). */
export const isBinaryName = (name: string) => BINARY.test(name);
export const isImagePath = (name: string) => IMAGE.test(name);
export const MAX_IMAGE = 2_000_000;

export function readAsDataUrl(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export function dataUrlToBlob(dataUrl: string) {
  const comma = dataUrl.indexOf(',');
  const meta = dataUrl.slice(5, comma);
  const mime = meta.split(';')[0] || 'application/octet-stream';
  const bin = meta.includes(';base64') ? atob(dataUrl.slice(comma + 1)) : decodeURIComponent(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/** Read a dropped/picked file: text as text, images as data URLs, anything else is null. */
export async function readFileContent(file: File) {
  if (isImagePath(file.name)) return file.size <= MAX_IMAGE ? readAsDataUrl(file) : null;
  if (isBinaryName(file.name) || file.size > 2_000_000) return null;
  return file.text();
}

export const hasFsAccess = () => 'showDirectoryPicker' in window;

export async function readDirectory(dir: FileSystemDirectoryHandle, prefix = '', out = { files: {} as Record<string, string>, folders: [] as string[], skipped: 0 }) {
  for await (const [name, entry] of (dir as any).entries() as AsyncIterable<[string, FileSystemHandle]>) {
    const path = join(prefix, name);
    if (entry.kind === 'directory') {
      if (SKIP_DIRS.has(name)) { out.skipped++; continue; }
      out.folders.push(path);
      await readDirectory(entry as FileSystemDirectoryHandle, path, out);
    } else {
      const file = await (entry as FileSystemFileHandle).getFile();
      const content = await readFileContent(file);
      if (content == null) { out.skipped++; continue; }
      out.files[path] = content;
    }
  }
  return out;
}

export async function ensurePermission(handle: FileSystemHandle) {
  const h = handle as any;
  const opts = { mode: 'readwrite' };
  if ((await h.queryPermission(opts)) === 'granted') return true;
  return (await h.requestPermission(opts)) === 'granted';
}

async function dirFor(root: FileSystemDirectoryHandle, dir: string, create: boolean) {
  let d = root;
  for (const part of dir.split('/').filter(Boolean)) d = await d.getDirectoryHandle(part, { create });
  return d;
}

export async function writeDiskFile(root: FileSystemDirectoryHandle, path: string, content: string) {
  const d = await dirFor(root, dirname(path), true);
  const fh = await d.getFileHandle(basename(path), { create: true });
  const w = await (fh as any).createWritable();
  await w.write(isImagePath(path) && content.startsWith('data:') ? dataUrlToBlob(content) : content);
  await w.close();
}

export async function makeDiskDir(root: FileSystemDirectoryHandle, path: string) {
  await dirFor(root, path, true);
}

export async function removeDiskEntry(root: FileSystemDirectoryHandle, path: string) {
  const d = await dirFor(root, dirname(path), false);
  await d.removeEntry(basename(path), { recursive: true });
}

/** Approximate decoded size of a data URL (or a text file's length). */
export function formatBytesSafe(content: string) {
  const comma = content.startsWith('data:') ? content.indexOf(',') : -1;
  const n = comma >= 0 ? Math.round(((content.length - comma - 1) * 3) / 4) : new Blob([content]).size;
  return n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;
}
