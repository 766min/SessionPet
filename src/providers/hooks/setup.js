const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const HOOK_PROVIDERS = {
  grok: { config: ['.grok', 'hooks', 'session-pet.json'], url: 'https://docs.grok.com/build/features/hooks' },
  gemini: { config: ['.gemini', 'config', 'hooks.json'], url: 'https://antigravity.google/docs/hooks/' },
  cursor: { config: ['.cursor', 'hooks.json'], url: 'https://docs.grok.com/build/agents-window/hooks' },
};

const events = {
  grok: ['UserPromptSubmit', 'PostToolUse', 'PostToolUseFailure', 'Notification', 'PermissionDenied', 'Stop', 'StopCancelled', 'StopFailure', 'SessionEnd'],
  gemini: ['PreInvocation', 'PostToolUse', 'Stop'],
  cursor: ['beforeSubmitPrompt', 'postToolUse', 'postToolUseFailure', 'stop', 'sessionEnd'],
};

// Existing Windows registrations refer to this script by absolute path.
const hookRoot = (userData) => process.platform === 'win32'
  ? path.join(process.env.LOCALAPPDATA || os.homedir(), 'SessionPet', 'hooks')
  : path.join(userData, 'hooks');
const configPath = (id, home = os.homedir()) => path.join(home, ...HOOK_PROVIDERS[id].config);
const marker = (id, root) => path.join(root, id + '.enabled');
const hookEnabled = (id, root) => fs.existsSync(marker(id, root));

function saveAtomic(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = path.join(path.dirname(file), '.session-pet-' + randomUUID() + '.tmp');
  try {
    fs.writeFileSync(temp, content, { flag: 'wx' });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

const promptMarker = (root) => path.join(root, 'save-prompts.enabled');
const hookPromptsEnabled = (root) => fs.existsSync(promptMarker(root));

function setHookPrompts(enabled, root) {
  if (enabled) saveAtomic(promptMarker(root), '');
  else fs.rmSync(promptMarker(root), { force: true });
}

function updateHookScript(root) {
  const target = path.join(root, 'session-pet-hook.ps1');
  const script = fs.readFileSync(path.join(__dirname, 'provider-hook.ps1'));
  try { if (script.equals(fs.readFileSync(target))) return; }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  saveAtomic(target, script);
}

function configureHook(id, enabled, { root, home = os.homedir() } = {}) {
  if (process.platform !== 'win32') throw new Error('Hooks are only supported on Windows');
  if (!Object.hasOwn(HOOK_PROVIDERS, id)) throw new Error('Unknown hook provider');
  if (!enabled) {
    fs.rmSync(marker(id, root), { force: true });
    return;
  }
  const script = path.join(root, 'session-pet-hook.ps1');
  // The hook command runs through the provider's shell. Reject paths that cmd can expand.
  if (/[%!"\r\n]/.test(script)) throw new Error('Unsupported hook path');
  const commandFor = (event) => `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File "${script}" -Provider ${id} -Event ${event}`;
  const file = configPath(id, home);
  let existing;
  try { existing = fs.readFileSync(file, 'utf8'); } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const config = existing === undefined ? {} : JSON.parse(existing.replace(/^\uFEFF/, ''));
  const isObject = (value) => value && typeof value === 'object' && !Array.isArray(value);
  if (!isObject(config)) throw new Error('Invalid hook configuration');
  const actionFor = (event) => ({ type: 'command', command: commandFor(event), timeout: 5 });
  if (id === 'gemini') {
    const group = config['session-pet'] ?? {};
    if (!isObject(group)) throw new Error('Invalid Session Pet hook group');
    for (const event of events[id]) {
      if (group[event] !== undefined && !Array.isArray(group[event])) throw new Error('Invalid hook event');
      const action = actionFor(event);
      const previous = (group[event] ?? []).filter((entry) => entry?.command !== action.command
        && !entry?.hooks?.some?.((hook) => hook?.command === action.command));
      group[event] = [...previous, event === 'PostToolUse' ? { matcher: '.*', hooks: [action] } : action];
    }
    config['session-pet'] = group;
  } else {
    if (id === 'cursor') config.version ??= 1;
    config.hooks ??= {};
    if (!isObject(config.hooks)) throw new Error('Invalid hooks object');
    for (const event of events[id]) {
      const action = actionFor(event);
      const previous = config.hooks[event] ?? [];
      if (!Array.isArray(previous)) throw new Error('Invalid hook event');
      if (previous.some((entry) => entry?.command === action.command || entry?.hooks?.some?.((hook) => hook?.command === action.command))) continue;
      const registration = id === 'cursor' ? action : { hooks: [action] };
      if (id === 'grok' && event === 'Notification') registration.matcher = 'permission_prompt|idle_prompt';
      config.hooks[event] = [...previous, registration];
    }
  }
  updateHookScript(root);
  if (existing !== undefined && fs.readFileSync(file, 'utf8') !== existing) throw new Error('Hook settings changed during setup');
  if (existing === undefined && fs.existsSync(file)) throw new Error('Hook settings changed during setup');
  saveAtomic(file, JSON.stringify(config, null, 2) + '\n');
  saveAtomic(marker(id, root), '');
}

module.exports = {
  HOOK_PROVIDERS, hookRoot, configPath, hookEnabled, configureHook,
  updateHookScript, hookPromptsEnabled, setHookPrompts,
};
