import * as monaco from 'monaco-editor';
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

monaco.editor.defineTheme('nimbus-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '6a7a8c', fontStyle: 'italic' },
    { token: 'keyword', foreground: 'b39dff' },
    { token: 'string', foreground: 'e6b673' },
    { token: 'number', foreground: '7fd4c1' },
    { token: 'type', foreground: '6cc3ff' },
  ],
  colors: {
    'editor.background': '#17171d',
    'editor.lineHighlightBackground': '#ffffff08',
    'editorLineNumber.foreground': '#4b4b5c',
    'editorLineNumber.activeForeground': '#a9a9c4',
    'editor.selectionBackground': '#7c6cff44',
    'editorCursor.foreground': '#9d8fff',
    'editorIndentGuide.background1': '#ffffff10',
    'editorWidget.background': '#202028',
    'minimap.background': '#17171d',
  },
});
monaco.editor.defineTheme('nimbus-light', {
  base: 'vs',
  inherit: true,
  rules: [{ token: 'comment', foreground: '6a737d', fontStyle: 'italic' }],
  colors: {
    'editor.background': '#ffffff',
    'editor.selectionBackground': '#7c6cff33',
    'editorCursor.foreground': '#5b4be0',
  },
});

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
