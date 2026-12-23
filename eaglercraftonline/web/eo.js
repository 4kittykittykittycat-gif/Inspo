/* Eaglercraft Online by maz_35: accounts (from the launcher, or Java and Offline accounts of this browser), Regions, Top
   servers, Realms and the Chromium tag. Added to the end of minecraft-web-net.js by eaglercraftonline/apply.py. The game
   calls the eo functions on globalThis (EoPage.java) with text in and out. Only our own servers: eaglercraft.online, the
   Realms hub and the two regions. */
(() => {
if (typeof window === 'undefined' || typeof document === 'undefined' || typeof localStorage === 'undefined' || globalThis.eoWispGet) return;
const LAUNCHERS = ['https://eaglercraft.online', 'https://www.eaglercraft.online', 'https://eaglercraftonline.com',
  'https://www.eaglercraftonline.com', 'https://chromiumclient.com', 'https://www.chromiumclient.com'];
const PROFILE_PNG = 'minecraft_web:skin.png', PROFILE_SLIM = 'minecraft_web:skin.slim';
const MODS_ON = 'Accounts are off while mods are loaded.';
// The account vault hands its storage and network out once, before any mod runs (web/vault-eo.js).
const own = typeof globalThis.__eoClaim === 'function' ? globalThis.__eoClaim() : null;
const keys = own?.storage || localStorage, net = own?.fetch || ((...a) => fetch(...a));
let locked = (() => { try { return localStorage.getItem('minecraft.webmods.hasJavaMods') === '1'; } catch (_) { return false; } })();
const log = (level, text) => console.info(`Eaglercraft Online ${level}: ${text}`);

// ---- Accounts ----
(() => {

const API = 'https://eaglercraft.online/api';
const KEY = 'eaglercraftonline.accounts', BEFORE = 'eaglercraftonline.skin.before', ACTIVE = 'eaglercraftonline.account.active';

let rev = 1;
// The account the game plays as: {kind: 'default'|'offline'|'java', name, uuid, token, slim, skin, cape}
let current = null;
// In the launcher: the launcher's account, used whenever no account of this game is chosen.
let launcherAccount = null;
const bump = () => { rev++; };

// ---- The launcher ----
const launcherOrigin = (() => {
  if (window.parent === window) return null;
  try {
    const o = location.ancestorOrigins && location.ancestorOrigins.length ? location.ancestorOrigins[0] : '';
    return LAUNCHERS.includes(o) ? o : null;
  } catch (_) { return null; }
})();

function bytesOf(dataUrl) {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) return null;
  const bin = atob(m[1]);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

let started = false;
function startLauncher() {
  window.addEventListener('message', event => {
    if (locked) return;
    if (event.source !== window.parent || event.origin !== launcherOrigin) return;
    const d = event.data;
    if (!d || d.type !== 'eo:account' || !d.account) return;
    const a = d.account;
    const kind = a.kind === 'java' || a.kind === 'offline' ? a.kind : 'default';
    const name = String(a.name || '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 16);
    launcherAccount = {
      kind, name,
      uuid: String(a.uuid || '').replace(/-/g, ''),
      token: kind === 'java' && d.token ? String(d.token) : '',
      expires: +d.expires || 0,
      slim: d.model === 'slim',
      skin: bytesOf(d.skin),
      cape: bytesOf(d.cape),
    };
    log('INFO', `account from the launcher: ${kind} ${name}${launcherAccount.token ? ' (signed in)' : ''}`);
    if (!activeId()) { current = launcherAccount; bump(); }
  });
  const ask = () => window.parent.postMessage({type: 'eo:account:get'}, launcherOrigin);
  ask();
  // a Java session runs out after a day: ask again well before
  setInterval(() => { if (!locked && launcherAccount && launcherAccount.kind === 'java') ask(); }, 6 * 3600 * 1000);
}

// ---- This browser's own accounts (outside the launcher) ----
function list() {
  try { const l = JSON.parse(keys.getItem(KEY) || '[]'); return Array.isArray(l) ? l.filter(a => a && (a.kind === 'java' || a.kind === 'offline')) : []; } catch (_) { return []; }
}
function save(l) { try { keys.setItem(KEY, JSON.stringify(l)); } catch (_) {} }
// Inside the launcher its account is the one in use: an account of this browser's own never replaces it.
function activeId() { if (launcherOrigin) return ''; try { return keys.getItem(ACTIVE) || ''; } catch (_) { return ''; } }
function setActive(id) { try { if (id) keys.setItem(ACTIVE, id); else keys.removeItem(ACTIVE); } catch (_) {} }

const sessions = new Map(); // account id -> {token, expires}
const skins = new Map(); // Java name -> {skin, slim}

async function api(path, body) {
  const r = await net(API + path, body === undefined ? {} : {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
  });
  return r.json().catch(() => ({ok: false, error: `The account server answered ${r.status}.`}));
}

async function javaSkin(name) {
  if (skins.has(name)) return skins.get(name);
  try {
    const r = await api(`/mcskin?name=${encodeURIComponent(name)}`);
    if (!r.ok || !r.skin) return null;
    let png = bytesOf(r.skin);
    if (!png) {
      const got = await net(new URL(r.skin, 'https://eaglercraft.online/').href);
      png = got.ok ? new Uint8Array(await got.arrayBuffer()) : null;
    }
    const s = png ? {skin: png, slim: r.model === 'slim'} : null;
    if (s) skins.set(name, s);
    return s;
  } catch (_) { return null; }
}

// The session for a saved Java account, renewed through the account server with the account's own sign-in.
async function renew(a) {
  const r = await api('/msauth/java/refresh', {refresh: a.refresh});
  if (!r.ok) throw new Error(r.error || 'Microsoft sign-in ended. Sign in with Java again.');
  sessions.set(a.id, {token: r.token, expires: r.expires});
  const l = list(), i = l.findIndex(x => x.id === a.id);
  if (i >= 0) { l[i].refresh = r.refresh || l[i].refresh; l[i].name = r.name || l[i].name; save(l); }
}

let localError = '';
async function useLocal() {
  if (locked || !started) return;
  // an account chosen in this game (Java or Offline) comes first; otherwise the launcher's
  const a = list().find(x => x.id === activeId());
  if (!a) { current = launcherAccount; bump(); return; }
  if (a.kind === 'offline') {
    current = {kind: 'offline', name: a.name, uuid: '', token: '', slim: false, skin: null, cape: null};
    bump();
    return;
  }
  try {
    const s = sessions.get(a.id);
    if (!s || s.expires < Date.now() + 10 * 60 * 1000) await renew(a);
    localError = '';
  } catch (error) {
    localError = error.message;
    log('WARN', `Java session for ${a.name}: ${error.message}`);
  }
  const s = sessions.get(a.id), skin = await javaSkin(a.name);
  if (locked) return;
  current = {kind: 'java', name: a.name, uuid: a.uuid, token: s ? s.token : '', slim: !!skin?.slim, skin: skin?.skin || null, cape: null};
  bump();
}

// ---- Java sign-in with microsoft.com/link ----
let sign = {state: 'idle'};
async function javaStart() {
  if (locked) { sign = {state: 'error', error: MODS_ON}; return; }
  const run = sign = {state: 'starting'};
  try {
    const d = await api('/msauth/start', {kind: 'java'});
    if (run !== sign) return;
    if (!d.ok) { sign = {state: 'error', error: d.error || 'Could not start the sign-in.'}; return; }
    sign = {state: 'code', code: d.code, url: d.url || 'https://www.microsoft.com/link', device: d.device};
    const until = d.expires || Date.now() + 900000;
    while (sign === run || sign.device === d.device) {
      await new Promise(r => setTimeout(r, Math.max(2, d.interval || 5) * 1000));
      if (sign.device !== d.device) return;
      if (Date.now() > until) { sign = {state: 'error', error: 'The code ran out. Try again.'}; return; }
      const p = await api('/msauth/poll', {kind: 'java', device: d.device});
      if (sign.device !== d.device) return;
      if (p.pending) continue;
      if (!p.ok || !p.account) { sign = {state: 'error', error: p.error || 'Microsoft sign-in failed.'}; return; }
      const a = {id: p.account.id, kind: 'java', name: p.account.name, uuid: p.account.uuid, refresh: p.account.refresh, added: Date.now()};
      save([...list().filter(x => x.id !== a.id), a]);
      if (p.session) sessions.set(a.id, {token: p.session.token, expires: p.session.expires});
      setActive(a.id);
      sign = {state: 'done', name: a.name};
      useLocal();
      return;
    }
  } catch (error) {
    if (run === sign) sign = {state: 'error', error: 'Could not reach the account server.'};
  }
}

// ---- What the game calls ----
globalThis.eoInLauncher = () => !!launcherOrigin;
globalThis.eoOpenLauncher = page => {
  if (!launcherOrigin) return;
  window.parent.postMessage({type: page === 'wardrobe' ? 'eo:wardrobe:open' : 'eo:accounts:open'}, launcherOrigin);
};
globalThis.eoAccountRev = () => String(rev);
// kind, name, uuid (no dashes), slim, error. Never the session: it stays in here.
globalThis.eoAccountCurrent = () => locked ? ['default', '', '', '0', MODS_ON].join('\t') : current
  ? [current.kind, current.name, current.uuid || '', current.slim ? '1' : '0', localError].join('\t')
  : ['default', '', '', '0', ''].join('\t');
// The skin the account wears. The one chosen in Edit Profile is kept, for when the account isn't used any more.
globalThis.eoAccountSkinUrl = () => {
  if (locked || !current?.skin) return '';
  if (keys.getItem(BEFORE) === null) {
    let png = '', slim = '';
    try { png = localStorage.getItem(PROFILE_PNG) || ''; slim = localStorage.getItem(PROFILE_SLIM) || ''; } catch (_) {}
    keys.setItem(BEFORE, JSON.stringify([slim === '1' ? '1' : '0', png]));
  }
  let text = '';
  for (const byte of current.skin) text += String.fromCharCode(byte);
  return `data:image/png;base64,${btoa(text)}`;
};
globalThis.eoSkinRestore = () => {
  try {
    const kept = JSON.parse(keys.getItem(BEFORE) || 'null');
    keys.removeItem(BEFORE);
    return Array.isArray(kept) ? ['1', kept[0], kept[1]].join('\t') : '';
  } catch (_) { return ''; }
};
globalThis.eoAccountsLocked = () => locked ? '1' : '';
// ---- What players wear from the launcher's Wardrobe ----
// GET /api/wardrobe?u=<name> answers {skin, slim, cape}: PNG pictures as data URLs, like the launcher's own message.
const looks = new Map(); // name -> {skin, slim, cape, at}
let lookRev = 1;
const picture64 = url => /^data:image\/png;base64,([A-Za-z0-9+/=]{20,90000})$/.exec(String(url || ''))?.[1] || '';
globalThis.eoLookRev = () => `${rev}.${lookRev}`;
// "skin<TAB>slim<TAB>cape" (base64), or '' for nothing. An empty name is this player: only the cape, the skin is set already.
globalThis.eoLook = name => {
  if (locked) return '';
  if (!name) {
    if (current?.cape) return `\t\t${btoa(String.fromCharCode(...current.cape))}`;
    // outside the launcher: the Wardrobe of the Eaglercraft Online account signed in on this site
    let own = '';
    try { own = String(JSON.parse(keys.getItem('chromium.account.v1') || 'null')?.user?.username || '').toLowerCase(); } catch (_) {}
    if (!own) return '';
    const cape = globalThis.eoLook(own).split('\t')[2];
    return cape ? `\t\t${cape}` : '';
  }
  if (!/^[a-z0-9_]{1,16}$/.test(name)) return '';
  const known = looks.get(name);
  if (!known || Date.now() - known.at > 600000) {
    looks.set(name, {...(known || {text: ''}), at: Date.now()});
    if (looks.size > 200) looks.delete(looks.keys().next().value);
    net(`${API}/wardrobe?u=${encodeURIComponent(name)}`, {credentials: 'omit'}).then(r => r.ok ? r.json() : null).then(d => {
      const skin = picture64(d?.skin), cape = picture64(d?.cape), text = skin || cape ? [skin, d.slim ? 1 : 0, cape].join('\t') : '';
      if (text !== (looks.get(name)?.text || '')) lookRev++;
      looks.set(name, {text, at: Date.now()});
    }).catch(() => {});
  }
  return looks.get(name)?.text || '';
};
globalThis.eoAccountsList = () => locked ? '' : list().map(a => [a.id, a.kind, a.name, a.id === activeId() ? '1' : '0'].join('\t')).join('\n');
globalThis.eoAccountUse = id => { if (locked) return; if (list().some(a => a.id === id)) { setActive(id); useLocal(); } };
globalThis.eoAccountUseProfile = () => { setActive(''); useLocal(); };
globalThis.eoAccountRemove = id => {
  save(list().filter(a => a.id !== id));
  sessions.delete(id);
  if (activeId() === id) { setActive(''); useLocal(); }
};
globalThis.eoAccountOffline = name => {
  if (locked) return MODS_ON;
  name = String(name || '').trim();
  if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) return 'Names are 3 to 16 letters, numbers or _';
  const a = {id: `offline:${name.toLowerCase()}`, kind: 'offline', name, added: Date.now()};
  save([...list().filter(x => x.id !== a.id), a]);
  setActive(a.id);
  useLocal();
  return '';
};
globalThis.eoJavaStart = () => { javaStart(); };
globalThis.eoJavaCancel = () => { sign = {state: 'idle'}; };
const signInUrl = () => sign.state === 'code' ? `${sign.url}${sign.url.includes('?') ? '&' : '?'}otc=${encodeURIComponent(sign.code)}` : '';
globalThis.eoJavaOpen = () => { const url = signInUrl(); if (/^https:\/\//.test(url)) window.open(url, '_blank', 'noopener'); };
globalThis.eoJavaCopy = () => { if (sign.state === 'code') navigator.clipboard?.writeText(sign.code).catch(() => {}); };
globalThis.eoJavaState = () => {
  switch (sign.state) {
    case 'code': return ['code', sign.code, sign.url].join('\t');
    case 'done': return ['done', sign.name].join('\t');
    case 'error': return ['error', sign.error].join('\t');
    default: return sign.state;
  }
};
// The game says once whether mods are on. Until it has, there is no account.
globalThis.eoAccountsStart = () => {
  if (locked || started) return;
  started = true;
  if (launcherOrigin) startLauncher();
  useLocal();
};
globalThis.eoModsLoaded = () => {
  if (locked) return;
  locked = true;
  current = launcherAccount = null;
  sessions.clear();
  sign = {state: 'idle'};
  bump();
};
setInterval(() => { if (activeId() && current && current.kind === 'java') useLocal(); }, 30 * 60 * 1000);
// ---- An online-mode server's join ----
// Everything secret happens here: the shared secret, the server's hash and the session. The account server passes the
// join on to Minecraft's session service, which a page can't reach. The game gets the answers for the server.
function sha1(data) {
  const size = data.length, all = new Uint8Array((size + 72) >> 6 << 6), view = new DataView(all.buffer);
  all.set(data); all[size] = 0x80; view.setUint32(all.length - 4, size * 8);
  const h = [0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476, 0xC3D2E1F0], w = new Int32Array(80);
  const rol = (x, n) => x << n | x >>> 32 - n;
  for (let at = 0; at < all.length; at += 64) {
    for (let i = 0; i < 80; i++) w[i] = i < 16 ? view.getInt32(at + i * 4) : rol(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    let [a, b, c, d, e] = h;
    for (let i = 0; i < 80; i++) {
      const f = i < 20 ? (b & c | ~b & d) + 0x5A827999 : i < 40 ? (b ^ c ^ d) + 0x6ED9EBA1
        : i < 60 ? (b & c | b & d | c & d) + 0x8F1BBCDC : (b ^ c ^ d) + 0xCA62C1D6;
      const t = rol(a, 5) + f + e + w[i] | 0;
      e = d; d = c; c = rol(b, 30); b = a; a = t;
    }
    [a, b, c, d, e].forEach((x, i) => { h[i] = h[i] + x | 0; });
  }
  const out = new Uint8Array(20), dv = new DataView(out.buffer);
  h.forEach((x, i) => dv.setInt32(i * 4, x));
  return out;
}
const bigOf = bytes => bytes.reduce((n, x) => n << 8n | BigInt(x), 0n);
// Java's new BigInteger(hash).toString(16): signed
function javaHex(hash) {
  const n = bigOf(hash);
  return (hash[0] & 128 ? n - (1n << BigInt(hash.length * 8)) : n).toString(16);
}
// The modulus and exponent of an X.509 RSA key
function rsaKey(der) {
  let at = 0;
  const open = tag => {
    if (der[at++] !== tag) throw new Error('not an RSA key');
    let size = der[at++];
    if (size & 128) { let n = size & 127; size = 0; while (n--) size = size << 8 | der[at++]; }
    return size;
  };
  open(0x30);
  const algorithm = open(0x30); at += algorithm;
  open(0x03); at++;
  open(0x30);
  const number = () => { const size = open(0x02), n = bigOf(der.subarray(at, at + size)); at += size; return n; };
  return {n: number(), e: number()};
}
function rsaEncrypt({n, e}, data) {
  const size = Math.ceil(n.toString(16).length / 2), block = new Uint8Array(size);
  const pad = size - data.length - 3;
  if (pad < 8) throw new Error('key too short');
  crypto.getRandomValues(block.subarray(2, 2 + pad));
  for (let i = 2; i < 2 + pad; i++) while (!block[i]) crypto.getRandomValues(block.subarray(i, i + 1));
  block[1] = 2; block[2 + pad] = 0; block.set(data, 3 + pad);
  let base = bigOf(block), result = 1n, power = e;
  while (power) { if (power & 1n) result = result * base % n; base = base * base % n; power >>= 1n; }
  const out = new Uint8Array(size);
  for (let i = size - 1; i >= 0; i--) { out[i] = Number(result & 255n); result >>= 8n; }
  return out;
}
const from64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
const to64 = bytes => btoa(String.fromCharCode(...bytes));
const joins = new Map();
let nextJoin = 1;
async function join(serverId, publicKey, challenge) {
  if (locked) throw new Error(MODS_ON);
  const account = current;
  if (account?.kind !== 'java' || !account.token) throw new Error(localError || 'Sign in with Java to join this server.');
  const key = from64(publicKey), secret = crypto.getRandomValues(new Uint8Array(16));
  const id = Uint8Array.from(serverId, c => c.charCodeAt(0));
  const all = new Uint8Array(id.length + 16 + key.length);
  all.set(id); all.set(secret, id.length); all.set(key, id.length + 16);
  const body = JSON.stringify({accessToken: account.token, selectedProfile: account.uuid, serverId: javaHex(sha1(all))});
  const r = await (await net(`${API}/mc/join`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body})).json();
  if (r.status !== 200 && r.status !== 204) {
    throw new Error(r.status === 403 ? 'Your Java sign-in has ended. Sign in again.' : `Minecraft's servers refused the sign-in (${r.status || 'no answer'}).`);
  }
  const rsa = rsaKey(key);
  return ['ok', to64(secret), to64(rsaEncrypt(rsa, secret)), to64(rsaEncrypt(rsa, from64(challenge)))].join('\t');
}
globalThis.eoJoinStart = (serverId, publicKey, challenge) => {
  const id = nextJoin++;
  joins.set(id, '');
  join(serverId, publicKey, challenge).then(text => joins.set(id, text), error => joins.set(id, `error\t${error.message}`));
  return String(id);
};
globalThis.eoJoinState = id => { const s = joins.get(+id) ?? 'error\tThe sign-in was lost.'; if (s) joins.delete(+id); return s; };
})();

// ---- Regions and Top servers ----
(() => {
const REGIONS = [
  {id: 'nae', name: 'New York (NAE)', url: 'wss://140-82-13-220.sslip.io/'},
  {id: 'naw', name: 'Los Angeles (NAW)', url: 'wss://149-28-90-55.sslip.io/'},
];
const WISP_KEY = 'eaglercraftonline.wisp.url';
const norm = url => String(url || '').trim().toLowerCase().replace(/\/+$/, '');
const valid = url => REGIONS.some(r => norm(r.url) === norm(url));
function wispUrl() {
  try { const url = keys.getItem(WISP_KEY); if (url && valid(url)) return url; } catch (_) {}
  return REGIONS[0].url;
}

globalThis.eoRegionList = () => REGIONS.map(r => [r.id, r.name, r.url, '-'].join('\t')).join('\n');
globalThis.eoWispGet = wispUrl;
globalThis.eoWispSet = text => {
  const url = String(text || '').trim();
  if (!valid(url)) return 'Pick one of the regions.';
  try { keys.setItem(WISP_KEY, url); } catch (_) {}
  return '';
};
// Top servers (chosen in the panel): the last copy is kept for when the site can't be reached.
const TOP_KEY = 'eaglercraftonline.topServers';
let top = [];
try { const kept = JSON.parse(keys.getItem(TOP_KEY) || 'null'); if (Array.isArray(kept)) top = kept; } catch (_) {}
net('https://eaglercraft.online/api/servers', {credentials: 'omit', cache: 'no-cache'}).then(r => r.json()).then(d => {
  if (!Array.isArray(d?.servers)) return;
  top = d.servers;
  try { keys.setItem(TOP_KEY, JSON.stringify(top)); } catch (_) {}
}).catch(() => {});
// "name<TAB>address" per line.
globalThis.eoTopServers = () => {
  const now = Date.now();
  return top.filter(s => s && s.addr && !s.banned && !(s.until && s.until < now) && !(s.start && s.start > now)).slice(0, 24)
    .map(s => `${String(s.name || s.addr).replace(/[\n\t]/g, ' ').slice(0, 40)}\t${String(s.addr).replace(/\s/g, '').slice(0, 200)}`).join('\n');
};
})();

// ---- Java servers, through the region ----
(() => {
// Plain Wisp (version 1): one WebSocket to the region, a stream for each connection. Webcraft calls this where it would
// use a real TCP socket: open(host, port, event) with event(0 open | 1 data | 2 closed | 3 error, bytes, why).
const CONNECT = 1, DATA = 2, CONTINUE = 3, CLOSE = 4;
const MAX_QUEUED = 4 << 20;
let link = null; // {ws, url, ready, streams, credit, next}
const packet = (type, stream, payload) => {
  const p = new Uint8Array(5 + payload.length);
  p[0] = type; new DataView(p.buffer).setUint32(1, stream, true); p.set(payload, 5);
  return p;
};
const REASONS = {0x41: "That address isn't right.", 0x42: "Can't reach the server.", 0x43: "The server didn't answer in time.",
  0x44: 'The server refused the connection.', 0x48: "The region doesn't allow this server.", 0x49: 'Too many connections. Try again in a moment.'};

function connectLink() {
  const url = globalThis.eoWispGet();
  if (link && link.url === url && link.ws.readyState <= 1) return link;
  const ws = new WebSocket(url), mine = link = {ws, url, ready: false, streams: new Map(), credit: 0, next: 1};
  ws.binaryType = 'arraybuffer';
  const timer = setTimeout(() => ws.close(), 12000);
  const ended = () => {
    clearTimeout(timer);
    if (link === mine) link = null;
    for (const s of [...mine.streams.values()]) s.end(3, mine.ready ? 'Lost the connection to the region.' : "Couldn't reach the region. Pick the other one in Regions.");
  };
  ws.onclose = ended;
  ws.onmessage = event => {
    const data = new Uint8Array(event.data);
    if (data.length < 5) return;
    const dv = new DataView(data.buffer), type = data[0], id = dv.getUint32(1, true);
    if (type === CONTINUE) {
      const credit = data.length >= 9 ? dv.getUint32(5, true) : 0;
      if (id === 0) {
        clearTimeout(timer);
        mine.credit = credit; mine.ready = true;
        for (const s of mine.streams.values()) s.start();
      } else { const s = mine.streams.get(id); if (s) { s.credit = credit; s.flush(); } }
      return;
    }
    const s = mine.streams.get(id);
    if (!s) return;
    if (type === DATA) s.event(1, new Int8Array(data.buffer, 5), '');
    else if (type === CLOSE) s.end(data[5] === 1 || data[5] === 2 ? 2 : 3, REASONS[data[5]] || 'The server closed the connection.');
  };
  return mine;
}

function stream(host, port, event) {
  let on, id;
  const s = {
    event, credit: 0, queue: [], queued: 0, started: false, over: false,
    start() {
      if (s.started || s.over) return;
      s.started = true; s.credit = on.credit;
      const name = new TextEncoder().encode(host), body = new Uint8Array(3 + name.length);
      body[0] = 1; new DataView(body.buffer).setUint16(1, port, true); body.set(name, 3);
      on.ws.send(packet(CONNECT, id, body));
      event(0, null, '');
      s.flush();
    },
    flush() {
      while (s.started && !s.over && s.credit > 0 && s.queue.length) {
        const bytes = s.queue.shift(); s.queued -= bytes.length; s.credit--;
        on.ws.send(packet(DATA, id, bytes));
      }
    },
    end(kind, why) {
      if (s.over) return;
      s.over = true; s.queue = []; on.streams.delete(id);
      event(kind, null, why);
    },
    send(bytes) {
      if (s.over) return;
      const copy = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength).slice();
      s.queue.push(copy); s.queued += copy.length;
      if (s.queued > MAX_QUEUED) { s.close(); return; }
      s.flush();
    },
    close() {
      if (s.over) return;
      if (s.started && on.ws.readyState === 1) on.ws.send(packet(CLOSE, id, new Uint8Array([2])));
      s.end(2, '');
    },
  };
  on = connectLink(); id = on.next++;
  on.streams.set(id, s);
  if (on.ready) setTimeout(s.start, 0);
  return s;
}

// Where _minecraft._tcp points, asked over DNS on TCP through the region; null when there is no such record.
const known = new Map();
function service(host) {
  if (known.has(host)) return known.get(host);
  const asked = new Promise(resolve => {
    const labels = ['_minecraft', '_tcp', ...host.split('.')], q = [0x4d, 0x43, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0];
    for (const label of labels) { q.push(label.length); for (const c of label) q.push(c.charCodeAt(0)); }
    q.push(0, 0, 33, 0, 1);
    let got = new Uint8Array(0), done = false;
    const finish = answer => { if (done) return; done = true; clearTimeout(timer); s.close(); resolve(answer); };
    const s = stream('1.1.1.1', 53, (kind, data) => {
      if (kind > 1) return finish(null);
      if (kind !== 1) return;
      const all = new Uint8Array(got.length + data.length);
      all.set(got); all.set(new Uint8Array(data.buffer, data.byteOffset, data.length), got.length); got = all;
      if (got.length >= 2 && got.length >= 2 + (got[0] << 8 | got[1])) { try { finish(answerOf(got.subarray(2))); } catch (_) { finish(null); } }
    });
    const timer = setTimeout(() => finish(null), 2500);
    s.send(new Uint8Array([q.length >> 8, q.length & 255, ...q]));
  });
  known.set(host, asked);
  setTimeout(() => known.delete(host), 300000);
  return asked;
}
function answerOf(m) {
  let at = 12;
  const word = i => m[i] << 8 | m[i + 1];
  const name = (i, depth = 0) => { // [text, where it ends]
    const parts = [];
    while (m[i]) {
      if (depth > 10 || i >= m.length) throw new Error('bad name');
      if ((m[i] & 192) === 192) { parts.push(name(word(i) & 0x3fff, depth + 1)[0]); return [parts.join('.'), i + 2]; }
      parts.push(String.fromCharCode(...m.subarray(i + 1, i + 1 + m[i]))); i += m[i] + 1;
    }
    return [parts.join('.'), i + 1];
  };
  for (let i = word(4); i > 0; i--) at = name(at)[1] + 4;
  let best = null;
  for (let i = word(6); i > 0; i--) {
    at = name(at)[1];
    const type = word(at), size = word(at + 8); at += 10;
    if (type === 33 && (!best || word(at) < best.priority)) best = {priority: word(at), port: word(at + 4), host: name(at + 6)[0]};
    at += size;
  }
  return best && best.host && best.port ? best : null;
}

const bridge = Object.freeze({
  available: () => true,
  open(host, port, event) {
    host = String(host || '').trim().replace(/^\[|\]$/g, '').replace(/\.$/, ''); port |= 0;
    if (!host || port < 1 || port > 65535) { setTimeout(() => event(3, null, "That address isn't right."), 0); return {send() {}, close() {}}; }
    let real = null, closed = false, early = [];
    const go = (h, p) => { if (closed) return; real = stream(h, p, event); early.forEach(b => real.send(b)); early = []; };
    const plain = port !== 25565 || /^[\d.]+$|:/.test(host) || !host.includes('.') || host.toLowerCase().endsWith('.eaglerhost.xyz')
      || !/^[a-z0-9_.-]+$/i.test(host);
    if (plain) go(host, port); else service(host.toLowerCase()).then(found => found ? go(found.host, found.port) : go(host, port));
    return {
      send(bytes) { if (real) real.send(bytes); else if (!closed) early.push(new Int8Array(bytes)); },
      close() { closed = true; if (real) real.close(); else event(2, null, ''); },
    };
  },
});
Object.defineProperty(globalThis, '__minecraftDirectTcp', {value: bridge});
})();

// ---- Realms ----
(() => {
// A queue between the hub connection and the game (WorldRealm.java).
//   to the game: [2 open | 3 data | 4 close][guest u32 BE][bytes]; from it: eoGuestSend(guest, bytes), eoGuestEnd(guest)
const inbox = [];
const outbox = new Map(); // guest -> chunks, or null once it ended
let nextGuest = 1, world = null, scene = false;
const toGame = (kind, guest, data) => {
  const m = new Uint8Array(5 + (data?.length || 0));
  m[0] = kind; new DataView(m.buffer).setUint32(1, guest); if (data) m.set(data, 5);
  inbox.push(m);
};
const engine = {
  chromium_realm_world: () => world?.mode || '',
  chromium_realm_publish: secure => { if (world) world.published = {secure}; },
  chromium_realm_unpublish: () => { if (world) world.published = null; },
  chromium_peer_hosting: () => !!world?.published && world.ready,
  chromium_peer_accept: () => { const id = nextGuest++; outbox.set(id, []); toGame(2, id); return id; },
  chromium_peer_push: (id, data) => { if (!outbox.has(id)) return false; toGame(3, id, data); return true; },
  chromium_peer_close: id => { if (outbox.delete(id)) toGame(4, id); },
  chromium_peer_take: (id, max) => {
    const q = outbox.get(id);
    if (q === undefined || (q.ended && !q.length)) return undefined;
    let size = 0, n = 0;
    while (n < q.length && (n === 0 || size + q[n].length <= max)) size += q[n++].length;
    const out = new Uint8Array(size); let at = 0;
    for (const part of q.splice(0, n)) { out.set(part, at); at += part.length; }
    return out;
  },
  chromium_realm_scene: () => scene,
};
// The game, each tick: the world's mode ('' for none), whether it takes guests, whether no menu is open over it.
globalThis.eoWorld = (mode, ready, clear) => {
  if (!mode) world = null;
  else { world ||= {published: null}; world.mode = mode; world.ready = !!ready; }
  scene = !!clear && !!world;
  return world?.published ? (world.published.secure ? 'secure' : 'open') : '';
};
globalThis.eoGuestNext = () => inbox.shift();
globalThis.eoGuestSend = (id, bytes) => { outbox.get(id)?.push(new Uint8Array(bytes)); };
globalThis.eoGuestEnd = id => { const q = outbox.get(+id); if (q) q.ended = true; };
const API = 'https://eaglercraft.online';
const HUB = 'wss://hub.eaglerhost.xyz/realm';
const DOMAIN = 'eaglerhost.xyz';


// ---- The public list ----
const list = {at: 0, text: '', loading: false};
globalThis.eoRealmsList = now => {
  if (!list.loading && (now || Date.now() - list.at > 15000)) {
    list.loading = true;
    net(`${API}/api/realms`, {credentials: 'omit', cache: 'no-store'})
      .then(r => r.json())
      .then(d => {
        list.text = (d?.realms || []).map(r => [r.code, r.version, r.mode, r.players | 0, r.max | 0, r.secure ? 1 : 0,
          /^[A-Za-z0-9+/]{4096}$/.test(r.icon || '') ? r.icon : ''].join('\t')).join('\n');
      })
      .catch(() => {})
      .finally(() => { list.at = Date.now(); list.loading = false; });
  }
  return list.text;
};

// ---- Which mods a realm needs ----
// A guest's game asks the host's game before it joins, over an ordinary connection to the realm whose address says
// "<code>.mods.eaglerhost.xyz". The host's page answers it here; the world never sees it. The answer is one packet with
// text in it, like a login refusal, so the hub passes it on as it is.
const varint = n => { const b = []; do { let x = n & 127; n >>>= 7; if (n) x |= 128; b.push(x); } while (n); return b; };
const readVarint = (b, at) => { let n = 0, s = 0, x; do { if (at >= b.length || s > 28) return null; x = b[at++]; n |= (x & 127) << s; s += 7; } while (x & 128); return [n >>> 0, at]; };
const text8 = t => { const b = new TextEncoder().encode(t); return [...varint(b.length), ...b]; };
const joined8 = parts => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const packetOf = body => joined8([varint(body.length), body]);
let hostMods = '';
globalThis.eoRealmModsSet = json => { hostMods = String(json || '').slice(0, 200000); };
/** The host's name in a connection's first packet; '' when it isn't one, null while it isn't all here. */
function firstAddress(bytes) {
  const l = readVarint(bytes, 0); if (!l) return bytes.length > 4 ? '' : null;
  if (l[0] > 1100) return ''; if (bytes.length < l[1] + l[0]) return null;
  let at = l[1]; if (bytes[at++] !== 0) return '';
  const proto = readVarint(bytes, at); if (!proto) return '';
  const size = readVarint(bytes, proto[1]); if (!size) return '';
  return new TextDecoder().decode(bytes.subarray(size[1], size[1] + size[0]));
}
const modsAnswer = () => { const t = new TextEncoder().encode(JSON.stringify({eo: 1, mods: hostMods})); return packetOf(joined8([[0], varint(t.length), t])); };

const asked = new Map(); // code -> {text, at}
/** '' while it runs; '-' when the realm needs none, isn't this version, or can't say; else the host's list. */
globalThis.eoRealmMods = (code, protocol, version, again) => {
  const known = asked.get(code);
  if (known && !again && Date.now() - known.at < 30000) return known.text;
  const mine = {text: '', at: Date.now()};
  asked.set(code, mine);
  const host = `${code}.${DOMAIN}`;
  const talk = (name, next, extra, read, done) => {
    let got = new Uint8Array(0), over = false;
    const end = value => { if (over) return; over = true; clearTimeout(timer); try { s.close(); } catch (_) {} done(value); };
    const timer = setTimeout(() => end(null), 5000);
    const s = globalThis.__minecraftDirectTcp.open(host, 25565, (kind, data) => {
      if (kind === 1) {
        got = joined8([got, new Uint8Array(data.buffer, data.byteOffset, data.byteLength)]);
        const l = readVarint(got, 0);
        if (!l || got.length < l[1] + l[0]) return;
        const t = readVarint(got, l[1] + 1);
        try { end(read(JSON.parse(new TextDecoder().decode(got.subarray(t[1], t[1] + t[0]))))); } catch (_) { end(null); }
      } else if (kind > 1) end(null);
    });
    s.send(new Int8Array(joined8([packetOf([0, ...varint(+protocol), ...text8(name), 0x63, 0xdd, next]), ...extra]).buffer));
  };
  const finish = value => { mine.text = value || '-'; };
  talk(host, 1, [packetOf([0])], d => String(d?.version?.name || ''), name => {
    if (name !== version) return finish('-'); // another version, or no such realm: joining says it
    talk(`${code}.mods.${DOMAIN}`, 2, [], d => d?.eo === 1 ? String(d.mods || '') : '', finish);
  });
  return '';
};
// ---- One world, one tab ----
// The browser's own lock: it lets go by itself when a tab closes or crashes. Every tab reads the worlds once, when it
// starts, so a world that another tab played since then has to be read again.
const PLAYED = 'eaglercraftonline.played', page = Math.random().toString(36).slice(2);
let opened = {id: '', state: 'free', free: null};
const played = () => { try { const v = JSON.parse(keys.getItem(PLAYED) || '{}'); return v && typeof v === 'object' ? v : {}; } catch (_) { return {}; } };
globalThis.eoWorldAsk = id => {
  globalThis.eoWorldFree();
  const mine = opened = {id, state: '', free: null};
  const start = () => {
    const last = played()[id];
    mine.state = last && last.page !== page && last.at > performance.timeOrigin ? 'changed' : 'free';
    if (mine.state === 'free') globalThis.eoWorldPlayed();
  };
  if (!navigator.locks?.request) { start(); return ''; }
  navigator.locks.request(`eaglercraftonline.world.${id}`, {ifAvailable: true}, lock => {
    if (!lock) { mine.state = 'taken'; return undefined; }
    start();
    return opened !== mine || mine.state !== 'free' ? undefined : new Promise(done => { mine.free = done; });
  }).catch(() => { if (!mine.state) start(); }); // a browser without locks for this page: as before
  return '';
};
globalThis.eoWorldState = () => opened.state;
globalThis.eoWorldPlayed = () => {
  if (!opened.id) return '';
  const all = played();
  all[opened.id] = {page, at: Date.now()};
  const ids = Object.keys(all).sort((a, b) => all[a].at - all[b].at);
  while (ids.length > 60) delete all[ids.shift()];
  try { keys.setItem(PLAYED, JSON.stringify(all)); } catch (_) {}
  return '';
};
globalThis.eoWorldFree = () => {
  if (opened.id && opened.state === 'free') globalThis.eoWorldPlayed();
  opened.free?.();
  opened = {id: '', state: 'free', free: null};
  return '';
};

// The main menu has no buttons, or no picture comes any more: a mod broke it. The page starts again without that mod (or without mods, when it can't tell).
let menuBroken = false;
globalThis.eoMenuBroken = () => {
  const engine = window.EaglerJvmTranslator;
  if (menuBroken || !locked || !engine?.engineRecoverFromFailure) return '';
  menuBroken = true;
  try {
    const why = window.__minecraftLastModError || window.__minecraftLastModCulprit?.detail || 'The main menu has no buttons';
    const next = engine.engineRecoverFromFailure(new Error(String(why)), 'Main menu', {persistHeld: true});
    if (!next?.persisted) return '';
    window.MinecraftWeb?.allowUnload?.();
    location.reload();
    return '1';
  } catch (error) { log('WARN', `restart without the mod: ${error.message}`); }
  return '';
};
// A join to go on with after the page was loaded again with the realm's mods.
globalThis.eoJoinLater = code => { try { keys.setItem('eaglercraftonline.join', JSON.stringify({code, at: Date.now()})); } catch (_) {} };
globalThis.eoJoinNow = () => {
  try {
    const j = JSON.parse(keys.getItem('eaglercraftonline.join') || 'null');
    keys.removeItem('eaglercraftonline.join');
    return j && Date.now() - j.at < 600000 && /^[a-z0-9]{3,8}$/.test(j.code) ? j.code : '';
  } catch (_) { return ''; }
};

// ---- Hosting ----
let host = null; // {ws, code, isPublic, secure, streams: Map(hubStream -> pipeId), timer, error}
let lastError = '', starting = false;

function frame(type, stream, data = new Uint8Array(0)) {
  const f = new Uint8Array(9 + data.length), dv = new DataView(f.buffer);
  f[0] = type; dv.setUint32(1, stream >>> 0); dv.setUint32(5, data.length); f.set(data, 9);
  return f;
}
const json = value => new TextEncoder().encode(JSON.stringify(value));

function send(f) { if (host?.ws?.readyState === 1) host.ws.send(f); }

function closeStream(stream, tellHub) {
  const id = host?.streams.get(stream);
  if (id === undefined) return;
  host.streams.delete(stream);
  try { engine.chromium_peer_close(id); } catch (_) {}
  if (tellHub) send(frame(4, stream));
}

function stop(reason) {
  const h = host;
  if (!h) return;
  host = null;
  clearInterval(h.timer);
  for (const id of h.streams.values()) { try { engine.chromium_peer_close(id); } catch (_) {} }
  try { h.ws.close(); } catch (_) {}
  try { engine.chromium_realm_unpublish(); } catch (_) {}
  lastError = reason || '';
  log('INFO', `realm closed${reason ? `: ${reason}` : ''}`);
}

// Bytes the world wrote for each player, to the hub; players' bytes come in onmessage.
function pump() {
  if (!host) return;
  if (!engine.chromium_realm_world()) { stop('You left the world.'); return; }
  for (const [stream, id] of host.streams) {
    for (let n = 0; n < 64; n++) {
      const bytes = engine.chromium_peer_take(id, 256 << 10);
      if (bytes === undefined) { closeStream(stream, true); break; }
      if (!bytes.length) break;
      send(frame(3, stream, bytes));
    }
  }
  if (host.code && Date.now() - (host.info || 0) > 5000) {
    host.info = Date.now();
    send(frame(6, 0, json({players: host.streams.size + 1})));
  }
}

async function start(isPublic, secure, protocol, version) {
  if (host || starting) return;
  starting = true;
  try { await openRealm(isPublic, secure, protocol, version); } finally { starting = false; }
}
async function openRealm(isPublic, secure, protocol, version) {
  lastError = '';
  const mode = engine.chromium_realm_world();
  if (!mode) { lastError = 'Open a world first.'; return; }
  engine.chromium_realm_publish(secure);
  // the world opens to guests on the game's next frames
  for (let i = 0; i < 50 && !engine.chromium_peer_hosting(); i++) await new Promise(r => setTimeout(r, 100));
  if (!engine.chromium_peer_hosting()) { lastError = "The world couldn't be opened to players."; engine.chromium_realm_unpublish(); return; }
  let ws;
  try { ws = new WebSocket(HUB); } catch (_) { lastError = "Couldn't reach the Realms server."; engine.chromium_realm_unpublish(); return; }
  ws.binaryType = 'arraybuffer';
  host = {ws, code: '', isPublic, secure, streams: new Map(), fresh: new Map(), timer: 0, info: 0};
  const opened = setTimeout(() => { if (host?.ws === ws && !host.code) stop("The Realms server didn't answer. Try again."); }, 10000);
  ws.onopen = () => {
    ws.send(frame(1, 0, json({public: isPublic, proto: protocol, version, mode, max: 8, secure})));
  };
  let acc = new Uint8Array(0);
  ws.onmessage = event => {
    if (host?.ws !== ws) return;
    const data = new Uint8Array(event.data);
    const joined = new Uint8Array(acc.length + data.length);
    joined.set(acc); joined.set(data, acc.length); acc = joined;
    while (acc.length >= 9) {
      const dv = new DataView(acc.buffer, acc.byteOffset, acc.byteLength);
      const type = acc[0], stream = dv.getUint32(1), len = dv.getUint32(5);
      if (acc.length < 9 + len) break;
      const body = acc.slice(9, 9 + len);
      acc = acc.slice(9 + len);
      if (type === 5) {
        try { host.code = String(JSON.parse(new TextDecoder().decode(body)).code || '').toLowerCase(); } catch (_) {}
        clearTimeout(opened);
        log('INFO', `realm open: ${host.code}.${DOMAIN} (${isPublic ? 'public' : 'private'})`);
      } else if (type === 2) {
        host.fresh.set(stream, new Uint8Array(0)); // a guest, or only a question about the mods
      } else if (type === 3) {
        let data = body;
        if (host.fresh.has(stream)) {
          data = joined8([host.fresh.get(stream), body]);
          const address = firstAddress(data);
          if (address === null) { host.fresh.set(stream, data); continue; }
          host.fresh.delete(stream);
          if (/^[^.]+\.mods\./i.test(address)) { send(frame(3, stream, modsAnswer())); send(frame(4, stream)); continue; }
          const id = engine.chromium_peer_accept();
          if (!id) { send(frame(4, stream)); continue; }
          host.streams.set(stream, id);
        }
        const id = host.streams.get(stream);
        if (id !== undefined && !engine.chromium_peer_push(id, data)) closeStream(stream, true);
      } else if (type === 4) {
        host.fresh.delete(stream);
        closeStream(stream, false);
      }
    }
  };
  ws.onclose = () => { if (host?.ws === ws) stop('The Realms server closed the connection.'); };
  ws.onerror = () => {};
  host.timer = setInterval(pump, 16);
}

// ---- For the game's Realms screens ----
globalThis.eoRealmStart = (isPublic, secure, protocol, version) => { start(!!isPublic, !!secure, +protocol, version); };
globalThis.eoRealmHostClose = () => stop('');
// state (off, opening, open), code, players, public, secure, the last error
globalThis.eoRealmState = () => [
  host ? (host.code ? 'open' : 'opening') : starting ? 'opening' : 'off', host?.code || '', host ? host.streams.size + 1 : 0,
  host?.isPublic ? 1 : 0, host?.secure ? 1 : 0, lastError.replace(/[\t\n]/g, ' '),
].join('\t');
globalThis.eoCopy = text => { navigator.clipboard?.writeText(text).catch(() => {}); };

// The world's picture for the public list: 32x32 RGB from the middle of the screen, once per realm, 1.5 seconds
// after the host is back in the world with no menu open. Read right after a frame is drawn, while the canvas has it.
let clearSince = 0;
function picture() {
  if (!host?.isPublic || !host.code || host.icon) return;
  if (!engine.chromium_realm_scene()) { clearSince = 0; return; }
  clearSince ||= performance.now();
  if (performance.now() - clearSince < 1500) return;
  const canvas = document.querySelector('canvas');
  if (!canvas?.width) return;
  host.icon = true;
  // Above the hotbar and beside the hand.
  const side = Math.floor(Math.min(canvas.width, canvas.height) * 0.6);
  const small = Object.assign(document.createElement('canvas'), {width: 32, height: 32});
  const g = small.getContext('2d', {willReadFrequently: true});
  g.imageSmoothingQuality = 'high';
  g.drawImage(canvas, (canvas.width - side) / 2, (canvas.height - side) / 2.6, side, side, 0, 0, 32, 32);
  const rgba = g.getImageData(0, 0, 32, 32).data;
  // The canvas was already cleared for the next frame: try again.
  if (!rgba.some(v => v)) { host.icon = false; return; }
  const rgb = new Uint8Array(32 * 32 * 3);
  for (let i = 0; i < 1024; i++) rgb.set(rgba.subarray(i * 4, i * 4 + 3), i * 3);
  send(frame(6, 0, json({players: host.streams.size + 1, icon: btoa(String.fromCharCode(...rgb))})));
}

setInterval(() => { try { requestAnimationFrame(picture); } catch (error) { log('WARN', `realm picture: ${error}`); } }, 500);
})();

// ---- Chromium tag ----
(() => {
const API = 'https://eaglercraft.online';
const EVERY = 30000, RETRY = 5000;
const S = {key: null, out: '', at: 0, wait: 0, busy: false, told: false};

const launcher = (() => {
  if (window.parent === window) return null;
  const o = location.ancestorOrigins?.[0] || '';
  return LAUNCHERS.includes(o) ? o : null;
})();
const waiting = new Map();
let next = 1;
if (launcher) {
  window.addEventListener('message', e => {
    if (e.source !== window.parent || e.origin !== launcher || e.data?.type !== 'eo:tag') return;
    waiting.get(e.data.id)?.({ok: true, here: Array.isArray(e.data.here) ? e.data.here : []});
    waiting.delete(e.data.id);
  });
}

function token() {
  if (locked) return '';
  try { const a = JSON.parse(keys.getItem('chromium.account.v1') || 'null'); return a?.token && a.user ? String(a.token) : ''; } catch (_) { return ''; }
}
const serverKey = addr => String(addr || '').trim().toLowerCase().replace(/^java:\/\//, '').replace(/\/+$/, '').replace(/:25565$/, '').slice(0, 64);
const realmCode = key => /^([a-z0-9]{1,8})\.eaglerhost\.xyz$/.exec(key)?.[1] || '';
// 5 bits of FNV-1a: there are only 900 word codes, so about 28 of them share each number
function hidden(code) {
  let h = 2166136261;
  for (let i = 0; i < code.length; i++) { h ^= code.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 12; h ^= h >>> 24;
  return `Realm #${(h & 31) + 1}`;
}
async function publicName(key) {
  const code = realmCode(key);
  if (!code) return key;
  try {
    const d = await (await net(`${API}/api/realms`, {credentials: 'omit', cache: 'no-store'})).json();
    return (d?.realms || []).some(r => String(r.code || '').toLowerCase() === code) ? key : hidden(code);
  } catch (_) { return hidden(code); }
}
async function post(server, name) {
  const mcName = /^[A-Za-z0-9_]{3,16}$/.test(name) ? name : undefined;
  const tok = token();
  if (tok) {
    const b = {presence: {state: 'playing', live: true, server: server || null, instance: null}, mcName};
    if (server) b.here = 1;
    const r = await net(`${API}/api/inbox`, {method: 'POST', credentials: 'omit', cache: 'no-store',
      headers: {'Content-Type': 'application/json', Authorization: `Bearer ${tok}`}, body: JSON.stringify(b)});
    return r.json();
  }
  const id = next++;
  return new Promise((resolve, reject) => {
    waiting.set(id, resolve);
    setTimeout(() => { if (waiting.delete(id)) reject(new Error('no answer')); }, 8000);
    window.parent.postMessage({type: 'eo:tag:get', id, server: server || null, name: mcName || null}, launcher);
  });
}

// server address (or empty), name in game; "name:kind" lines (kind: owner, media, player)
globalThis.eoTag = (address, name) => {
  const key = serverKey(address), now = Date.now();
  if (key !== S.key) { S.key = key; S.out = ''; S.at = 0; S.wait = 0; }
  if (locked || !token() && !launcher) return S.out = '';
  if (!key) {
    // left the server: say so once, so the tag doesn't stay behind for others
    if (S.told && !S.busy) { S.told = false; post('', name).catch(() => {}); }
    return '';
  }
  if (S.busy || now - S.at < S.wait) return S.out;
  S.busy = true; S.at = now; S.wait = EVERY;
  publicName(key).then(server => post(server, name)).then(d => {
    S.busy = false; S.told = true;
    if (S.key !== key) return;
    S.out = !d?.ok ? '' : (d.here || []).filter(h => h && /^[a-z0-9_]{3,16}$/.test(h.mc))
      .map(h => `${h.mc}:${h.icon === 'owner' || h.icon === 'media' ? h.icon : 'player'}`).join('\n');
  }).catch(() => { S.busy = false; if (S.key === key) S.wait = RETRY; });
  return S.out;
};
})();
for (const name of Object.keys(globalThis)) {
  if (/^eo[A-Z]/.test(name)) Object.defineProperty(globalThis, name, {value: globalThis[name], writable: false, configurable: false});
}
})();
