async function sendAction(tabId, action) {
  try {
    await chrome.tabs.sendMessage(tabId, { action });
  } catch {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    await chrome.scripting.insertCSS({ target: { tabId }, files: ['styles.css'] });
    await chrome.tabs.sendMessage(tabId, { action });
  }
}

chrome.commands.onCommand.addListener((command) => {
  chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
    if (!tab?.id) return;
    if (command === 'toggle-translate') sendAction(tab.id, 'toggle-translate');
    if (command === 'translate-in-place') sendAction(tab.id, 'translate-in-place');
    if (command === 'summarize-in-place') sendAction(tab.id, 'summarize-in-place');
    if (command === 'rewrite-in-place') sendAction(tab.id, 'rewrite-in-place');
  });
});

chrome.action.onClicked.addListener((tab) => {
  if (tab?.id) sendAction(tab.id, 'toggle-card-panel');
});
