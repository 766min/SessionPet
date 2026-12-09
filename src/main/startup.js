function startApp({ app, restore, connect, prepareTray, refresh, openHome, startPolling }) {
  let ready = false;
  let pendingHome = false;

  app.on('second-instance', () => {
    if (ready) openHome();
    else pendingHome = true;
  });

  return app.whenReady().then(() => {
    const showHome = restore();
    connect();
    prepareTray();
    refresh();
    ready = true;
    if (showHome || pendingHome) openHome(showHome);
    startPolling();
  });
}

module.exports = { startApp };
