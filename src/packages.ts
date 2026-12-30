// "npm install"-free packages: bare imports (`import confetti from 'canvas-confetti'`) are
// resolved to esm.sh with an automatically generated import map, and get loose editor types.
const IMPORT_RE = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])([^'"\n]+)\1/g;
const SCRIPT_RE = /\.(m?js|jsx|tsx?|mts)$/i;
const isBare = (spec: string) => !/^(\.|\/|[a-z][a-z0-9+.-]*:)/i.test(spec);

/** Package specifiers imported anywhere in the project's scripts (HTML inline modules included). */
export function bareImports(files: Record<string, string>) {
  const found = new Set<string>();
  for (const [path, text] of Object.entries(files)) {
    if (path.endsWith('.d.ts') || !(SCRIPT_RE.test(path) || /\.html?$/i.test(path))) continue;
    let src = text;
    if (/\.html?$/i.test(path)) src = [...text.matchAll(/<script\b[^>]*type=["']module["'][^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).join('\n');
    for (const m of src.matchAll(IMPORT_RE)) if (isBare(m[2])) found.add(m[2]);
  }
  return [...found].sort();
}

/** Module names already declared by the project's own .d.ts files. */
export function declaredModules(files: Record<string, string>) {
  const out = new Set<string>();
  for (const [path, text] of Object.entries(files)) {
    if (!path.endsWith('.d.ts')) continue;
    for (const m of text.matchAll(/declare\s+module\s+['"]([^'"]+)['"]/g)) out.add(m[1]);
  }
  return out;
}

export const cdnUrl = (spec: string) => `https://esm.sh/${spec}`;

/** Add esm.sh entries for unmapped bare imports to the page's import map (creating one if needed). */
export function withImportMap(html: string, specs: string[]) {
  if (!specs.length) return html;
  const mapRe = /<script\b[^>]*type=["']importmap["'][^>]*>([\s\S]*?)<\/script>/i;
  const existing = mapRe.exec(html);
  let map: { imports?: Record<string, string>; scopes?: unknown } = {};
  if (existing) {
    try { map = JSON.parse(existing[1]); } catch { return html; } // leave a hand-written (even broken) map alone
  }
  const imports = { ...(map.imports ?? {}) };
  let added = 0;
  for (const s of specs) {
    const covered = s in imports || Object.keys(imports).some((k) => k.endsWith('/') && s.startsWith(k));
    if (!covered) { imports[s] = cdnUrl(s); added++; }
  }
  if (!added) return html;
  const tag = `<script type="importmap">${JSON.stringify({ ...map, imports }, null, 2)}</script>`;
  if (existing) return html.slice(0, existing.index) + tag + html.slice(existing.index + existing[0].length);
  const head = /<head[^>]*>/i.exec(html);
  return head ? html.slice(0, head.index + head[0].length) + tag + html.slice(head.index + head[0].length) : tag + html;
}
