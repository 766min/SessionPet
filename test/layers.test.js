// Guards the dependency rule in docs/ARCHITECTURE.md: renderer -> preload -> main -> providers -> core.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const SRC = path.join(__dirname, '..', 'src');
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []);
const layerOf = (file) => path.relative(SRC, file).split(path.sep)[0];
const imports = (file) => [...fs.readFileSync(file, 'utf8').matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1]);

// what each layer may import from inside src/ (besides itself)
const ALLOWED = { core: [], providers: ['core'], main: ['providers', 'core'], preload: [], renderer: [] };
// node built-ins each layer may use; core stays pure, pages never use Node
const BUILTINS = { core: [], renderer: [], preload: ['electron'] };

test('src/ imports only point down the layers', () => {
  const problems = [];
  for (const file of files(SRC)) {
    const layer = layerOf(file);
    for (const name of imports(file)) {
      const where = path.relative(SRC, file);
      if (name.startsWith('.')) {
        const target = layerOf(path.resolve(path.dirname(file), name));
        if (target !== layer && !ALLOWED[layer].includes(target)) problems.push(`${where} -> ${name}`);
      } else if (BUILTINS[layer] && !BUILTINS[layer].includes(name)) {
        problems.push(`${where} -> ${name}`);
      }
    }
  }
  assert.deepEqual(problems, []);
});

test('a provider never imports another provider', () => {
  const problems = [];
  const PROVIDERS = path.join(SRC, 'providers');
  const shared = new Set(['git-branch', 'hooks/setup']);
  for (const file of files(PROVIDERS)) {
    if (path.basename(file) === 'index.js' && path.dirname(file) === PROVIDERS) continue;
    for (const name of imports(file).filter((n) => n.startsWith('.'))) {
      const target = path.relative(PROVIDERS, path.resolve(path.dirname(file), name)).replace(/\\/g, '/').replace(/\.js$/, '');
      if (target.startsWith('..')) continue; // core, checked above
      const own = path.relative(PROVIDERS, path.dirname(file)).replace(/\\/g, '/');
      if (!shared.has(target) && !(own && target.startsWith(own + '/'))) problems.push(`${path.relative(SRC, file)} -> ${name}`);
    }
  }
  assert.deepEqual(problems, []);
});
