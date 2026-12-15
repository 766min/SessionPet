const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createUpdateController, updateQuestion } = require('../src/main/auto-update');
const { guardUpdateRequests } = require('../src/main/windows-updater');

function fakeUpdates(choices = [], overrides = {}) {
  const calls = [];
  const token = { cancel: () => calls.push('cancel') };
  const updater = {
    autoInstallOnAppQuit: false,
    async checkForUpdates() {
      calls.push('check');
      return { isUpdateAvailable: true, updateInfo: { version: '0.1.0-beta.3' }, cancellationToken: token };
    },
    async downloadUpdate(actual) {
      assert.equal(actual, token);
      calls.push('download');
    },
    quitAndInstall: () => calls.push('install'),
    installOnNextQuit() {
      this.autoInstallOnAppQuit = true;
      calls.push('schedule');
    },
    ...overrides.updater,
  };
  const controller = createUpdateController({
    available: true,
    makeUpdater: () => { calls.push('create'); return updater; },
    ask: async (phase) => { calls.push(phase + '-prompt'); return choices.shift(); },
    ...overrides.controller,
  });
  return { controller, calls, updater };
}

test('startup, manual and daily checks make no requests with the preference off', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { controller, calls } = fakeUpdates([1, 1]);
  controller.start(false);
  await controller.check();
  t.mock.timers.tick(24 * 60 * 60 * 1000);
  assert.equal(controller.snapshot().status, 'disabled');
  assert.deepEqual(calls, []);
  controller.setEnabled(true);
  t.mock.timers.tick(24 * 60 * 60 * 1000);
  assert.deepEqual(calls, ['create', 'check']);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(calls, ['create', 'check', 'download-prompt']);
});

test('startup checks immediately when enabled and duplicate checks share one prompt', async () => {
  const { controller, calls } = fakeUpdates([1]);
  controller.start(true);
  await controller.check();
  assert.deepEqual(calls, ['create', 'check', 'download-prompt']);
  assert.equal(controller.snapshot().status, 'available');
});

test('download and install require separate approvals and neither prompt defaults to consent', async () => {
  const { controller, calls, updater } = fakeUpdates([0, 0]);
  controller.setEnabled(true);
  await controller.check();
  assert.deepEqual(calls, ['create', 'check', 'download-prompt', 'download', 'install-prompt', 'install']);
  assert.equal(updater.autoInstallOnAppQuit, false);
  for (const phase of ['download', 'install']) {
    const options = updateQuestion(phase, '0.1.0-beta.3', undefined);
    assert.equal(options.buttons[options.defaultId], '나중에');
    assert.equal(options.buttons[options.cancelId], '나중에');
  }
});

test('later before download performs no download, and later before install leaves quit install off', async () => {
  for (const [choices, expected] of [
    [[1], ['create', 'check', 'download-prompt']],
    [[0, 2], ['create', 'check', 'download-prompt', 'download', 'install-prompt']],
  ]) {
    const { controller, calls, updater } = fakeUpdates(choices);
    controller.setEnabled(true);
    await controller.check();
    assert.deepEqual(calls, expected);
    assert.equal(updater.autoInstallOnAppQuit, false);
  }
});

test('install on quit is armed only on request and disabling disarms it', async () => {
  const { controller, calls, updater } = fakeUpdates([0, 1]);
  controller.setEnabled(true);
  await controller.check();
  await controller.check();
  assert.deepEqual(calls, ['create', 'check', 'download-prompt', 'download', 'install-prompt', 'schedule']);
  assert.equal(controller.snapshot().status, 'scheduled');
  assert.equal(updater.autoInstallOnAppQuit, true);
  controller.setEnabled(false);
  assert.equal(updater.autoInstallOnAppQuit, false);
});

test('disabling during an update prompt invalidates that answer even after re-enabling', async () => {
  const answer = Promise.withResolvers();
  const shown = Promise.withResolvers();
  const { controller, calls } = fakeUpdates([], {
    controller: { ask: (phase, _version, signal) => { shown.resolve({ phase, signal }); return answer.promise; } },
  });
  controller.setEnabled(true);
  const checking = controller.check();
  const { phase, signal } = await shown.promise;
  assert.equal(phase, 'download');
  controller.setEnabled(false);
  controller.setEnabled(true);
  assert.equal(signal.aborted, true);
  answer.resolve(0);
  await checking;
  assert.deepEqual(calls, ['create', 'check']);
  assert.equal(controller.snapshot().status, 'idle');
});

test('disabling during download cancels it and never opens the install prompt', async () => {
  const download = Promise.withResolvers();
  const started = Promise.withResolvers();
  const { controller, calls } = fakeUpdates([0], {
    updater: {
      downloadUpdate() {
        started.resolve();
        return download.promise;
      },
    },
  });
  controller.setEnabled(true);
  const checking = controller.check();
  await started.promise;
  controller.setEnabled(false);
  download.resolve();
  await checking;
  assert.deepEqual(calls, ['create', 'check', 'download-prompt', 'cancel']);
  assert.equal(controller.snapshot().status, 'disabled');
});

test('the update transport sends anonymous requests to the release hosts only, while enabled', () => {
  const handlers = {};
  let enabled = true;
  guardUpdateRequests({ webRequest: {
    onBeforeRequest: (fn) => { handlers.request = fn; },
    onBeforeSendHeaders: (fn) => { handlers.headers = fn; },
  } }, () => enabled);
  for (const [url, cancel] of [
    ['https://github.com/766min/SessionPet/releases.atom', false],
    ['https://github.com/766min/SessionPet/releases/download/v1/latest.yml', false],
    ['https://api.github.com/repos/766min/SessionPet/releases/latest', false],
    ['https://release-assets.githubusercontent.com/github-production-release-asset/file', false],
    ['https://github.com/other/repo/releases.atom', true],
    ['http://github.com/766min/SessionPet/releases.atom', true],
    ['https://github.com.example.org/766min/SessionPet/releases.atom', true],
  ]) {
    handlers.request({ url }, (response) => assert.deepEqual(response, { cancel }));
    handlers.headers({
      url, requestHeaders: { 'X-User-Staging-Id': 'example', Cookie: 'example', Authorization: 'example', Accept: '*/*' },
    }, (response) => assert.deepEqual(response, { cancel, requestHeaders: { Accept: '*/*' } }));
  }
  enabled = false;
  handlers.request({ url: 'https://github.com/766min/SessionPet/releases.atom' },
    (response) => assert.deepEqual(response, { cancel: true }));
});
