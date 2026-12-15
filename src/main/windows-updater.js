function isReleaseUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
  const path = url.pathname.toLowerCase();
  switch (url.hostname) {
    case 'github.com':
      return path === '/766min/sessionpet/releases.atom' || path.startsWith('/766min/sessionpet/releases/');
    case 'api.github.com':
      return path.startsWith('/repos/766min/sessionpet/releases/');
    case 'release-assets.githubusercontent.com':
    case 'objects.githubusercontent.com':
      return true;
    default:
      return false;
  }
}

function guardUpdateRequests(session, enabled, allowsUrl = isReleaseUrl) {
  const cancel = (url) => !enabled() || !allowsUrl(url);
  session.webRequest.onBeforeRequest(({ url }, callback) => callback({ cancel: cancel(url) }));
  session.webRequest.onBeforeSendHeaders(({ url, requestHeaders }, callback) => {
    // electron-updater adds a per-install rollout ID by default. Session Pet does not share it.
    for (const name of Object.keys(requestHeaders)) {
      if (['x-user-staging-id', 'cookie', 'authorization'].includes(name.toLowerCase())) delete requestHeaders[name];
    }
    callback({ cancel: cancel(url), requestHeaders });
  });
}

function makeWindowsUpdater(enabled, onError) {
  const { NsisUpdater } = require('electron-updater');
  // Use the dedicated, in-memory network session of the pinned electron-updater 6.x.
  const { getNetSession } = require('electron-updater/out/electronHttpExecutor');
  class WindowsUpdater extends NsisUpdater {
    installOnNextQuit() {
      this.autoInstallOnAppQuit = true;
      // The library only registers this handler at download time if its flag was already set.
      this.addQuitHandler();
    }
  }
  guardUpdateRequests(getNetSession(), enabled);
  const updater = new WindowsUpdater();
  updater.logger = null;
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.allowDowngrade = false;
  updater.disableWebInstaller = true;
  updater.on('error', onError);
  return updater;
}

module.exports = { guardUpdateRequests, makeWindowsUpdater };
