import { ws } from './workspace';
import { transpile } from './monaco';
import { extname, mimeOf, isImagePath, dataUrlToBlob } from './fs';
import { log, markerCounts, consoleWrite } from './ui/panels';
import { settings } from './settings';
import { bareImports, withImportMap } from './packages';

const CACHE = 'nimbus-preview';
const base = new URL(import.meta.env.BASE_URL, location.href);
const previewRoot = new URL('preview/', base);
let registration: Promise<ServiceWorkerRegistration | null> | null = null;

function ensureWorker() {
  registration ??= (async () => {
    if (!('serviceWorker' in navigator)) return null;
    const reg = await navigator.serviceWorker.register(new URL('preview-sw.js', base), { scope: previewRoot.pathname });
    const sw = reg.installing ?? reg.waiting ?? reg.active;
    if (sw && sw.state !== 'activated') {
      await new Promise<void>((res) => sw.addEventListener('statechange', () => sw.state === 'activated' && res()));
    }
    return reg;
  })();
  return registration;
}

export const BRIDGE = `<script>(function(){
var send=function(level,args){try{parent.postMessage({__nimbus:'console',level:level,args:[].map.call(args,fmt)},'*')}catch(e){}};
function fmt(a){if(a instanceof Error)return a.stack||String(a);if(typeof a==='function')return a.toString();if(a&&typeof a==='object'){if(a instanceof Element)return a.outerHTML.slice(0,300);try{return JSON.stringify(a,function(k,v){return typeof v==='bigint'?v+'n':v},2)}catch(e){return String(a)}}return typeof a==='string'?a:String(a)}
['log','info','warn','error','debug'].forEach(function(l){var o=console[l];console[l]=function(){send(l==='debug'?'log':l,arguments);return o.apply(console,arguments)}});
var oc=console.clear;console.clear=function(){parent.postMessage({__nimbus:'clear'},'*');oc.call(console)};
addEventListener('error',function(e){if(e.message)send('error',[e.message+(e.filename?'  ('+e.filename.split('/').pop()+':'+e.lineno+')':'')])});
addEventListener('unhandledrejection',function(e){send('error',['Uncaught (in promise) '+fmt(e.reason)])});
addEventListener('message',function(e){if(e.data&&e.data.__nimbus==='eval'){try{var r=(0,eval)(e.data.code);if(r&&typeof r.then==='function'){r.then(function(v){send('result',[v])},function(x){send('error',[fmt(x)])})}else send('result',[r])}catch(x){send('error',[String(x)])}}});
})();<\/script>`;

function inject(html: string) {
  const m = /<head[^>]*>/i.exec(html);
  if (m) return html.slice(0, m.index + m[0].length) + BRIDGE + html.slice(m.index + m[0].length);
  return BRIDGE + html;
}

/** Choose what to launch: index.html, any html page, or a script entry. */
function entryPoint() {
  const files = ws.files;
  if (files.includes('index.html')) return { html: 'index.html' };
  const active = ws.active;
  if (active && extname(active) === 'html') return { html: active };
  const html = files.find((f) => extname(f) === 'html');
  if (html) return { html };
  const isScript = (f: string) => ['js', 'mjs', 'ts', 'tsx', 'jsx'].includes(extname(f)) && !f.endsWith('.d.ts');
  const script = (active && isScript(active) ? active : null)
    ?? ['main.ts', 'main.js', 'index.ts', 'index.js', 'src/main.ts', 'src/index.ts', 'src/main.js', 'src/index.js', 'app.js', 'main.tsx', 'src/main.tsx', 'src/index.tsx'].find((f) => files.includes(f))
    ?? files.find(isScript);
  return script ? { script } : null;
}

const RUNNER_PAGE = '__nimbus_run__.html';
let warnedFallback = false;
let blobUrls: string[] = [];

const isScriptPath = (p: string) => /\.(m?js|jsx|tsx?|mts)$/i.test(p) && !/\.d\.ts$/i.test(p);

