// A tiny local version-control system: whole-project commits with messages.
// Contents are stored once per unique hash, so commits are cheap.
import { get, set, del, getMany, setMany } from 'idb-keyval';

export interface Commit { id: string; message: string; ts: number; files: Record<string, string>; parent: string | null }
interface Repo { commits: Commit[] }

const repoKey = (pid: string) => `nimbus:vcs:${pid}`;
const blobKey = (hash: string) => `nimbus:blob:${hash}`;
const repos = new Map<string, Repo>();
const blobCache = new Map<string, string>();

async function hash(text: string) {
  const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function loadRepo(pid: string) {
  let r = repos.get(pid);
  if (!r) { r = (await get<Repo>(repoKey(pid))) ?? { commits: [] }; repos.set(pid, r); }
  return r;
}

export async function head(pid: string) {
  return (await loadRepo(pid)).commits.at(-1) ?? null;
}

export async function readBlobs(hashes: string[]) {
  const missing = [...new Set(hashes)].filter((h) => !blobCache.has(h));
  if (missing.length) {
    const vals = await getMany<string>(missing.map(blobKey));
    missing.forEach((h, i) => blobCache.set(h, vals[i] ?? ''));
  }
  return hashes.map((h) => blobCache.get(h) ?? '');
}

export async function commitContents(c: Commit) {
  const paths = Object.keys(c.files);
  const texts = await readBlobs(paths.map((p) => c.files[p]));
  return Object.fromEntries(paths.map((p, i) => [p, texts[i]]));
}

export async function commit(pid: string, message: string, files: Record<string, string>) {
  const repo = await loadRepo(pid);
  const entries: Record<string, string> = {};
  const newBlobs: [string, string][] = [];
  for (const [path, text] of Object.entries(files)) {
    const h = await hash(text);
    entries[path] = h;
    if (!blobCache.has(h)) { blobCache.set(h, text); newBlobs.push([blobKey(h), text]); }
  }
  if (newBlobs.length) await setMany(newBlobs);
  const c: Commit = { id: (await hash(message + Date.now() + JSON.stringify(entries))).slice(0, 10), message, ts: Date.now(), files: entries, parent: repo.commits.at(-1)?.id ?? null };
  repo.commits.push(c);
  await set(repoKey(pid), repo);
  return c;
}

export type Change = { path: string; status: 'A' | 'M' | 'D' };

/** Differences between `files` and a commit (null = nothing committed yet: everything is new). */
export async function diffAgainst(c: Commit | null, files: Record<string, string>): Promise<Change[]> {
  const out: Change[] = [];
  const base = c ? await commitContents(c) : {};
  for (const [p, text] of Object.entries(files)) {
    if (!(p in base)) out.push({ path: p, status: 'A' });
    else if (base[p] !== text) out.push({ path: p, status: 'M' });
  }
  for (const p of Object.keys(base)) if (!(p in files)) out.push({ path: p, status: 'D' });
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

export async function deleteRepo(pid: string) {
  repos.delete(pid);
  await del(repoKey(pid)); // blobs may be shared with other projects, so they're kept
}
