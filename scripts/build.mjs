// Zero-dependency build: reads the plugin factory and writes the installable
// dist/ShiftDelete.js plus its userscript twin, in the same format as
// `bun run build:plugin` in the Slick repo.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const sourcePath = path.join(root, 'src', 'ShiftDelete.js');
const outDir = path.join(root, 'dist');
const source = await readFile(sourcePath, 'utf8');

const meta = describe(source, 'ShiftDelete');
if (meta.id !== 'ShiftDelete') throw new Error(`plugin declares id ${meta.id}, expected ShiftDelete`);

const jsFile = 'ShiftDelete.js';
const userFile = 'ShiftDelete.user.js';
const code = `// slick-plugin ${JSON.stringify(meta)}\n${source}`;
await mkdir(outDir, { recursive: true });
await writeFile(path.join(outDir, jsFile), code);
await writeFile(path.join(outDir, userFile), userscriptHeader(meta) + source);
console.log(`[build] ${jsFile} ${(Buffer.byteLength(code) / 1024).toFixed(1)} KB`);
console.log(`[build] ${userFile} ${(Buffer.byteLength(userscriptHeader(meta) + source) / 1024).toFixed(1)} KB`);

/** Reads the class statics by running the factory against a stub `$slick`, like Slick does. */
function describe(codeToRun, fallback) {
  class SlickPlugin {
    start() {}
  }
  const queue = [];
  new Function('globalThis', codeToRun)({ __slickPlugins: queue });
  if (queue.length !== 1 || typeof queue[0] !== 'function') throw new Error('expected one plugin factory');
  const PluginClass = queue[0](() => ({ __esModule: true, SlickPlugin }));
  const text = (value, or) => (typeof value === 'string' && value ? value : or);
  const id = text(PluginClass?.id, fallback);
  return { id, name: text(PluginClass?.pluginName, id), description: text(PluginClass?.description, '') };
}

function userscriptHeader({ id, name, description }) {
  const tags = [
    ['name', `Slick: ${name}`],
    ['namespace', `slick-plugin/${id}`],
    ['description', description],
    ['match', 'https://app.slack.com/client'],
    ['match', 'https://app.slack.com/client/*'],
    ['run-at', 'document-start'],
    ['inject-into', 'page'],
    ['grant', 'none'],
    ['noframes', ''],
  ];
  const lines = tags
    .filter(([key, value]) => value || key === 'noframes')
    .map(([key, value]) => `// @${key} ${value.replace(/\s+/g, ' ')}`.trimEnd());
  return `// ==UserScript==\n${lines.join('\n')}\n// ==/UserScript==\n`;
}
