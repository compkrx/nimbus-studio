export interface Template {
  id: string;
  name: string;
  description: string;
  icon: string;
  tags: string[];
  files: Record<string, string>;
  open: string[];
}

const webHtml = (title: string, script: string, module = false) => `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
  <link rel="stylesheet" href="style.css" />
</head>
<body>
  <main class="card">
    <h1>${title}</h1>
    <p>Edit the files in the Solution Explorer, then press <kbd>F5</kbd> to run.</p>
    <button id="counter">Clicked 0 times</button>
  </main>
  <script${module ? ' type="module"' : ''} src="${script}"></script>
</body>
</html>
`;

const webCss = `:root {
  font-family: system-ui, sans-serif;
  color-scheme: light dark;
}

body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  background: linear-gradient(135deg, #1f1c3a, #0e2a35);
  color: #f3f3f8;
}

.card {
  padding: 2.5rem 3rem;
  border-radius: 16px;
  background: rgb(255 255 255 / 0.06);
  border: 1px solid rgb(255 255 255 / 0.12);
  text-align: center;
}

kbd {
  padding: 2px 6px;
  border-radius: 4px;
  background: rgb(255 255 255 / 0.15);
}

button {
  font: inherit;
  padding: 0.6rem 1.2rem;
  border: 0;
  border-radius: 8px;
  background: #7c6cff;
  color: white;
  cursor: pointer;
}
`;

