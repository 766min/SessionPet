function registerHomeMessages(ipcMain, { homeState, update, providers, openPath, openExternal, resetPositions, quit }) {
  ipcMain.handle('home:get', () => homeState());
  ipcMain.handle('home:set', (_event, key, value) => homeState(update(key, value)));
  ipcMain.handle('home:open-folder', (_event, folder) => {
    if (providers.some((provider) => provider.dir() === folder)) openPath(folder);
  });
  ipcMain.handle('home:open-link', (_event, url) => {
    if (providers.some((provider) => provider.url && provider.url === url)) openExternal(url);
  });
  ipcMain.handle('home:reset-positions', () => resetPositions());
  ipcMain.handle('home:quit', () => quit());
}

function registerPetMessages(ipcMain, { petOf, layout, getDrag, setDrag, cursorPosition, savePlacement, startGroup = () => null, savePlacements = () => {}, finishDrag = () => {}, stopMoving = () => {}, showMenu }) {
  ipcMain.on('set-open', (event, open) => {
    const pet = petOf(event);
    if (!pet) return;
    stopMoving(pet);
    pet.open = !!open;
    if (!pet.open) pet.win.setIgnoreMouseEvents(false);
    layout(pet);
    if (pet.open) pet.win.moveTop();
  });
  ipcMain.on('hit', (event, on) => {
    const pet = petOf(event);
    if (pet?.open) pet.win.setIgnoreMouseEvents(!(on || getDrag()?.p === pet), { forward: true });
  });
  ipcMain.on('drag-start', (event, start) => {
    const pet = petOf(event);
    if (!pet || !start) return;
    // Use the same coordinate source throughout a drag to avoid offsets on mixed-DPI displays.
    const from = start.cursor ? cursorPosition() : start;
    if (!Number.isFinite(from.x) || !Number.isFinite(from.y)) return;
    // Shift held at the start of the drag moves the pets of the same display together (null when arranged or alone).
    const group = start.shift === true ? startGroup(pet) : null;
    setDrag({ p: pet, cursor: !!start.cursor, sx: from.x, sy: from.y, cx: pet.pos.x, cy: pet.pos.y, group });
  });
  ipcMain.on('drag-move', (event, point) => {
    const drag = getDrag();
    if (!drag || petOf(event) !== drag.p) return;
    const to = drag.cursor ? cursorPosition() : point;
    if (!Number.isFinite(to?.x) || !Number.isFinite(to?.y)) return;
    if (drag.group) {
      // The group picks its display itself (the one under the dragged pet), so no cursor point is used for the layout.
      for (const { pet, x, y } of drag.group.move(to.x - drag.sx, to.y - drag.sy)) {
        pet.pos = { x, y };
        layout(pet);
      }
      return;
    }
    drag.p.pos = { x: drag.cx + to.x - drag.sx, y: drag.cy + to.y - drag.sy };
    layout(drag.p, drag.cursor ? to : undefined);
  });
  ipcMain.on('drag-end', (event, moved) => {
    const drag = getDrag();
    if (!drag || petOf(event) !== drag.p) return;
    if (moved && drag.group) savePlacements(drag.group.pets, drag.group.startDisplayId);
    else if (moved) savePlacement(drag.p);
    setDrag(null);
    finishDrag(drag.p, Boolean(moved));
  });
  ipcMain.on('menu', (event) => showMenu(petOf(event)));
}

module.exports = { registerHomeMessages, registerPetMessages };
