// Finds the git branch of a folder by reading .git/HEAD (walking up to the repo root).
// No git process is started. Results are cached for a few seconds per folder.
const fs = require('fs');
const path = require('path');

const CACHE_MS = 10_000;
const cache = new Map(); // cwd -> { at, branch }

function headOf(dir) {
  let gitDir = path.join(dir, '.git');
  try {
    if (fs.statSync(gitDir).isFile()) {
      // worktree or submodule: ".git" is a file with "gitdir: <path>"
      const m = fs.readFileSync(gitDir, 'utf8').match(/^gitdir:\s*(.+)$/m);
      if (!m) return undefined;
      gitDir = path.resolve(dir, m[1].trim());
    }
    const head = fs.readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim();
    const ref = head.match(/^ref:\s*refs\/heads\/(.+)$/);
    return ref ? ref[1] : head.slice(0, 7); // detached HEAD: short commit id
  } catch { return undefined; }
}

function branchOf(cwd, now = Date.now()) {
  if (!cwd) return null;
  const hit = cache.get(cwd);
  if (hit && now - hit.at < CACHE_MS) return hit.branch;
  let branch = null;
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    const b = headOf(dir);
    if (b !== undefined) { branch = b || null; break; }
    if (path.dirname(dir) === dir) break;
  }
  cache.set(cwd, { at: now, branch });
  return branch;
}

module.exports = { branchOf };
