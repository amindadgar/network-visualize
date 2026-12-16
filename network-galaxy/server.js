// Network Galaxy: reads this computer's own connection counters (no packet
// contents) and streams them to a page that only this computer can open.
const http = require('http');
const fs = require('fs');
const path = require('path');
const dns = require('dns').promises;
const net = require('net');
const crypto = require('crypto');
const control = require('./control');

const PORT = Number(process.env.PORT) || 4321;
const INTERVAL = 1500;
// Changing anything needs this key, which is only shown in your terminal.
const KEY = crypto.randomBytes(16).toString('hex');
let listed = new Map(); // connections the page can currently act on

// Each operating system reports connections in its own way.
const SYSTEMS = { darwin: './collectors/macos', linux: './collectors/linux', win32: './collectors/windows' };
if (!SYSTEMS[process.platform]) {
  console.error(`Sorry, ${process.platform} is not supported. Use macOS, Linux or Windows.`);
  process.exit(1);
}
const collector = require(SYSTEMS[process.platform]);

// ---------- addresses ----------
const v4num = ip => ip.split('.').reduce((n, o) => n * 256 + Number(o), 0);
const inRange = (ip, cidr) => {
  const [base, bits] = cidr.split('/');
  const size = 2 ** (32 - bits);
  return Math.floor(v4num(ip) / size) === Math.floor(v4num(base) / size);
};
const any = (ip, list) => list.some(c => inRange(ip, c));

function kindOf(ip) {
  if (net.isIPv4(ip)) {
    if (any(ip, ['127.0.0.0/8'])) return 'self';
    if (any(ip, ['198.18.0.0/15'])) return 'masked';   // stand-in addresses used by VPN apps
    if (any(ip, ['224.0.0.0/4', '255.255.255.255/32'])) return 'shout';
    if (any(ip, ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '169.254.0.0/16'])) return 'home';
    return 'internet';
  }
  const s = ip.toLowerCase();
  if (s === '::1') return 'self';
  if (s.startsWith('ff')) return 'shout';
  if (s.startsWith('fe80') || s.startsWith('fd') || s.startsWith('fc')) return 'home';
  return 'internet';
}

