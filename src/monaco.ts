import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import JsonWorker from 'monaco-editor/language/json/json.worker.js?worker';
import CssWorker from 'monaco-editor/language/css/css.worker.js?worker';
import HtmlWorker from 'monaco-editor/language/html/html.worker.js?worker';
import TsWorker from 'monaco-editor/language/typescript/ts.worker.js?worker';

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
