// A small Wisp v1 relay for the server test: offline.test and online.test on this machine, nothing else.
const {WebSocketServer} = require('ws'), net = require('net');
const PORTS = {'offline.test': 25570, 'online.test': 25571};
new WebSocketServer({port: 5001, host: '127.0.0.1'}).on('connection', ws => {
  const streams = new Map();
  const send = (type, id, data) => {
    const b = Buffer.alloc(5 + data.length); b[0] = type; b.writeUInt32LE(id, 1); data.copy(b, 5);
    if (ws.readyState === 1) ws.send(b);
  };
  const more = id => { const b = Buffer.alloc(4); b.writeUInt32LE(1024); send(3, id, b); };
  more(0);
  ws.on('message', m => {
    const type = m[0], id = m.readUInt32LE(1), data = m.subarray(5);
    if (type === 1) {
      const host = data.subarray(3).toString();
      console.log('connect', host);
      if (!PORTS[host]) return send(4, id, Buffer.from([0x48]));
      const s = net.connect(PORTS[host], '127.0.0.1');
      streams.set(id, s);
      s.on('data', d => send(2, id, d));
      s.on('close', () => { if (streams.delete(id)) send(4, id, Buffer.from([2])); });
      s.on('error', () => {});
    } else if (type === 2) { const s = streams.get(id); if (s) { s.write(data); more(id); } }
    else if (type === 4) { const s = streams.get(id); streams.delete(id); if (s) s.destroy(); }
  });
  ws.on('close', () => streams.forEach(s => s.destroy()));
});
