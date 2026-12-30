// A small POSIX-flavoured shell over the project's virtual file system.
import { h, icon } from '../dom';
import { ws } from '../workspace';
import * as commands from '../commands';
import { basename, dirname, join } from '../fs';
import { settings, updateSettings } from '../settings';
import { THEMES, themeById } from '../themes';

type Line = { text: string; kind?: 'cmd' | 'err' | 'ok' | 'dim' };

export function createTerminal() {
  let cwd = '';
  const history: string[] = JSON.parse(localStorage.getItem('nimbus:term-history') || '[]');
  let hi = history.length;
  const out = h('div', { class: 'term-out mono' });
  const promptEl = h('span', { class: 'term-prompt' });
  const input = h('input', { class: 'term-input mono', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Terminal input' });
  const el = h('div', { class: 'terminal', onclick: (e: MouseEvent) => { if (!getSelection()?.toString() && e.target !== input) input.focus(); } },
    out, h('div', { class: 'term-line' }, promptEl, input));

  const print = (...lines: (string | Line)[]) => {
    for (const l of lines) {
      const line = typeof l === 'string' ? { text: l } : l;
      out.append(h('div', { class: `term-row ${line.kind ?? ''}` }, line.text));
    }
    out.scrollTop = out.scrollHeight;
  };
  const err = (t: string) => print({ text: t, kind: 'err' });
  const drawPrompt = () => { promptEl.textContent = `${ws.project?.name ?? 'nimbus'}:${cwd ? '~/' + cwd : '~'}$ `; };

  const resolve = (arg = '') => {
    if (arg === '~' || arg === '/') return '';
    const base = arg.startsWith('/') || arg.startsWith('~/') ? '' : cwd;
    const parts = base ? base.split('/') : [];
    for (const seg of arg.replace(/^~?\//, '').split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') parts.pop(); else parts.push(seg);
    }
    return parts.join('/');
  };
  const isDir = (p: string) => p === '' || ws.isFolder(p);
  const isFile = (p: string) => !!ws.project && p in ws.project.files;
  const read = (p: string) => (/\.(png|jpe?g|gif|webp|ico|bmp|avif)$/i.test(p) ? `[binary image, ${ws.project?.files[p]?.length ?? 0} bytes as data URL]` : ws.model(p)?.getValue() ?? ws.project?.files[p] ?? '');
  const children = (dir: string) => {
    const names = new Map<string, boolean>();
    const prefix = dir ? dir + '/' : '';
    for (const f of [...ws.files, ...(ws.project?.folders ?? [])]) {
      if (!f.startsWith(prefix) || f === dir) continue;
      const rest = f.slice(prefix.length);
      const name = rest.split('/')[0];
      names.set(name, rest.includes('/') || ws.isFolder(prefix + name));
    }
    return [...names].sort((a, b) => (a[1] === b[1] ? a[0].localeCompare(b[0]) : a[1] ? -1 : 1));
  };
  const write = async (p: string, content: string) => {
    if (isFile(p)) { ws.model(p)?.setValue(content); await ws.save(p); }
    else await ws.createFile(p, content, false);
  };

  function tokenize(line: string) {
    const tokens: string[] = [];
    let cur = '', quote: string | null = null, has = false;
    for (const ch of line) {
      if (quote) { if (ch === quote) quote = null; else cur += ch; continue; }
      if (ch === '"' || ch === "'") { quote = ch; has = true; continue; }
      if (/\s/.test(ch)) { if (cur || has) tokens.push(cur); cur = ''; has = false; continue; }
      cur += ch;
    }
    if (cur || has) tokens.push(cur);
    return tokens;
  }

  const HELP: [string, string][] = [
    ['ls [dir]', 'list files'], ['tree [dir]', 'show the folder tree'], ['cd <dir>', 'change directory'], ['pwd', 'print working directory'],
    ['cat <file>', 'print a file'], ['head|tail [-n N] <file>', 'first/last lines'], ['wc <file>', 'count lines, words, chars'],
    ['grep <text> [dir]', 'search file contents'], ['find <name>', 'find files by name'],
    ['touch <file>', 'create an empty file'], ['mkdir <dir>', 'create a folder'], ['rm [-r] <path>', 'delete'],
    ['mv <from> <to>', 'move or rename'], ['cp <from> <to>', 'copy a file'], ['echo <text> [> file]', 'print or write text'],
    ['open <file>', 'open in the editor (alias: code)'], ['run', 'run the project (F5)'], ['python <file.py>', 'run a Python file'],
    ['stop', 'stop the running app'], ['save', 'save all files'], ['zip', 'download the project as .zip'], ['share', 'copy a share link'],
    ['theme [dark|light]', 'switch color theme'], ['history', 'show command history'], ['clear', 'clear the terminal (Ctrl+L)'],
  ];

  async function exec(line: string) {
    // `>` and `>>` redirection for echo / cat
    let redirect: { path: string; append: boolean } | null = null;
    const m = /\s(>>?)\s*(\S+)\s*$/.exec(line);
    if (m) { redirect = { path: resolve(m[2]), append: m[1] === '>>' }; line = line.slice(0, m.index); }
    const [cmd, ...args] = tokenize(line);
    const flags = new Set(args.filter((a) => /^-\w+$/.test(a)).flatMap((a) => a.slice(1).split('')));
    const pos = args.filter((a) => !/^-\w+$/.test(a));
    const captured: string[] = [];
    const emit = (t: string) => (redirect ? captured.push(t) : print(t));

    switch (cmd) {
      case undefined: break;
      case 'help': print(...HELP.map(([c, d]) => ({ text: `  ${c.padEnd(26)}${d}`, kind: 'dim' as const }))); break;
      case 'clear': case 'cls': out.replaceChildren(); break;
      case 'pwd': emit('~/' + cwd); break;
      case 'ls': case 'dir': {
        const dir = resolve(pos[0]);
        if (isFile(dir)) { emit(basename(dir)); break; }
        if (!isDir(dir)) { err(`ls: ${pos[0]}: no such directory`); break; }
        const items = children(dir);
        if (flags.has('l')) for (const [n, d] of items) emit(`${d ? 'd' : '-'}  ${d ? ''.padStart(8) : String(read(join(dir, n)).length).padStart(8)}  ${n}${d ? '/' : ''}`);
        else emit(items.map(([n, d]) => (d ? n + '/' : n)).join('   ') || '(empty)');
        break;
      }
      case 'tree': {
        const root = resolve(pos[0]);
        if (!isDir(root)) { err(`tree: ${pos[0]}: no such directory`); break; }
        emit(root ? basename(root) : (ws.project?.name ?? '.'));
        const walk = (dir: string, pre: string) => children(dir).forEach(([n, d], i, arr) => {
          const last = i === arr.length - 1;
          emit(`${pre}${last ? '└── ' : '├── '}${n}${d ? '/' : ''}`);
          if (d) walk(join(dir, n), pre + (last ? '    ' : '│   '));
        });
        walk(root, '');
        break;
      }
      case 'cd': {
        const dir = resolve(pos[0] ?? '~');
        if (!isDir(dir)) err(`cd: ${pos[0]}: no such directory`); else cwd = dir;
        break;
      }
      case 'cat': case 'type': {
        if (!pos.length) { err('usage: cat <file>'); break; }
        for (const a of pos) { const p = resolve(a); if (isFile(p)) emit(read(p).replace(/\n$/, '')); else err(`cat: ${a}: no such file`); }
        break;
      }
      case 'head': case 'tail': {
        const n = Number(args[args.indexOf('-n') + 1]) || 10;
        const file = pos.filter((a) => !/^\d+$/.test(a))[0];
        const p = resolve(file);
        if (!isFile(p)) { err(`${cmd}: ${file ?? ''}: no such file`); break; }
        const lines = read(p).split('\n');
        emit((cmd === 'head' ? lines.slice(0, n) : lines.slice(-n)).join('\n'));
        break;
      }
      case 'wc': {
        const p = resolve(pos[0]);
        if (!isFile(p)) { err(`wc: ${pos[0] ?? ''}: no such file`); break; }
        const t = read(p);
        emit(`${String(t.split('\n').length).padStart(6)} ${String(t.split(/\s+/).filter(Boolean).length).padStart(6)} ${String(t.length).padStart(7)} ${pos[0]}`);
        break;
      }
      case 'grep': {
        if (!pos[0]) { err('usage: grep <text> [dir]'); break; }
        const needle = flags.has('i') ? pos[0].toLowerCase() : pos[0];
        const dir = resolve(pos[1]);
        let hits = 0;
        for (const f of ws.files) {
          if (dir && !f.startsWith(dir + '/') && f !== dir) continue;
          read(f).split('\n').forEach((l, i) => {
            if ((flags.has('i') ? l.toLowerCase() : l).includes(needle)) { hits++; emit(`${f}:${i + 1}: ${l.trim().slice(0, 160)}`); }
          });
        }
        if (!hits) print({ text: 'no matches', kind: 'dim' });
        break;
      }
      case 'find': {
        const q = (pos[0] ?? '').replace(/\*/g, '').toLowerCase();
        const found = ws.files.filter((f) => basename(f).toLowerCase().includes(q));
        found.forEach((f) => emit(f));
        if (!found.length) print({ text: 'no files found', kind: 'dim' });
        break;
      }
      case 'touch': for (const a of pos) { const p = resolve(a); if (!isFile(p)) await ws.createFile(p, '', false); } break;
      case 'mkdir': for (const a of pos) { const p = resolve(a); if (!ws.exists(p)) await ws.createFolder(p); } break;
      case 'rm': case 'del': {
        for (const a of pos) {
          const p = resolve(a);
          if (!p) { err('rm: refusing to remove the project root'); continue; }
          if (!ws.exists(p)) { err(`rm: ${a}: no such file or directory`); continue; }
          if (ws.isFolder(p) && !flags.has('r')) { err(`rm: ${a}: is a directory (use rm -r)`); continue; }
          await ws.delete(p);
        }
        break;
      }
      case 'mv': case 'cp': {
        if (pos.length < 2) { err(`usage: ${cmd} <from> <to>`); break; }
        const from = resolve(pos[0]);
        let to = resolve(pos[1]);
        if (!ws.exists(from)) { err(`${cmd}: ${pos[0]}: no such file or directory`); break; }
        if (isDir(to) && ws.exists(to) || to === '') to = join(to, basename(from));
        if (cmd === 'mv') await ws.rename(from, to);
        else if (isFile(from)) await ws.createFile(to, read(from), false);
        else err('cp: copying folders is not supported yet');
        break;
      }
      case 'echo': emit(pos.join(' ')); break;
      case 'open': case 'code': {
        const p = resolve(pos[0]);
        if (isFile(p)) ws.openFile(p); else err(`open: ${pos[0] ?? ''}: no such file`);
        break;
      }
      case 'run': case 'npm': case 'start': commands.run('build.run'); print({ text: 'Running… (output appears in Preview/Console)', kind: 'dim' }); break;
      case 'python': case 'python3': case 'py': {
        const p = resolve(pos[0]);
        if (!pos[0] || !isFile(p)) { err(pos[0] ? `python: can't open file '${pos[0]}'` : 'usage: python <file.py>  (an interactive REPL is not available yet)'); break; }
        ws.openFile(p);
        commands.run('build.run');
        print({ text: `Running ${p}… (output appears in the Console tab)`, kind: 'dim' });
        break;
      }
      case 'node': err('node: not available in the browser. Use `run` to execute your JavaScript in the preview.'); break;
      case 'stop': commands.run('build.stop'); break;
      case 'save': await ws.saveAll(); print({ text: 'All files saved.', kind: 'ok' }); break;
      case 'zip': commands.run('file.download'); break;
      case 'share': commands.run('file.share'); break;
      case 'theme': {
        if (pos[0] && !THEMES.some((t) => t.id === pos[0])) { print({ text: `Themes: ${THEMES.map((t) => t.id).join(', ')}`, kind: 'dim' }); break; }
        updateSettings({ theme: pos[0] ?? (themeById(settings.theme).kind === 'dark' ? 'modern-light' : 'modern-dark') });
        break;
      }
      case 'history': history.forEach((c, i) => emit(`${String(i + 1).padStart(4)}  ${c}`)); break;
      case 'date': emit(new Date().toString()); break;
      case 'whoami': emit('you'); break;
      case 'exit': commands.run('view.togglePanel'); break;
      default: err(`${cmd}: command not found. Type "help" for a list of commands.`);
    }
    if (redirect) {
      const text = captured.join('\n') + '\n';
      const prev = redirect.append && isFile(redirect.path) ? read(redirect.path) : '';
      await write(redirect.path, prev + text);
    }
  }

  function complete() {
    const v = input.value;
    const tokens = v.split(' ');
    const last = tokens.pop() ?? '';
    if (!tokens.length) {
      const cmds = HELP.map(([c]) => c.split(/[ |]/)[0]).filter((c) => c.startsWith(last));
      if (cmds.length === 1) input.value = cmds[0] + ' ';
      else if (cmds.length) print({ text: cmds.join('   '), kind: 'dim' });
      return;
    }
    const dirPart = last.includes('/') ? last.slice(0, last.lastIndexOf('/') + 1) : '';
    const dir = resolve(dirPart || '.');
    const prefix = last.slice(dirPart.length);
    const matches = children(dir).filter(([n]) => n.startsWith(prefix));
    if (matches.length === 1) {
      const [n, d] = matches[0];
      input.value = [...tokens, dirPart + n + (d ? '/' : ' ')].join(' ');
    } else if (matches.length > 1) {
      let common = matches[0][0];
      for (const [n] of matches) while (!n.startsWith(common)) common = common.slice(0, -1);
      if (common.length > prefix.length) input.value = [...tokens, dirPart + common].join(' ');
      else print({ text: matches.map(([n, d]) => (d ? n + '/' : n)).join('   '), kind: 'dim' });
    }
  }

  input.addEventListener('keydown', async (e) => {
    if (e.key === 'Enter') {
      const line = input.value;
      input.value = '';
      print({ text: promptEl.textContent + line, kind: 'cmd' });
      if (line.trim()) { history.push(line); history.splice(0, Math.max(0, history.length - 200)); localStorage.setItem('nimbus:term-history', JSON.stringify(history)); }
      hi = history.length;
      try { await exec(line.trim()); } catch (ex) { err(String((ex as Error).message ?? ex)); }
      if (cwd && !isDir(cwd)) cwd = dirname(cwd);
      drawPrompt();
    } else if (e.key === 'ArrowUp') { e.preventDefault(); if (hi > 0) input.value = history[--hi]; }
    else if (e.key === 'ArrowDown') { e.preventDefault(); hi = Math.min(history.length, hi + 1); input.value = history[hi] ?? ''; }
    else if (e.key === 'Tab') { e.preventDefault(); complete(); }
    else if (e.key === 'l' && e.ctrlKey) { e.preventDefault(); out.replaceChildren(); }
    else if (e.key === 'c' && e.ctrlKey && !input.selectionStart && !getSelection()?.toString()) { print({ text: promptEl.textContent + input.value + '^C', kind: 'cmd' }); input.value = ''; }
  });

  drawPrompt();
  print({ text: 'Nimbus terminal: a shell over your project files. Type "help" to see commands.', kind: 'dim' });
  ws.on('project', () => { cwd = ''; drawPrompt(); });
  return { el, focus: () => input.focus(), icon: icon('terminal') };
}
