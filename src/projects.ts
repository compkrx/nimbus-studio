import JSZip from 'jszip';
import { newProject, readDirectory, hasFsAccess, isBinaryName, isImagePath, normalizePath, mimeOf, type Project } from './fs';
import { TEMPLATES, type Template } from './templates';

export function fromTemplate(t: Template, name: string): Project {
  return newProject(name, t.id, { ...t.files });
}

export async function pickFolder(): Promise<{ project: Project; skipped: number } | null> {
  if (!hasFsAccess()) throw new Error('Opening local folders needs a Chromium-based browser (Chrome, Edge, Arc, Opera). You can still import a .zip.');
  let handle: FileSystemDirectoryHandle;
  try {
    handle = await (window as any).showDirectoryPicker({ mode: 'readwrite' });
  } catch {
    return null; // cancelled
  }
  const { files, folders, skipped } = await readDirectory(handle);
  const project = newProject(handle.name, 'folder', files, 'disk');
  project.folders = folders;
  project.handle = handle;
  return { project, skipped };
}

export function pickZip(): Promise<{ project: Project; skipped: number } | null> {
  return new Promise((resolve, reject) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.zip,application/zip' });
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      try {
        const zip = await JSZip.loadAsync(file);
        const files: Record<string, string> = {};
        const folders = new Set<string>();
        let skipped = 0;
        const entries = Object.values(zip.files);
        // Strip a single shared top-level folder (common for GitHub downloads).
        const names = entries.map((e) => normalizePath(e.name)).filter(Boolean);
        const tops = new Set(names.map((n) => n.split('/')[0]));
        const strip = tops.size === 1 && names.some((n) => n.includes('/')) ? [...tops][0] + '/' : '';
        for (const e of entries) {
          let path = normalizePath(e.name);
          if (strip && path.startsWith(strip)) path = path.slice(strip.length);
          if (!path || path.split('/').some((s) => s === 'node_modules' || s === '.git' || s === '__MACOSX')) continue;
          if (e.dir) { folders.add(path); continue; }
          if (isImagePath(path)) { files[path] = `data:${mimeOf(path)};base64,` + (await e.async('base64')); continue; }
          if (isBinaryName(path)) { skipped++; continue; }
          files[path] = await e.async('string');
        }
        const project = newProject(file.name.replace(/\.zip$/i, ''), 'zip', files);
        for (const f of folders) if (!project.folders.includes(f)) project.folders.push(f);
        resolve({ project, skipped });
      } catch (err) {
        reject(err);
      }
    };
    input.click();
  });
}

export async function downloadZip(project: Project) {
  const zip = new JSZip();
  for (const f of project.folders) zip.folder(f);
  for (const [path, content] of Object.entries(project.files)) {
    if (isImagePath(path) && content.startsWith('data:')) zip.file(path, content.slice(content.indexOf(',') + 1), { base64: true });
    else zip.file(path, content);
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${project.name}.zip` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export function scratchProject() {
  return newProject('Scratchpad', 'blank', { 'scratch.js': "// A place to try things out. Press F5 to run.\nconsole.log('Hello from Nimbus Studio');\n" });
}

export { TEMPLATES };

// ---------- GitHub ----------
export interface CloneProgress { done: number; total: number; message: string }

export function parseGitHub(input: string) {
  const t = input.trim().replace(/\.git$/, '').replace(/\/$/, '');
  const m = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)(?:\/tree\/([^/]+)(?:\/(.+))?)?$/i.exec(t)
    ?? /^([\w.-]+)\/([\w.-]+)$/.exec(t);
  if (!m) return null;
  return { owner: m[1], repo: m[2], branch: m[3] as string | undefined, subdir: (m[4] as string | undefined)?.replace(/\/$/, '') };
}

const MAX_FILES = 600;
const MAX_FILE_SIZE = 1_000_000;

/** Clone a public GitHub repository (or a folder of one) into a browser project. */
export async function cloneGitHub(input: string, onProgress: (p: CloneProgress) => void, signal?: AbortSignal) {
  const ref = parseGitHub(input);
  if (!ref) throw new Error('Enter a repository like "owner/repo" or a github.com URL.');
  const api = `https://api.github.com/repos/${ref.owner}/${ref.repo}`;
  const getJson = async (url: string) => {
    const r = await fetch(url, { signal, headers: { Accept: 'application/vnd.github+json' } });
    if (r.status === 404) throw new Error(`Repository ${ref.owner}/${ref.repo} wasn't found, or it's private.`);
    if (r.status === 403 || r.status === 429) throw new Error("GitHub's rate limit for anonymous requests was reached (60 per hour). Try again later.");
    if (!r.ok) throw new Error(`GitHub returned ${r.status}.`);
    return r.json();
  };
  onProgress({ done: 0, total: 0, message: 'Looking up the repository…' });
  const branch = ref.branch ?? (await getJson(api)).default_branch;
  onProgress({ done: 0, total: 0, message: `Reading the file list of ${branch}…` });
  const tree = await getJson(`${api}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
  const prefix = ref.subdir ? ref.subdir + '/' : '';
  const skipDir = /(^|\/)(node_modules|\.git|dist|build|\.next|vendor|__pycache__)\//;
  let skipped = 0;
  const blobs = (tree.tree as { path: string; type: string; size?: number }[]).filter((e) => {
    if (e.type !== 'blob' || !e.path.startsWith(prefix) || skipDir.test(e.path)) return false;
    const big = (e.size ?? 0) > (isImagePath(e.path) ? 2_000_000 : MAX_FILE_SIZE);
    if (big || isBinaryName(e.path)) { skipped++; return false; }
    return true;
  });
  if (blobs.length > MAX_FILES) { skipped += blobs.length - MAX_FILES; blobs.length = MAX_FILES; }
  const folders = (tree.tree as { path: string; type: string }[]).filter((e) => e.type === 'tree' && e.path.startsWith(prefix) && !skipDir.test(e.path + '/')).map((e) => e.path.slice(prefix.length)).filter(Boolean);
  const files: Record<string, string> = {};
  let done = 0;
  const raw = (path: string) => `https://raw.githubusercontent.com/${ref.owner}/${ref.repo}/${encodeURIComponent(branch)}/${path.split('/').map(encodeURIComponent).join('/')}`;
  const queue = [...blobs];
  const worker = async () => {
    for (let e = queue.shift(); e; e = queue.shift()) {
      const r = await fetch(raw(e.path), { signal });
      if (r.ok) {
        const rel = e.path.slice(prefix.length);
        files[rel] = isImagePath(rel) ? await blobToDataUrl(await r.blob(), mimeOf(rel)) : await r.text();
      } else skipped++;
      onProgress({ done: ++done, total: blobs.length, message: e.path });
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  const name = ref.subdir ? ref.subdir.split('/').pop()! : ref.repo;
  const project = newProject(name, 'github', files);
  for (const f of folders) if (!project.folders.includes(f)) project.folders.push(f);
  return { project, skipped, truncated: (tree.truncated as boolean) || false };
}

function blobToDataUrl(blob: Blob, mime: string) {
  return new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^;,]*/, `data:${mime.split(';')[0]}`));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
