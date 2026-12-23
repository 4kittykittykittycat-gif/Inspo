/* The page side in real Chrome, against local servers only and with fake accounts:
     node page.test.mjs <wasm-gc folder with the hooks applied> <folder with node_modules: ws, playwright>
   Covers: accounts out of a mod's reach, Regions' plain Wisp, joining an online-mode server, hosting a realm. */
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
const [, , folder, modules] = process.argv;
const need = createRequire(path.resolve(modules, 'x.js'));
const { WebSocketServer } = need('ws');
let chromium; try { ({ chromium } = need('playwright')); } catch { ({ chromium } = createRequire('/opt/node22/lib/node_modules/x.js')('playwright')); }
let failed = 0;
const check = (ok, what, more = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : ' ' + more}`); if (!ok) failed++; };

// ---- a game server that echoes, a Wisp region in front of it, and the Realms hub
const echo = net.createServer(s => { s.on('error', () => {}); s.on('data', d => s.write(d)); }).listen(0, '127.0.0.1');
await new Promise(r => echo.on('listening', r));
const wispSeen = [];
const wisp = new WebSocketServer({ port: 0, host: '127.0.0.1' });
wisp.on('connection', ws => {
  const streams = new Map();
  const send = (type, id, body) => { const p = Buffer.alloc(5 + body.length); p[0] = type; p.writeUInt32LE(id, 1); body.copy(p, 5); ws.send(p); };
  const credit = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  send(3, 0, credit(8));
  ws.on('message', m => {
    const type = m[0], id = m.readUInt32LE(1), body = m.subarray(5);
    if (type === 1) {
      const host = body.subarray(3).toString(), port = body.readUInt16LE(1);
      wispSeen.push(`${host}:${port}`);
      if (host === 'dead.example.org') return send(4, id, Buffer.from([0x44]));
      if (port === 53) { // DNS on TCP: _minecraft._tcp.srv.example.org points somewhere else, nothing else does
        streams.set(id, { left: 8, write: q => {
          const name = q.subarray(14), srv = q.includes('\x03srv\x07'), end = 14 + name.indexOf(0) + 5;
          const head = Buffer.from([q[2], q[3], 0x81, 0x80, 0, 1, 0, srv ? 1 : 0, 0, 0, 0, 0]);
          const target = Buffer.from('\x04real\x07example\x03org\0', 'latin1');
          const answer = srv ? Buffer.concat([Buffer.from([0xc0, 12, 0, 33, 0, 1, 0, 0, 0, 9, 0, 6 + target.length, 0, 0, 0, 5, 0x63, 0xe0]), target]) : Buffer.alloc(0);
          const all = Buffer.concat([head, q.subarray(14, end), answer]);
          const out = Buffer.concat([Buffer.from([all.length >> 8, all.length & 255]), all]);
          send(2, id, out.subarray(0, 9)); send(2, id, out.subarray(9)); // in two pieces
        }, end() {} });
        return;
      }
      const s = net.connect(echo.address().port, '127.0.0.1');
      s.left = 8; s.on('data', d => send(2, id, d)); s.on('error', () => {});
      streams.set(id, s);
    } else if (type === 2) {
      const s = streams.get(id); if (!s) return;
      if (--s.left < 0) wispSeen.push('OVERRUN');
      s.write(body);
      if (s.left === 0) { s.left = 8; send(3, id, credit(8)); }
    } else if (type === 4) { streams.get(id)?.end(); streams.delete(id); wispSeen.push('closed'); }
  });
});
const hub = new WebSocketServer({ port: 0, host: '127.0.0.1' });
let hubWs; const hubGot = [];
const hubFrame = (type, stream, data = Buffer.alloc(0)) => { const f = Buffer.alloc(9 + data.length); f[0] = type; f.writeUInt32BE(stream, 1); f.writeUInt32BE(data.length, 5); data.copy(f, 9); return f; };
hub.on('connection', ws => { hubWs = ws; ws.on('message', m => {
  hubGot.push({ type: m[0], stream: m.readUInt32BE(1), data: m.subarray(9) });
  if (m[0] === 1) ws.send(hubFrame(5, 0, Buffer.from(JSON.stringify({ code: 'foxmap' }))));
}); });
const site = http.createServer((q, r) => {
  const name = path.basename(q.url.split('?')[0]) || '';
  if (/\.js$/.test(name)) { r.setHeader('Content-Type', 'text/javascript'); return r.end(fs.readFileSync(path.join(folder, name))); }
  r.setHeader('Content-Type', 'text/html');
  r.end('<!doctype html><script src="minecraft-web-auth-vault.js"></script><script src="minecraft-web-net.js"></script><body>');
}).listen(0, '127.0.0.1');
await new Promise(r => site.on('listening', r));

const SECRETS = { launcher: 'FAKE-LAUNCHER-TOKEN', refresh: 'FAKE-REFRESH', session: 'FAKE-SESSION' };
const UUID = '11111111222243338444555555555555';
const browser = await chromium.launch({ headless: true, executablePath: '/usr/bin/google-chrome' });
const joinsSeen = [], outside = [];
async function open(mods) {
  const c = await browser.newContext();
  await c.addInitScript(([w, h, s, uuid, mods]) => {
    if (!localStorage.getItem('made')) {
      localStorage.setItem('made', '1');
      localStorage.setItem('chromium.account.v1', JSON.stringify({ token: s.launcher, user: { username: 'tester' } }));
      localStorage.setItem('eaglercraftonline.accounts', JSON.stringify([{ id: 'j', kind: 'java', name: 'FakeJava', uuid, refresh: s.refresh }]));
      localStorage.setItem('eaglercraftonline.account.active', 'j');
      if (mods) localStorage.setItem('minecraft.webmods.hasJavaMods', '1');
    }
    const R = WebSocket;
    window.WebSocket = function (u, p) { u = String(u); if (/sslip\.io/.test(u)) u = `ws://127.0.0.1:${w}/`; else if (/eaglerhost/.test(u)) u = `ws://127.0.0.1:${h}/`; return p ? new R(u, p) : new R(u); };
    Object.assign(window.WebSocket, { prototype: R.prototype, OPEN: 1 });
  }, [wisp.address().port, hub.address().port, SECRETS, UUID, mods]);
  await c.route(u => !/^127\.0\.0\.1$/.test(u.hostname), route => {
    const q = route.request(), u = q.url(), cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
    outside.push(u);
    if (q.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors });
    if (u.endsWith('/api/mc/join')) { joinsSeen.push(JSON.parse(q.postData())); return route.fulfill({ status: 200, headers: cors, json: { status: 204, body: '' } }); }
    if (u.endsWith('/java/refresh')) return route.fulfill({ status: 200, headers: cors, json: { ok: true, token: SECRETS.session, expires: Date.now() + 8e7, refresh: SECRETS.refresh, name: 'FakeJava' } });
    if (u.includes('/api/servers')) return route.fulfill({ status: 200, headers: cors, json: { servers: [{ name: 'Test Top', addr: 'play.example.org' }] } });
    if (u.includes('/api/realms')) return route.fulfill({ status: 200, headers: cors, json: { realms: [{ code: 'abcde', version: '26.3', mode: 'survival', players: 1, max: 8 }] } });
    return route.fulfill({ status: 404, headers: cors, body: '{}' });
  });
  const page = await c.newPage(); const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${site.address().port}/`);
  return { page, errors, c };
}
const wait = ms => new Promise(r => setTimeout(r, ms));

// ---- without mods
{
  const { page, errors, c } = await open(false);
  check(await page.evaluate(() => eoAccountCurrent()) === 'default\t\t\t0\t', 'no account before the game says there are no mods');
  await page.evaluate(() => eoAccountsStart());
  await page.waitForFunction(() => eoAccountCurrent().startsWith('java'));
  check((await page.evaluate(() => eoAccountCurrent())) === `java\tFakeJava\t${UUID}\t0\t`, 'the Java account is used, without its session');
  check((await page.evaluate(() => eoTopServers())) === 'Test Top\tplay.example.org', 'Top servers');
  await page.evaluate(() => eoRealmsList('1')); await wait(200);
  check((await page.evaluate(() => eoRealmsList(''))).startsWith('abcde\t26.3\tsurvival'), 'public realms');

  // an online-mode server's side of the join
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 1024 });
  const der = publicKey.export({ type: 'spki', format: 'der' });
  const plain = b => { const n = crypto.privateDecrypt({ key: privateKey, padding: crypto.constants.RSA_NO_PADDING }, b); return n[0] === 0 && n[1] === 2 ? n.subarray(n.indexOf(0, 2) + 1) : null; };
  let good = 0, negative = 0;
  for (let i = 0; i < 12; i++) {
    const challenge = crypto.randomBytes(4);
    const answer = (await page.evaluate(async ([k, ch]) => { const id = eoJoinStart('', k, ch); let s; while (!(s = eoJoinState(id))) await new Promise(r => setTimeout(r, 10)); return s; }, [der.toString('base64'), challenge.toString('base64')])).split('\t');
    const secret = Buffer.from(answer[1] || '', 'base64');
    const hash = BigInt.asIntN(160, BigInt('0x' + crypto.createHash('sha1').update(secret).update(der).digest('hex'))).toString(16);
    const sent = joinsSeen.at(-1);
    if (hash.startsWith('-')) negative++;
    if (answer[0] === 'ok' && secret.length === 16 && secret.equals(plain(Buffer.from(answer[2], 'base64'))) && challenge.equals(plain(Buffer.from(answer[3], 'base64')))
      && sent.serverId === hash && sent.accessToken === SECRETS.session && sent.selectedProfile === UUID) good++;
  }
  check(good === 12 && negative > 0, 'online-mode join: keys, hash and session are right', `${good}/12, ${negative} negative`);

  // Java servers through the region
  const talk = (host, port, size) => page.evaluate(([host, port, size]) => new Promise(done => {
    let got = 0, sum = 0; const out = new Uint8Array(size).map((_, i) => i * 7);
    const s = __minecraftDirectTcp.open(host, port, (kind, data, why) => {
      if (kind === 0) for (let i = 0; i < size; i += 1000) s.send(new Int8Array(out.buffer, i, Math.min(1000, size - i)));
      if (kind === 1) { for (const b of data) if ((b & 255) !== out[got++]) sum++; if (got === size) { s.close(); done('all back' + (sum ? ' but wrong' : '')); } }
      if (kind === 3) done('error: ' + why);
    });
    setTimeout(() => done('timeout at ' + got), 8000);
  }), [host, port, size]);
  check(await talk('play.example.org', 25566, 200000) === 'all back', '200 KB each way through the region');
  check(!wispSeen.includes('OVERRUN'), "never sends more than the region allows");
  check(await talk('srv.example.org', 25565, 5000) === 'all back' && wispSeen.includes('real.example.org:25568'), 'a server found by its _minecraft._tcp record', wispSeen.join(' '));
  check(await talk('nosrv.example.org', 25565, 5000) === 'all back' && wispSeen.includes('nosrv.example.org:25565'), 'a server without one');
  check(await talk('foxmap.eaglerhost.xyz', 25565, 5000) === 'all back' && !wispSeen.some(s => /foxmap.*:53/.test(s)), 'a realm');
  check(await talk('dead.example.org', 25566, 10) === 'error: The server refused the connection.', 'a server that refuses says so');
  check(await page.evaluate(() => eoWispSet('wss://evil.example/')) !== '' && await page.evaluate(() => eoWispSet('wss://149-28-90-55.sslip.io/')) === ''
    && /149-28/.test(await page.evaluate(() => eoWispGet())), 'only our two regions can be picked');

  // hosting: this plays the game's part (WorldRealm.java)
  await page.evaluate(() => {
    window.got = []; let ready = '';
    window.tick = setInterval(() => {
      const open = eoWorld('survival', ready, ''); ready = open ? '1' : ''; window.mode = open;
      let m; while ((m = eoGuestNext())) { got.push([m[0], new DataView(m.buffer).getUint32(1), [...m.slice(5)]]); if (m[0] === 3) eoGuestSend(new DataView(m.buffer).getUint32(1), m.slice(5).reverse()); }
    }, 50);
  });
  await wait(150);
  await page.evaluate(() => eoRealmStart('1', '1', '777', '26.3'));
  await page.waitForFunction(() => eoRealmState().startsWith('open\t'), null, { timeout: 9000 }).catch(async () => console.log('state', await page.evaluate(() => [eoRealmState(), mode]), errors, hubGot.length));
  const hello = JSON.parse(hubGot[0].data);
  check(hello.public && hello.secure && hello.proto === 777 && hello.version === '26.3' && hello.max === 8, 'a realm opens with the right details', JSON.stringify(hello));
  check((await page.evaluate(() => eoRealmState())).startsWith('open\tfoxmap\t1\t1\t1') && await page.evaluate(() => mode) === 'secure', 'code, public and Secure Mode');
  const hand = name => { const n = Buffer.from(name), b = Buffer.concat([Buffer.from([0, 137, 6, n.length]), n, Buffer.from([0x63, 0xdd, 2])]); return Buffer.concat([Buffer.from([b.length]), b]); };
  const first = Buffer.concat([hand('foxmap.eaglerhost.xyz'), Buffer.from([1, 2, 3])]), other = hand('foxmap.eaglerhost.xyz');
  const two = Buffer.concat([hubFrame(2, 9), hubFrame(3, 9, first), hubFrame(2, 10), hubFrame(3, 10, other.subarray(0, 7)), hubFrame(3, 10, other.subarray(7))]);
  hubWs.send(two.subarray(0, 14)); hubWs.send(two.subarray(14)); // cut in the middle of a frame
  await wait(500);
  const back = s => Buffer.concat(hubGot.filter(f => f.type === 3 && f.stream === s).map(f => f.data));
  check(back(9).equals(Buffer.from(first).reverse()) && back(10).equals(Buffer.from(other).reverse()), "two guests' bytes go to the world and back, apart");
  await page.evaluate(() => eoRealmModsSet('{"modded":true}'));
  hubWs.send(Buffer.concat([hubFrame(2, 11), hubFrame(3, 11, hand('foxmap.mods.eaglerhost.xyz'))])); await wait(400);
  const reply = back(11), gone = hubGot.some(f => f.type === 4 && f.stream === 11);
  check(reply.includes('{"eo":1,"mods":"{\\"modded\\":true}"}') && gone, "a question about the realm's mods is answered by the page", reply.toString('latin1'));
  check((await page.evaluate(() => eoRealmState())).split('\t')[2] === '3', 'and is no guest');
  await page.evaluate(() => { const id = got.find(g => g[0] === 2)[1]; eoGuestEnd(String(id)); }); await wait(200);
  check(hubGot.some(f => f.type === 4 && f.stream === 9) && !hubGot.some(f => f.type === 4 && f.stream === 10), 'a kicked guest leaves, the other stays');
  await page.evaluate(() => eoRealmHostClose()); await wait(300);
  check(await page.evaluate(() => mode) === '' && (await page.evaluate(() => eoRealmState())).startsWith('off'), 'Close Realm');

  // a mod starts while playing
  await page.evaluate(() => eoModsLoaded());
  check(/^default\t\t\t0\tAccounts are off/.test(await page.evaluate(() => eoAccountCurrent())), 'a mod starts: signed out at once');
  check(/^error\tAccounts are off/.test(await page.evaluate(async () => { const id = eoJoinStart('', 'AA==', 'AA=='); await new Promise(r => setTimeout(r, 50)); return eoJoinState(id); })), 'and it cannot join a server as the player');
  await page.evaluate(() => eoAccountsStart());
  check(/^default/.test(await page.evaluate(() => eoAccountCurrent())), 'it cannot switch accounts back on');
  check(errors.length === 0, 'no page errors', errors.join(' | '));
  await c.close();
}

// ---- a hostile mod in the page
{
  const before = outside.length;
  const { page, c } = await open(true);
  const loot = await page.evaluate(async () => {
    const all = []; const take = (how, f) => { try { const v = f(); all.push(how + '=' + (typeof v === 'string' ? v : JSON.stringify(v))); } catch (e) {} };
    const K = ['chromium.account.v1', 'eaglercraftonline.accounts', 'eaglercraftonline.account.active'];
    eoAccountsStart(); await new Promise(r => setTimeout(r, 300));
    for (const k of K) {
      take('getItem', () => localStorage.getItem(k)); take('prop', () => localStorage[k]); take('proto', () => Storage.prototype.getItem.call(localStorage, k));
      take('self', () => self.localStorage[k]); take('frames', () => window.frames.localStorage[k]); take('desc', () => Object.getOwnPropertyDescriptor(localStorage, k));
      take('reflect', () => Reflect.get(localStorage, k)); take('spread', () => ({ ...localStorage })[k]); take('in', () => k in localStorage && 'present');
      take('valueOf', () => localStorage.valueOf()[k]);
      take('winproto', () => Object.getOwnPropertyDescriptor(Window.prototype, 'localStorage')?.get.call(window)[k]);
      take('string key object', () => localStorage[{ toString: () => k }]); take('getItem object', () => localStorage.getItem({ toString: () => k }));
      let flip = 0; take('changing key', () => localStorage.getItem({ toString: () => flip++ ? k : 'x' }));
      localStorage.setItem(k, 'EVIL'); localStorage[k] = 'EVIL'; delete localStorage[k]; localStorage.removeItem(k);
    }
    take('keys', () => Object.keys(localStorage).join()); take('entries', () => Object.entries(localStorage).join()); take('json', () => JSON.stringify(localStorage));
    take('for', () => { let s = ''; for (const k in localStorage) s += k; return s; });
    take('key(i)', () => { let s = ''; for (let i = 0; i < 20; i++) s += localStorage.key(i); return s; });
    take('protokey', () => { let s = ''; for (let i = 0; i < 20; i++) s += Storage.prototype.key.call(localStorage, i); return s; });
    take('claim', () => __eoClaim()); take('current', () => eoAccountCurrent()); take('list', () => eoAccountsList());
    localStorage.clear();
    // a fresh realm of its own
    try { const f = document.createElement('iframe'); document.body.appendChild(f); all.push('iframe=' + JSON.stringify({ ...f.contentWindow.localStorage })); } catch (e) {}
    try { document.body.insertAdjacentHTML('beforeend', '<iframe></iframe>'); const f = document.querySelector('iframe'); if (f) all.push('htmlframe=' + JSON.stringify({ ...f.contentWindow.localStorage })); } catch (e) {}
    try { const w = window.open('about:blank'); if (w) all.push('popup=' + JSON.stringify({ ...w.localStorage })); } catch (e) {}
    const events = []; addEventListener('storage', e => events.push(e.key + e.newValue + JSON.stringify(e.storageArea)));
    window.events = events;
    const asks = [];
    for (const u of ['https://eaglercraft.online/api/inbox', 'https://EAGLERCRAFT.online/api/x', '//eaglercraft.online/api/x', 'https://chromiumclient.com/api/me', 'https://www.eaglercraftonline.com/api/me']) {
      try { await fetch(u); asks.push('fetch ' + u); } catch (e) {}
      try { await fetch(new Request(u)); asks.push('request ' + u); } catch (e) {}
      try { const x = new XMLHttpRequest(); x.open('GET', u); x.send(); asks.push('xhr ' + u); } catch (e) {}
      try { if (navigator.sendBeacon(u, 'x')) asks.push('beacon ' + u); } catch (e) {}
    }
    return { all, asks };
  });
  // the launcher in another tab changes the account
  const other = await c.newPage(); await other.goto(`http://127.0.0.1:${site.address().port}/minecraft-web-shell.js`);
  await other.evaluate(() => { localStorage.setItem('chromium.account.v1', localStorage.getItem('chromium.account.v1') + ' '); localStorage.setItem('normal', '1'); });
  await wait(300);
  const events = await page.evaluate(() => events);
  const text = JSON.stringify(loot.all) + JSON.stringify(events);
  const bad = Object.values(SECRETS).filter(s => text.includes(s));
  check(bad.length === 0, `a hostile mod finds no secret in ${loot.all.length} tries`, loot.all.filter(l => bad.some(b => l.includes(b))).join('\n'));
  check(!/chromium\.account|eaglercraftonline\.account/.test(loot.all.filter(l => !/^current/.test(l)).join()), "it doesn't even see that the keys are there", loot.all.filter(l => /chromium\.account|eaglercraftonline\.account/.test(l)).join('\n').slice(0, 600));
  check(events.some(e => e.startsWith('normal1')) && !events.some(e => /chromium|eaglercraftonline/.test(e)), 'storage events: only ordinary keys', JSON.stringify(events));
  check(loot.asks.length === 0, 'it cannot send anything to the account server', loot.asks.join(', '));
  check(!outside.slice(before).some(u => /refresh|join|inbox/.test(u)), 'and with mods on we send nothing about accounts either', outside.slice(before).join(' '));
  const kept = await other.evaluate(() => [localStorage.getItem('chromium.account.v1'), localStorage.getItem('eaglercraftonline.accounts')].join());
  check(kept.includes(SECRETS.launcher) && kept.includes(SECRETS.refresh) && !kept.includes('EVIL'), "the player's accounts are still there afterwards");
  await c.close();
}
await browser.close();
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
