// Share a whole project inside a URL: JSON → deflate → base64url, in the hash,
// so the data never reaches any server (hashes aren't sent in HTTP requests).
import { newProject, type Project } from './fs';

const PREFIX = '#/s/';
export const MAX_LINK = 1_500_000;

interface Payload { v: 1; n: string; t: string; f: Record<string, string>; d: string[]; o: string[] }

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream) {
  const out = new Blob([data as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

function toBase64Url(bytes: Uint8Array) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string) {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export async function createShareLink(project: Project, open: string[]) {
  const payload: Payload = { v: 1, n: project.name, t: project.template, f: project.files, d: project.folders, o: open };
  const packed = await pipe(new TextEncoder().encode(JSON.stringify(payload)), new CompressionStream('deflate-raw'));
  const url = new URL(location.href);
  url.hash = PREFIX + toBase64Url(packed);
  return url.href;
}

export async function readShareLink(hash: string): Promise<{ project: Project; open: string[] } | 'invalid' | null> {
  if (!hash.startsWith(PREFIX)) return null;
  try {
    const raw = await pipe(fromBase64Url(hash.slice(PREFIX.length)), new DecompressionStream('deflate-raw'));
    const p = JSON.parse(new TextDecoder().decode(raw)) as Payload;
    if (p.v !== 1 || typeof p.f !== 'object' || !p.f) return 'invalid';
    const files: Record<string, string> = {};
    for (const [k, v] of Object.entries(p.f)) if (typeof v === 'string' && !k.split('/').includes('..')) files[k] = v;
    const project = newProject(String(p.n || 'Shared project'), String(p.t || 'shared'), files);
    project.trusted = false;
    for (const d of Array.isArray(p.d) ? p.d : []) if (typeof d === 'string' && !project.folders.includes(d)) project.folders.push(d);
    return { project, open: (Array.isArray(p.o) ? p.o : []).filter((f) => f in files) };
  } catch {
    return 'invalid';
  }
}
