const CHECK_INTERVAL = 24 * 60 * 60 * 1000;

function createUpdateController({ available, makeUpdater, ask }) {
  let enabled = false;
  let updater, operation, timer;
  let state = { status: available ? 'disabled' : 'unavailable', lastCheckedAt: null, availableVersion: null };

  function setStatus(status, changes) {
    state = { ...state, ...changes, status };
  }

  function setEnabled(value) {
    if (!available || enabled === value) return;
    enabled = value;
    if (enabled) {
      setStatus('idle');
      return;
    }
    if (updater) updater.autoInstallOnAppQuit = false;
    operation?.abort();
    setStatus('disabled', { availableVersion: null });
  }

  async function check() {
    if (!enabled || operation || ['scheduled', 'installing'].includes(state.status)) return;
    const active = new AbortController();
    const { signal } = active;
    operation = active;
    setStatus('checking', { availableVersion: null });
    try {
      if (!updater) updater = makeUpdater(() => enabled && !operation?.signal.aborted, () => {
        if (enabled && !operation?.signal.aborted) setStatus('error', {
          lastCheckedAt: Date.now(), availableVersion: null,
        });
      });
      const result = await updater.checkForUpdates();
      if (signal.aborted) return;
      const version = result?.isUpdateAvailable ? result.updateInfo.version : null;
      const lastCheckedAt = Date.now();
      if (!version) {
        setStatus('current', { lastCheckedAt });
        return;
      }
      setStatus('available', { lastCheckedAt, availableVersion: version });
      if (await ask('download', version, signal) !== 0 || signal.aborted) return;

      setStatus('downloading');
      const token = result.cancellationToken;
      const cancelDownload = () => token.cancel();
      signal.addEventListener('abort', cancelDownload, { once: true });
      try {
        await updater.downloadUpdate(token);
      } finally {
        signal.removeEventListener('abort', cancelDownload);
      }
      if (signal.aborted) return;
      setStatus('downloaded');
      const choice = await ask('install', version, signal);
      if (signal.aborted) return;
      if (choice === 0) {
        setStatus('installing');
        updater.quitAndInstall();
      } else if (choice === 1) {
        updater.installOnNextQuit();
        setStatus('scheduled');
      }
    } catch {
      if (!signal.aborted) setStatus('error', { lastCheckedAt: Date.now(), availableVersion: null });
    } finally {
      operation = undefined;
    }
  }

  return {
    snapshot: () => ({ ...state }),
    setEnabled,
    check,
    start(value) {
      if (!available || timer) return;
      setEnabled(value);
      void check();
      timer = setInterval(check, CHECK_INTERVAL);
      timer.unref();
    },
  };
}

function updateQuestion(phase, version, signal) {
  const download = phase === 'download';
  return {
    type: 'question',
    title: 'Session Pet 업데이트',
    message: download ? `${version} 업데이트를 받을까요?` : `${version} 업데이트를 설치할까요?`,
    buttons: download ? ['다운로드', '나중에'] : ['지금 재시작해 설치', '다음에 종료할 때 설치', '나중에'],
    defaultId: download ? 1 : 2,
    cancelId: download ? 1 : 2,
    noLink: true,
    signal,
  };
}

module.exports = { createUpdateController, updateQuestion };