function resolveRef(from: string, spec: string, files: Record<string, string>) {
  if (/^[a-z][a-z0-9+.-]*:|^\/\/|^#/i.test(spec)) return null; // absolute URL or fragment
  const clean = spec.split(/[?#]/)[0];
  const parts = spec.startsWith('/') ? [] : from.split('/').slice(0, -1);
  for (const seg of clean.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(decodeURIComponent(seg));
  }
  const p = parts.join('/');
  for (const c of [p, `${p}.ts`, `${p}.tsx`, `${p}.js`, `${p}.mjs`, `${p}/index.ts`, `${p}/index.js`]) if (c in files) return c;
  return null;
}

/** Fallback when Service Workers are blocked: every file becomes a blob URL and references are rewritten. */
function blobBuild(outputs: Record<string, string>, page: string) {
  blobUrls.forEach((u) => URL.revokeObjectURL(u));
  blobUrls = [];
  const urls = new Map<string, string>();
  const visiting = new Set<string>();
  const urlFor = (path: string): string | null => {
    const done = urls.get(path);
    if (done) return done;
    if (visiting.has(path)) return null; // import cycle: leave as is
    visiting.add(path);
    let content = outputs[path];
    if (isScriptPath(path)) {
      content = content.replace(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])([^'"\n]+)\2/g, (m, pre, q, spec) => {
        const r = resolveRef(path, spec, outputs);
        const u = r && urlFor(r);
        return u ? pre + q + u + q : m;
      });
    } else if (/\.css$/i.test(path)) {
      content = content.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, q, spec) => {
        const r = resolveRef(path, spec, outputs);
        const u = r && urlFor(r);
        return u ? `url(${q}${u}${q})` : m;
      });
    } else if (/\.html?$/i.test(path)) {
      content = content.replace(/\b(src|href)=(["'])([^"']+)\2/gi, (m, attr, q, spec) => {
        const r = resolveRef(path, spec, outputs);
        if (!r || /\.html?$/i.test(r)) return m;
        const u = urlFor(r);
        return u ? `${attr}=${q}${u}${q}` : m;
      });
    }
    const u = URL.createObjectURL(isImagePath(path) && content.startsWith('data:') ? dataUrlToBlob(content) : new Blob([content], { type: mimeOf(path) }));
    blobUrls.push(u);
    urls.set(path, u);
    visiting.delete(path);
    return u;
  };
  return urlFor(page)!;
}

export async function build(): Promise<string | null> {
  const p = ws.project;
  if (!p) return null;
  const started = performance.now();
  if (settings.saveBeforeRun) await ws.saveAll();
  log(`------ Build started: Project: ${p.name} ------`);
  const entry = entryPoint();
  if (!entry) {
    log('Nothing to run. Add an index.html or a .js/.ts file.', 'error');
    return null;
  }
  // 1. compile everything
  const outputs: Record<string, string> = {};
  let compiled = 0;
  for (const path of ws.files) {
    const model = ws.model(path);
    let content = settings.saveBeforeRun ? p.files[path] : (model?.getValue() ?? p.files[path]);
    const ext = extname(path);
    try {
      if (model && (ext === 'ts' || ext === 'tsx' || ext === 'jsx' || ext === 'mts')) {
        content = await transpile(model);
        compiled++;
      }
    } catch (e) {
      log(`${path}: failed to compile (${(e as Error).message})`, 'error');
    }
    outputs[path] = content;
  }
  let page = entry.html;
  if (!page) {
    page = RUNNER_PAGE;
    outputs[page] = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${entry.script}</title><style>body{font:14px system-ui;color:#999;padding:24px}</style></head><body><p>Running <b>${entry.script}</b>. Output is in the Console panel.</p><script type="module" src="${encodeURI(entry.script!)}"></script></body></html>`;
  }
  const packages = bareImports(outputs);
  if (packages.length) log(`Packages from esm.sh: ${packages.join(', ')}`);
  for (const path of Object.keys(outputs)) if (/\.html?$/i.test(path)) outputs[path] = inject(withImportMap(outputs[path], packages));

  // 2. serve: Service Worker if available, otherwise self-contained blob URLs
  let url: string;
  const reg = await ensureWorker().catch(() => null);
  if (reg) {
    const root = new URL(`${p.id}/`, previewRoot);
    const cache = await caches.open(CACHE);
    for (const req of await cache.keys()) if (req.url.startsWith(root.href)) await cache.delete(req);
    for (const [path, content] of Object.entries(outputs)) {
      const body = isImagePath(path) && content.startsWith('data:') ? dataUrlToBlob(content) : content;
      await cache.put(new URL(encodeURI(path), root).href, new Response(body, { headers: { 'Content-Type': mimeOf(path), 'Cache-Control': 'no-store' } }));
    }
    url = new URL(encodeURI(page), root).href + `?v=${Date.now()}`;
  } else {
    if (!warnedFallback) {
      log('Service Workers are unavailable in this browser, so the preview is using blob URLs. Imports, scripts and stylesheets work; fetch() of project files and links between pages will not.', 'warn');
      warnedFallback = true;
    }
    url = blobBuild(outputs, page);
  }

  const { errors, warnings } = markerCounts();
  const ms = Math.round(performance.now() - started);
  if (compiled) log(`Compiled ${compiled} TypeScript/JSX file(s).`);
  if (errors) log(`${errors} error(s) in the Error List. Running anyway; the app may not behave as expected.`, 'warn');
  log(`========== Build: succeeded, ${errors} error(s), ${warnings} warning(s) — ${ms} ms ==========`, errors ? 'warn' : 'ok');
  consoleWrite('system', `Started ${page === RUNNER_PAGE ? entry.script : page}  (${new Date().toLocaleTimeString()})`);
  return url;
}
