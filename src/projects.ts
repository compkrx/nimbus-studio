import JSZip from 'jszip';
import { newProject, readDirectory, hasFsAccess, isBinaryName, normalizePath, type Project } from './fs';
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
  for (const [path, content] of Object.entries(project.files)) zip.file(path, content);
  const blob = await zip.generateAsync({ type: 'blob' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${project.name}.zip` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export function scratchProject() {
  return newProject('Scratchpad', 'blank', { 'scratch.js': "// A place to try things out. Press F5 to run.\nconsole.log('Hello from Nimbus Studio');\n" });
}

export { TEMPLATES };
