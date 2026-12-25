import { registerModelHandlers } from './model.js';

chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
registerModelHandlers();

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type !== 'settings:open' || sender.id !== chrome.runtime.id) return;
  chrome.runtime.openOptionsPage().then(() => reply({ok:true}), () => reply({ok:false}));
  return true;
});

chrome.action.onClicked.addListener(async tab => {
  const tabId = tab.id;
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    await chrome.action.setBadgeText({ tabId, text: '' });
    await chrome.action.setTitle({ tabId, title: chrome.runtime.getManifest().action.default_title });
  } catch {
    const title = '当前页面无法使用 XpathCore。请在普通网页重试，访问本地文件需先允许访问文件网址。';
    await Promise.allSettled([
      chrome.action.setTitle({ tabId, title }),
      chrome.action.setBadgeBackgroundColor({ tabId, color: '#B44534' }),
      chrome.action.setBadgeText({ tabId, text: '!' })
    ]);
  }
});
