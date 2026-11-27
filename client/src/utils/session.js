// Anonymous customer identity for this device, plus the table it scanned.
// crypto.randomUUID only works on https, so build the id from getRandomValues
// (which also works on plain http over the café Wi-Fi).

const SESSION_KEY = 'teatech.session';
const TABLE_KEY = 'teatech.table';
const TOKEN_KEY = 'teatech.token';
const SESSION_RE = /^[A-Za-z0-9_-]{16,64}$/;

let memorySession = null;

function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* private mode - keep in memory only */
  }
}

function randomId() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function getSessionId() {
  if (memorySession) return memorySession;
  let s = read(SESSION_KEY);
  if (!s || !SESSION_RE.test(s)) {
    s = randomId();
    write(SESSION_KEY, s);
  }
  memorySession = s;
  return s;
}

export function getTable() {
  try {
    return JSON.parse(read(TABLE_KEY));
  } catch {
    return null;
  }
}
export function setTable(table) {
  write(TABLE_KEY, table ? JSON.stringify(table) : null);
}

export const getToken = () => read(TOKEN_KEY);
export const setToken = (t) => write(TOKEN_KEY, t);

export function readJson(key, fallback) {
  try {
    const v = JSON.parse(read(key));
    return v ?? fallback;
  } catch {
    return fallback;
  }
}
export const writeJson = (key, value) => write(key, JSON.stringify(value));