// Well-known public address blocks. A best guess, worded as such in the page.
const OWNERS = [
  ['Apple', ['17.0.0.0/8']],
  ['GitHub', ['140.82.112.0/20', '185.199.108.0/22', '192.30.252.0/22']],
  ['Anthropic (Claude)', ['160.79.104.0/23']],
  ['Cloudflare', ['104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '162.158.0.0/15', '1.1.1.0/24', '1.0.0.0/24']],
  ['Google', ['8.8.8.0/24', '8.8.4.0/24', '142.250.0.0/15', '172.217.0.0/16', '172.253.0.0/16', '216.58.192.0/19', '216.239.32.0/19', '74.125.0.0/16', '64.233.160.0/19', '108.177.0.0/17', '209.85.128.0/17']],
  ['Google Cloud', ['34.0.0.0/9', '34.128.0.0/10', '35.184.0.0/13', '35.192.0.0/12']],
  ['Amazon Cloud', ['3.0.0.0/9', '18.0.0.0/8', '52.0.0.0/10', '54.64.0.0/10', '54.144.0.0/12', '54.160.0.0/11', '100.24.0.0/13', '44.192.0.0/10', '99.84.0.0/16', '13.32.0.0/15', '13.224.0.0/14']],
  ['Microsoft', ['13.64.0.0/11', '20.0.0.0/8', '40.64.0.0/10', '52.96.0.0/12']],
  ['Meta (Facebook)', ['157.240.0.0/16', '31.13.24.0/21', '31.13.64.0/18']],
  ['Telegram', ['149.154.160.0/20', '91.108.4.0/22', '91.108.8.0/22', '91.108.56.0/22']],
  ['Akamai delivery network', ['23.32.0.0/11', '23.192.0.0/11', '104.64.0.0/10']],
  ['Fastly delivery network', ['151.101.0.0/16', '199.232.0.0/16']],
];
const ownerOf = ip => net.isIPv4(ip) ? (OWNERS.find(([, l]) => any(ip, l)) || [])[0] : undefined;

// Reverse name lookup: asks your normal DNS service "whose address is this?"
const names = new Map();
function nameOf(ip) {
  if (!names.has(ip)) {
    names.set(ip, null);
    dns.reverse(ip).then(r => names.set(ip, r[0] || null)).catch(() => {});
  }
  return names.get(ip);
}

// ---------- sampling ----------
let prev = new Map(), prevWire = null, prevTime = 0, tunnel = null;
const diff = (a, b) => Math.max(0, a - b);
// "::ffff:1.2.3.4" is just 1.2.3.4 written the long way.
const plain = ip => ip.replace(/^::ffff:(?=\d+\.)/i, '');

async function sample() {
  const { at, rows: all, route: r, wire, note } = await collector.read();
  const rows = [];
  for (const c of all) {
    c.ip = plain(c.ip);
    c.kind = kindOf(c.ip);
    if (c.kind !== 'self') rows.push(c);
  }
  const secs = prevTime ? (at - prevTime) / 1000 : 0;

  // With a VPN on, the busiest server reached outside the tunnel is the VPN server itself.
  if (r.vpn) {
    const score = new Map();
    for (const c of rows) if (c.iface === r.iface && c.kind === 'internet') {
      const k = `${c.pid} ${c.port}`;
      score.set(k, (score.get(k) || 0) + c.bIn + c.bOut);
    }
    const best = [...score].sort((a, b) => b[1] - a[1])[0];
    if (best && best[1]) tunnel = best[0];
  } else tunnel = null;

  const next = new Map(), list = [], shown = new Map();
  let carrier = null;
  for (const c of rows) {
    next.set(c.id, c);
    const old = prev.get(c.id);
    const d = k => !prevTime ? 0 : old ? diff(c[k], old[k]) : c[k];
    if (c.iface === r.iface && `${c.pid} ${c.port}` === tunnel) { carrier = { app: c.app, ip: c.ip }; continue; }
    shown.set(c.id, c);
    list.push({
      canQuit: Number(c.pid) > 0, canCut: collector.canCut(c),
      id: c.id, app: c.app, ip: c.ip, port: c.port, proto: c.proto, kind: c.kind, rtt: c.rtt, counted: c.counted,
      name: c.kind === 'internet' || c.kind === 'home' ? nameOf(c.ip) : null,
      owner: c.kind === 'internet' ? ownerOf(c.ip) || null : null,
      tunneled: r.vpn && c.iface !== r.iface,
      router: c.ip === r.router,
      pIn: d('pIn'), pOut: d('pOut'), bIn: d('bIn'), bOut: d('bOut'),
      totIn: c.bIn, totOut: c.bOut,
    });
  }
  const w = k => wire && prevWire && prevWire.iface === r.iface ? diff(wire[k], prevWire[k]) : 0;
  const data = {
    secs, vpn: r.vpn, carrier, note: note || null, cutHelp: collector.cutHelp(), conns: list,
    wire: { pIn: w('pIn'), pOut: w('pOut'), bIn: w('bIn'), bOut: w('bOut') },
  };
  prev = next; prevWire = wire && { ...wire, iface: r.iface }; prevTime = at; listed = shown;
  return data;
}

const clients = new Set();
let looping = false;
async function loop() {
  if (looping) return;
  looping = true;
  prevTime = 0; prev = new Map(); prevWire = null;
  while (clients.size) {
    let data;
    try { data = await sample(); }
    catch (e) { console.error(e.message); data = { error: e.message }; }
    for (const res of clients) res.write(`data: ${JSON.stringify(data)}\n\n`);
    await new Promise(r => setTimeout(r, INTERVAL));
  }
  collector.stop();
  listed = new Map();
  looping = false;
}

// ---------- actions ----------
const sameKey = given => {
  const a = Buffer.from(String(given)), b = Buffer.from(KEY);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

function act(req, res) {
  const answer = (code, message) => {
    res.writeHead(code, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: code === 200, message }));
  };
  if (req.method !== 'POST' || req.headers.origin !== `http://${req.headers.host}`) return answer(403, 'Not allowed.');
  if (!sameKey(req.headers['x-galaxy-key'])) return answer(403, 'To make changes, open the link shown in your terminal.');
  let body = '';
  req.on('data', d => { body += d; if (body.length > 2000) req.destroy(); });
  req.on('end', async () => {
    try {
      const { action, id } = JSON.parse(body);
      const row = listed.get(id);
      if (!['quit', 'cut'].includes(action) || !row) return answer(400, 'That connection is no longer there.');
      const message = await control[action](collector, row);
      console.log(message);
      answer(200, message);
    } catch (e) { answer(400, e.message); }
  });
}

// ---------- web server ----------
const PUBLIC = path.join(__dirname, 'public');
const THREE = path.join(__dirname, 'node_modules', 'three');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };

http.createServer((req, res) => {
  // Refuse other websites trying to reach this through a made-up host name.
  if (![`localhost:${PORT}`, `127.0.0.1:${PORT}`].includes(req.headers.host)) return res.writeHead(403).end();
  const url = req.url.split('?')[0];
  if (url === '/action') return act(req, res);
  if (url === '/live') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return loop();
  }
  const [root, rel] = url.startsWith('/three/') ? [THREE, url.slice(7)] : [PUBLIC, url === '/' ? 'index.html' : url.slice(1)];
  const file = path.join(root, rel);
  if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
  fs.readFile(file, (err, body) => {
    if (err) return res.writeHead(404).end('Not found');
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(body);
  });
}).listen(PORT, '127.0.0.1', () => console.log(`Network Galaxy is running. Open this link:  http://localhost:${PORT}/#key=${KEY}`));
