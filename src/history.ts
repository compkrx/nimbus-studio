// Local history: every save keeps a snapshot (per file, newest 40) in IndexedDB,
// so you can compare against or restore any earlier version, even for browser-only projects.
import { get, set, del } from 'idb-keyval';

export interface Version { ts: number; content: string }
type History = Record<string, Version[]>;

const LIMIT = 40;
const key = (id: string) => `nimbus:history:${id}`;
const cache = new Map<string, History>();
let writeChain = Promise.resolve();

async function load(projectId: string) {
  let h = cache.get(projectId);
  if (!h) {
    h = (await get<History>(key(projectId))) ?? {};
    cache.set(projectId, h);
  }
  return h;
}

function persist(projectId: string) {
  writeChain = writeChain.then(() => set(key(projectId), cache.get(projectId) ?? {})).catch(() => {});
  return writeChain;
}

export async function recordVersion(projectId: string, path: string, content: string, ts = Date.now()) {
  const h = await load(projectId);
  const list = (h[path] ??= []);
  if (list.at(-1)?.content === content) return;
  list.push({ ts, content });
  if (list.length > LIMIT) list.splice(0, list.length - LIMIT);
  await persist(projectId);
}

export async function listVersions(projectId: string, path: string) {
  return [...((await load(projectId))[path] ?? [])].reverse();
}

export async function moveHistory(projectId: string, from: string, to: string) {
  const h = await load(projectId);
  let changed = false;
  for (const p of Object.keys(h)) {
    if (p === from || p.startsWith(from + '/')) {
      h[to + p.slice(from.length)] = h[p];
      delete h[p];
      changed = true;
    }
  }
  if (changed) await persist(projectId);
}

export async function deleteHistory(projectId: string) {
  cache.delete(projectId);
  await del(key(projectId));
}
