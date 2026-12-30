import * as monaco from 'monaco-editor';
import { defineMonacoThemes } from './themes';
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import JsonWorker from 'monaco-editor/language/json/json.worker.js?worker';
import CssWorker from 'monaco-editor/language/css/css.worker.js?worker';
import HtmlWorker from 'monaco-editor/language/html/html.worker.js?worker';
import TsWorker from 'monaco-editor/language/typescript/ts.worker.js?worker';
import { emmetHTML, emmetCSS } from 'emmet-monaco-es';

(self as any).MonacoEnvironment = {
  getWorker(_id: string, label: string) {
    switch (label) {
      case 'json': return new JsonWorker();
      case 'css': case 'scss': case 'less': return new CssWorker();
      case 'html': case 'handlebars': case 'razor': return new HtmlWorker();
      case 'typescript': case 'javascript': return new TsWorker();
      default: return new EditorWorker();
    }
  },
};

emmetHTML(monaco as any, ['html']);
emmetCSS(monaco as any, ['css', 'scss', 'less']);

const ts = monaco.typescript;
const compilerOptions = {
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.NodeJs,
  allowJs: true,
  allowNonTsExtensions: true,
  esModuleInterop: true,
  jsx: ts.JsxEmit.React,
  strict: true,
  isolatedModules: true,
  sourceMap: false,
  lib: ['es2022', 'dom', 'dom.iterable'],
};
ts.typescriptDefaults.setCompilerOptions(compilerOptions);
ts.javascriptDefaults.setCompilerOptions({ ...compilerOptions, strict: false, checkJs: false });
ts.typescriptDefaults.setEagerModelSync(true);
ts.javascriptDefaults.setEagerModelSync(true);

defineMonacoThemes(monaco);

// Inlay hints are computed by the worker but only shown when the editor's inlayHints option is on,
// so the Inlay Hints toggle never restarts the language service.
const inlay = {
  includeInlayParameterNameHints: 'literals', includeInlayFunctionParameterTypeHints: true,
  includeInlayVariableTypeHints: true, includeInlayPropertyDeclarationTypeHints: true,
  includeInlayFunctionLikeReturnTypeHints: true, includeInlayEnumMemberValueHints: true,
} as const;
ts.typescriptDefaults.setInlayHintsOptions(inlay);
ts.javascriptDefaults.setInlayHintsOptions(inlay);

/**
 * Monaco only re-checks a model when that model changes, so errors that depend on other
 * files go stale (right after a project opens, or after editing an exported type).
 * This asks the running TS worker for fresh diagnostics for every TS/JS model and
 * replaces their markers. Unlike changing the defaults, it doesn't restart the worker.
 */
let revalidateTimer: number | undefined;
export function revalidateAll(delay = 400) {
  clearTimeout(revalidateTimer);
  revalidateTimer = window.setTimeout(() => void revalidateNow(), delay);
}

function flatten(msg: string | { messageText: string; next?: any[] }, indent = 0): string {
  if (typeof msg === 'string') return msg;
  let out = msg.messageText;
  for (const n of msg.next ?? []) out += '\n' + '  '.repeat(indent + 1) + flatten(n, indent + 1);
  return out;
}

async function revalidateNow() {
  for (const lang of ['typescript', 'javascript'] as const) {
    const models = monaco.editor.getModels().filter((m) => m.getLanguageId() === lang && !m.isDisposed());
    if (!models.length) continue;
    try {
      const getWorker = lang === 'typescript' ? await ts.getTypeScriptWorker() : await ts.getJavaScriptWorker();
      const opts = (lang === 'typescript' ? ts.typescriptDefaults : ts.javascriptDefaults).getDiagnosticsOptions();
      const ignore = new Set(opts.diagnosticCodesToIgnore ?? []);
      for (const model of models) {
        const worker = await getWorker(model.uri);
        const uri = model.uri.toString();
        const [syn, sem] = await Promise.all([
          opts.noSyntaxValidation ? [] : worker.getSyntacticDiagnostics(uri),
          opts.noSemanticValidation ? [] : worker.getSemanticDiagnostics(uri),
        ]);
        if (model.isDisposed()) continue;
        const markers = [...syn, ...sem].filter((d: any) => !ignore.has(d.code)).map((d: any) => {
          const start = model.getPositionAt(d.start ?? 0);
          const end = model.getPositionAt((d.start ?? 0) + (d.length ?? 0));
          return {
            severity: d.category === 1 ? monaco.MarkerSeverity.Error : d.category === 0 ? monaco.MarkerSeverity.Warning : monaco.MarkerSeverity.Info,
            startLineNumber: start.lineNumber, startColumn: start.column,
            endLineNumber: end.lineNumber, endColumn: end.column,
            message: flatten(d.messageText), code: String(d.code),
            tags: d.reportsUnnecessary ? [monaco.MarkerTag.Unnecessary] : d.reportsDeprecated ? [monaco.MarkerTag.Deprecated] : [],
          };
        });
        monaco.editor.setModelMarkers(model, lang, markers);
      }
    } catch {
      /* worker not ready yet; the next edit will try again */
    }
  }
}

let ambientKey = '';
/** Loose `declare module 'x';` declarations so imports of CDN packages type-check as `any`. */
export function setAmbientModules(names: string[]) {
  const key = names.join('\n');
  if (key === ambientKey) return;
  ambientKey = key;
  const content = names.map((n) => `declare module ${JSON.stringify(n)};`).join('\n');
  ts.typescriptDefaults.addExtraLib(content, 'file:///__nimbus__/packages.d.ts');
  ts.javascriptDefaults.addExtraLib(content, 'file:///__nimbus__/packages.d.ts');
}

/** Compile a TS/TSX/JSX model to JavaScript using Monaco's TypeScript worker. */
export async function transpile(model: monaco.editor.ITextModel): Promise<string> {
  const lang = model.getLanguageId();
  const getWorker = lang === 'typescript' ? await ts.getTypeScriptWorker() : await ts.getJavaScriptWorker();
  const worker = await getWorker(model.uri);
  const out = await worker.getEmitOutput(model.uri.toString());
  const js = out.outputFiles.find((f: any) => f.name.endsWith('.js'));
  return js ? js.text : model.getValue();
}

export { monaco };
if (import.meta.env.DEV) (window as any).monaco = monaco;

export interface NavItem { text: string; kind: string; start: number; end: number; children: NavItem[] }
/** Symbol tree for a TS/JS model from the language service (null for other languages). */
export async function navigationTree(model: monaco.editor.ITextModel): Promise<NavItem[] | null> {
  const lang = model.getLanguageId();
  if (lang !== 'typescript' && lang !== 'javascript') return null;
  const get = lang === 'typescript' ? await ts.getTypeScriptWorker() : await ts.getJavaScriptWorker();
  const worker = await get(model.uri);
  const tree = await worker.getNavigationTree(model.uri.toString());
  if (!tree) return [];
  const conv = (n: any): NavItem => ({
    text: n.text, kind: n.kind,
    start: n.spans?.[0]?.start ?? 0,
    end: (n.spans?.[0]?.start ?? 0) + (n.spans?.[0]?.length ?? 0),
    children: (n.childItems ?? []).filter((c: any) => c.kind !== 'alias').map(conv),
  });
  return (tree.childItems ?? []).filter((c: any) => c.kind !== 'alias').map(conv);
}
