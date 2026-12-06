// Opens the counter in its own small window when the toolbar icon is clicked.
// The window is an extension page, so nothing is drawn on the Colonist page.

const PANEL_URL = chrome.runtime.getURL('panel.html');

chrome.action.onClicked.addListener(async () => {
  const { panelWindowId } = await chrome.storage.session.get('panelWindowId');
  if (typeof panelWindowId === 'number') {
    try {
      await chrome.windows.update(panelWindowId, { focused: true });
      return;
    } catch {
      // The window was closed; open a new one below.
    }
  }
  const win = await chrome.windows.create({ url: PANEL_URL, type: 'popup', width: 460, height: 620 });
  await chrome.storage.session.set({ panelWindowId: win?.id });
});

chrome.windows.onRemoved.addListener(async (windowId) => {
  const { panelWindowId } = await chrome.storage.session.get('panelWindowId');
  if (panelWindowId === windowId) await chrome.storage.session.remove('panelWindowId');
});