export const TEMPLATES: Template[] = [
  {
    id: 'web',
    name: 'Web App (HTML, CSS, JS)',
    description: 'A static website with a stylesheet and a script. Runs instantly in the live preview.',
    icon: 'globe',
    tags: ['HTML', 'CSS', 'JavaScript'],
    open: ['index.html', 'app.js'],
    files: {
      'index.html': webHtml('My Web App', 'app.js'),
      'style.css': webCss,
      'app.js': `const button = document.querySelector('#counter');
let count = 0;

button.addEventListener('click', () => {
  count++;
  button.textContent = \`Clicked \${count} time\${count === 1 ? '' : 's'}\`;
  console.log('click', count);
});

console.log('App started at', new Date().toLocaleTimeString());
`,
    },
  },
  {
    id: 'ts-web',
    name: 'TypeScript Web App',
    description: 'ES modules written in TypeScript, type-checked in the editor and compiled on run.',
    icon: 'symbol-method',
    tags: ['TypeScript', 'ES Modules'],
    open: ['src/main.ts', 'src/counter.ts'],
    files: {
      'index.html': webHtml('TypeScript App', 'src/main.ts', true),
      'style.css': webCss,
      'src/main.ts': `import { createCounter } from './counter';

const button = document.querySelector<HTMLButtonElement>('#counter')!;
const counter = createCounter((value) => {
  button.textContent = \`Clicked \${value} time\${value === 1 ? '' : 's'}\`;
});

button.addEventListener('click', () => counter.increment());
console.info('TypeScript app ready');
`,
      'src/counter.ts': `export interface Counter {
  readonly value: number;
  increment(): void;
  reset(): void;
}

export function createCounter(onChange: (value: number) => void): Counter {
  let value = 0;
  return {
    get value() {
      return value;
    },
    increment() {
      onChange(++value);
    },
    reset() {
      value = 0;
      onChange(value);
    },
  };
}
`,
      'tsconfig.json': `{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "strict": true
  }
}
`,
    },
  },
  {
    id: 'react',
    name: 'React App (TSX)',
    description: 'React 19 with TypeScript and JSX, loaded from a CDN via an import map. No build tools needed.',
    icon: 'symbol-misc',
    tags: ['React', 'TypeScript', 'JSX'],
    open: ['src/App.tsx', 'src/main.tsx'],
    files: {
      'index.html': `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>React App</title>
  <link rel="stylesheet" href="style.css" />
  <script type="importmap">
    {
      "imports": {
        "react": "https://esm.sh/react@19",
        "react-dom/client": "https://esm.sh/react-dom@19/client"
      }
    }
  </script>
</head>
<body>
  <div id="root"></div>
  <script type="module" src="src/main.tsx"></script>
</body>
</html>
`,
      'style.css': webCss.replace('.card {', '#root .card {'),
      'src/main.tsx': `import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';

createRoot(document.getElementById('root')!).render(<App />);
`,
      'src/App.tsx': `import React, { useState } from 'react';

export function App() {
  const [count, setCount] = useState(0);
  const [todos, setTodos] = useState<string[]>(['Edit src/App.tsx', 'Save to see live reload']);
  const [text, setText] = useState('');

  function add(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setTodos([...todos, text.trim()]);
    setText('');
  }

  return (
    <main className="card">
      <h1>React App</h1>
      <button onClick={() => setCount(count + 1)}>Clicked {count} times</button>
      <form onSubmit={add} style={{ marginTop: 24, display: 'flex', gap: 8 }}>
        <input value={text} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setText(e.target.value)} placeholder="Add a todo" />
        <button type="submit">Add</button>
      </form>
      <ul style={{ textAlign: 'left' }}>
        {todos.map((t, i) => (
          <li key={i}>{t}</li>
        ))}
      </ul>
    </main>
  );
}
`,
      'src/cdn.d.ts': `// Loose types for packages loaded from the CDN via the import map in index.html.
// For full IntelliSense you could paste the real type definitions here instead.
declare module 'react' {
  const React: any;
  export default React;
  export const useState: <T>(initial: T) => [T, (value: T) => void];
  export const useEffect: (effect: () => void | (() => void), deps?: unknown[]) => void;
  export const useRef: <T>(initial: T) => { current: T };
  export const useMemo: <T>(factory: () => T, deps: unknown[]) => T;
  export type ReactNode = any;
}
declare module 'react-dom/client' {
  export const createRoot: (el: Element) => { render(node: any): void };
}
declare namespace React {
  type FormEvent = { preventDefault(): void };
  type ChangeEvent<T = Element> = { target: T };
}
declare namespace JSX {
  interface IntrinsicElements {
    [name: string]: any;
  }
}
`,
    },
  },
  {
    id: 'vue',
    name: 'Vue App',
    description: 'Vue 3 with the Composition API, loaded from a CDN. Reactive UI with no build step.',
    icon: 'symbol-structure',
    tags: ['Vue', 'JavaScript'],
    open: ['app.js', 'index.html'],
    files: {
      'index.html': `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Vue App</title>
  <link rel="stylesheet" href="style.css" />
  <script type="importmap">
    { "imports": { "vue": "https://esm.sh/vue@3/dist/vue.esm-browser.prod.js" } }
  </script>
</head>
<body>
  <div id="app" class="card">
    <h1>{{ title }}</h1>
    <input v-model="name" placeholder="Your name" />
    <p v-if="name">Hello, <strong>{{ name }}</strong>! Your name has {{ name.length }} letters.</p>
    <button @click="count++">Clicked {{ count }} {{ count === 1 ? 'time' : 'times' }}</button>
  </div>
  <script type="module" src="app.js"></script>
</body>
</html>
`,
      'style.css': webCss + `
input {
  font: inherit;
  padding: 0.5rem 0.8rem;
  border-radius: 8px;
  border: 1px solid rgb(255 255 255 / 0.2);
  background: rgb(0 0 0 / 0.2);
  color: inherit;
  display: block;
  margin: 0 auto 1rem;
}
`,
      'app.js': `import { createApp, ref } from 'vue';

createApp({
  setup() {
    const title = ref('Vue App');
    const name = ref('');
    const count = ref(0);
    return { title, name, count };
  },
}).mount('#app');

console.log('Vue', 'mounted');
`,
    },
  },
  {
    id: 'tailwind',
    name: 'Tailwind Landing Page',
    description: 'A responsive landing page styled with Tailwind CSS utility classes (Play CDN).',
    icon: 'layout',
    tags: ['HTML', 'Tailwind CSS'],
    open: ['index.html'],
    files: {
      'index.html': `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Launch</title>
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-slate-950 text-slate-100 antialiased">
  <header class="max-w-5xl mx-auto flex items-center justify-between p-6">
    <span class="font-bold text-xl tracking-tight">◆ Launch</span>
    <nav class="hidden sm:flex gap-6 text-slate-400">
      <a href="#features" class="hover:text-white">Features</a>
      <a href="#pricing" class="hover:text-white">Pricing</a>
    </nav>
  </header>

  <main class="max-w-5xl mx-auto px-6">
    <section class="py-24 text-center">
      <h1 class="text-5xl sm:text-6xl font-extrabold tracking-tight">
        Ship your idea <span class="text-indigo-400">this weekend</span>
      </h1>
      <p class="mt-6 text-lg text-slate-400 max-w-2xl mx-auto">
        Edit this page in Nimbus Studio. Every Tailwind class works instantly, with no build step.
      </p>
      <div class="mt-10 flex justify-center gap-4">
        <a href="#" class="rounded-lg bg-indigo-500 px-6 py-3 font-semibold hover:bg-indigo-400">Get started</a>
        <a href="#features" class="rounded-lg border border-slate-700 px-6 py-3 font-semibold hover:bg-slate-800">Learn more</a>
      </div>
    </section>

    <section id="features" class="grid sm:grid-cols-3 gap-6 pb-24">
      <div class="rounded-xl border border-slate-800 p-6 bg-slate-900/50">
        <h3 class="font-semibold text-lg">Fast</h3>
        <p class="mt-2 text-slate-400">Utility classes keep your styles next to your markup.</p>
      </div>
      <div class="rounded-xl border border-slate-800 p-6 bg-slate-900/50">
        <h3 class="font-semibold text-lg">Responsive</h3>
        <p class="mt-2 text-slate-400">Try the phone and tablet sizes in the preview toolbar.</p>
      </div>
      <div class="rounded-xl border border-slate-800 p-6 bg-slate-900/50">
        <h3 class="font-semibold text-lg">Yours</h3>
        <p class="mt-2 text-slate-400">Download as a .zip and host it anywhere.</p>
      </div>
    </section>
  </main>
</body>
</html>
`,
    },
  },
  {
    id: 'three',
    name: 'Three.js 3D Scene',
    description: 'A lit, animated 3D scene with orbit controls using Three.js from a CDN.',
    icon: 'symbol-ruler',
    tags: ['Three.js', '3D', 'WebGL'],
    open: ['scene.js'],
    files: {
      'index.html': `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Three.js Scene</title>
  <style>html, body { margin: 0; height: 100%; overflow: hidden; background: #0b0b14; }</style>
  <script type="importmap">
    {
      "imports": {
        "three": "https://esm.sh/three@0.170.0",
        "three/addons/": "https://esm.sh/three@0.170.0/examples/jsm/"
      }
    }
  </script>
</head>
<body>
  <script type="module" src="scene.js"></script>
</body>
</html>
`,
      'scene.js': `import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(devicePixelRatio);
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 100);
camera.position.set(3, 2, 5);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

scene.add(new THREE.HemisphereLight(0xb1a7ff, 0x202030, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 2);
sun.position.set(5, 5, 3);
scene.add(sun);

const knot = new THREE.Mesh(
  new THREE.TorusKnotGeometry(1, 0.32, 200, 32),
  new THREE.MeshStandardMaterial({ color: 0x7c6cff, metalness: 0.4, roughness: 0.25 }),
);
scene.add(knot);

const grid = new THREE.GridHelper(20, 40, 0x444466, 0x222233);
grid.position.y = -1.6;
scene.add(grid);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

renderer.setAnimationLoop((t) => {
  knot.rotation.x = t / 2000;
  knot.rotation.y = t / 1500;
  controls.update();
  renderer.render(scene, camera);
});
console.log('Drag to orbit, scroll to zoom.');
`,
    },
  },
  {
    id: 'python',
    name: 'Python Script',
    description: 'Real CPython 3.13 running in your browser via WebAssembly (Pyodide). Imports like numpy install automatically.',
    icon: 'symbol-namespace',
    tags: ['Python', 'Pyodide'],
    open: ['main.py', 'shapes.py'],
    files: {
      'main.py': `from shapes import Circle, Rectangle
import statistics

shapes = [Circle(1.5), Rectangle(2, 3), Circle(0.5), Rectangle(4, 1)]

print(f"{'Shape':<12}{'Area':>8}")
print("-" * 20)
for s in sorted(shapes, key=lambda s: s.area(), reverse=True):
    print(f"{s.name:<12}{s.area():>8.2f}")

areas = [s.area() for s in shapes]
print()
print("mean area:  ", round(statistics.mean(areas), 2))
print("median area:", round(statistics.median(areas), 2))

# Packages from the Pyodide distribution load on demand, e.g.:
# import numpy as np
# print(np.linspace(0, 1, 5))
`,
      'shapes.py': `import math
from dataclasses import dataclass


@dataclass
class Circle:
    radius: float
    name: str = "circle"

    def area(self) -> float:
        return math.pi * self.radius ** 2


@dataclass
class Rectangle:
    width: float
    height: float
    name: str = "rectangle"

    def area(self) -> float:
        return self.width * self.height
`,
    },
  },
  {
    id: 'console',
    name: 'Console App (TypeScript)',
    description: 'No UI, just code. Output goes to the Console panel, like a terminal program.',
    icon: 'terminal',
    tags: ['TypeScript', 'Console'],
    open: ['main.ts'],
    files: {
      'main.ts': `type Shape =
  | { kind: 'circle'; radius: number }
  | { kind: 'rect'; width: number; height: number };

function area(shape: Shape): number {
  switch (shape.kind) {
    case 'circle':
      return Math.PI * shape.radius ** 2;
    case 'rect':
      return shape.width * shape.height;
  }
}

const shapes: Shape[] = [
  { kind: 'circle', radius: 2 },
  { kind: 'rect', width: 3, height: 4 },
];

for (const s of shapes) {
  console.log(\`\${s.kind.padEnd(6)} area = \${area(s).toFixed(2)}\`);
}

console.log({ total: shapes.reduce((sum, s) => sum + area(s), 0) });
`,
    },
  },
  {
    id: 'canvas',
    name: 'Canvas Playground',
    description: 'A full-window canvas with an animation loop: a starting point for games and generative art.',
    icon: 'paintcan',
    tags: ['Canvas', 'JavaScript', 'Animation'],
    open: ['sketch.js'],
    files: {
      'index.html': `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Canvas Playground</title>
  <style>
    html, body { margin: 0; height: 100%; background: #0b0b14; overflow: hidden; }
    canvas { display: block; }
  </style>
</head>
<body>
  <canvas id="c"></canvas>
  <script src="sketch.js"></script>
</body>
</html>
`,
      'sketch.js': `const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
const dots = [];

function resize() {
  canvas.width = innerWidth;
  canvas.height = innerHeight;
}
addEventListener('resize', resize);
resize();

addEventListener('pointermove', (e) => {
  for (let i = 0; i < 3; i++) {
    dots.push({
      x: e.clientX,
      y: e.clientY,
      vx: (Math.random() - 0.5) * 4,
      vy: (Math.random() - 0.5) * 4,
      life: 1,
      hue: (performance.now() / 10) % 360,
    });
  }
});

function frame() {
  ctx.fillStyle = 'rgb(11 11 20 / 0.2)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const d of dots) {
    d.x += d.vx;
    d.y += d.vy;
    d.life -= 0.01;
    ctx.fillStyle = \`hsl(\${d.hue} 90% 65% / \${d.life})\`;
    ctx.beginPath();
    ctx.arc(d.x, d.y, 4 * d.life + 1, 0, Math.PI * 2);
    ctx.fill();
  }
  while (dots.length && dots[0].life <= 0) dots.shift();
  requestAnimationFrame(frame);
}
frame();
console.log('Move your mouse over the preview.');
`,
    },
  },
  {
    id: 'blank',
    name: 'Empty Project',
    description: 'Start from nothing. Add files and folders as you need them.',
    icon: 'new-folder',
    tags: ['Any language'],
    open: ['README.md'],
    files: {
      'README.md': `# New project

Created with Nimbus Studio.
`,
    },
  },
];
