'use strict';

// GA4 Measurement Protocol integration.
// The API secret only allows *sending* events to this property — it does not
// grant read access to GA data, which is why it's safe to ship in the extension.
const MEASUREMENT_ID = 'G-3E0X9YS64L';
const API_SECRET = 'PI9SM2RYQgGfGH6JizQObA';
const SESSION_EXPIRATION_MS = 30 * 60 * 1000;

async function getOrCreateClientId() {
  const { client_id } = await chrome.storage.local.get('client_id');
  if (client_id) return client_id;
  const newClientId = `${Math.round(Math.random() * 1e10)}.${Date.now()}`;
  await chrome.storage.local.set({ client_id: newClientId });
  return newClientId;
}

async function getOrCreateSessionId() {
  const now = Date.now();
  let { session_data } = await chrome.storage.session.get('session_data');
  if (session_data && now - session_data.timestamp < SESSION_EXPIRATION_MS) {
    session_data.timestamp = now;
    await chrome.storage.session.set({ session_data });
    return session_data.session_id;
  }
  session_data = { session_id: String(now), timestamp: now };
  await chrome.storage.session.set({ session_data });
  return session_data.session_id;
}

async function fireEvent(name, params) {
  try {
    const [client_id, session_id] = await Promise.all([getOrCreateClientId(), getOrCreateSessionId()]);
    await fetch(`https://www.google-analytics.com/mp/collect?measurement_id=${MEASUREMENT_ID}&api_secret=${API_SECRET}`, {
      method: 'POST',
      body: JSON.stringify({
        client_id,
        events: [{
          name,
          params: { session_id, engagement_time_msec: '100', ...params }
        }]
      })
    });
  } catch (e) {
    // Analytics must never break the extension.
  }
}

chrome.runtime.onMessage.addListener((message) => {
  if (message && message.type === 'gpap_analytics_event') {
    fireEvent(message.name, message.params || {});
  }
});

// ---- Quick Routine Maker on a custom RDS4 address ----
// The manifest already runs it on the default RDS4 Offered Courses page. If
// the portal moves, the student enters the new address in the popup; once
// they grant access to that site, we register the same script there.
const RDS4_URL_KEY = 'gpap_rds4_url_v1';
const RDS4_DEFAULT_URL = 'https://rds4.northsouth.ac.bd/offered_courses';
const RDS4_SCRIPT_ID = 'gpap-rds4-routine-custom';

function rds4Target(urlString) {
  try {
    const url = new URL(urlString);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    const path = url.pathname.replace(/\/+$/, '');
    return {
      origin: `${url.protocol}//${url.hostname}/*`,
      pattern: `${url.protocol}//${url.hostname}${path || ''}*`
    };
  } catch (e) {
    return null;
  }
}

// Storage and permission changes often fire together; run one sync at a time.
let rds4SyncQueue = Promise.resolve();
function syncRds4Script() {
  rds4SyncQueue = rds4SyncQueue.then(syncRds4ScriptNow, syncRds4ScriptNow);
  return rds4SyncQueue;
}

async function syncRds4ScriptNow() {
  try {
    const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [RDS4_SCRIPT_ID] });
    if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [RDS4_SCRIPT_ID] });

    const { [RDS4_URL_KEY]: saved } = await chrome.storage.local.get(RDS4_URL_KEY);
    const target = saved && rds4Target(saved);
    const fallback = rds4Target(RDS4_DEFAULT_URL);
    if (!target || target.pattern === fallback.pattern) return; // the manifest covers the default
    if (!(await chrome.permissions.contains({ origins: [target.origin] }))) return;

    await chrome.scripting.registerContentScripts([{
      id: RDS4_SCRIPT_ID,
      matches: [target.pattern],
      js: ['rds4-routine.js'],
      css: ['rds4-routine.css'],
      runAt: 'document_idle'
    }]);
  } catch (e) {
    fireEvent('extension_error', { message: String(e).slice(0, 100), source: 'rds4_register' });
  }
}

chrome.runtime.onInstalled.addListener(syncRds4Script);
chrome.runtime.onStartup.addListener(syncRds4Script);
chrome.permissions.onAdded.addListener(syncRds4Script);
chrome.permissions.onRemoved.addListener(syncRds4Script);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[RDS4_URL_KEY]) syncRds4Script();
});

self.addEventListener('unhandledrejection', (event) => {
  fireEvent('extension_error', { message: String(event.reason).slice(0, 100), source: 'background' });
});
