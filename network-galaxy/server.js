// Network Galaxy: reads this Mac's own connection counters (no admin password,
// no packet contents) and streams them to a page that only this computer can open.
const http = require('http');
const fs = require('fs');
const path = require('path');
const dns = require('dns').promises;
const net = require('net');
const { execFile } = require('child_process');

const PORT = Number(process.env.PORT) || 4321;
const INTERVAL = 1500;

const run = (cmd, args) => new Promise(resolve =>
  execFile(cmd, args, { maxBuffer: 8 << 20, timeout: 8000 }, (err, out) => resolve(err ? '' : out)));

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

function splitEndpoint(s, v6) {
  const i = s.lastIndexOf(v6 ? '.' : ':');
  return { ip: s.slice(0, i).split('%')[0], port: s.slice(i + 1) };
}

// ---------- readings ----------
async function appNames() {
  const map = new Map();
  for (const line of (await run('/bin/ps', ['-axo', 'pid=,comm='])).split('\n')) {
    const m = line.match(/^\s*(\d+)\s+(.*)$/);
    if (!m) continue;
    const bundle = m[2].match(/\/([^/]+)\.app\//); // outermost app, so helpers count as their app
    map.set(m[1], bundle ? bundle[1] : path.basename(m[2]));
  }
  return map;
}

async function connections() {
  const out = await run('/usr/bin/nettop', ['-L', '1', '-x', '-n', '-J',
    'interface,state,packets_in,bytes_in,packets_out,bytes_out,rtt_avg']);
  const lines = out.split('\n');
  const head = (lines.shift() || '').split(',');
  const col = n => head.indexOf(n);
  const rows = [];
  let proc = null;
  for (const line of lines) {
    const f = line.split(',');
    const label = f[0];
    if (!label) continue;
    const m = label.match(/^(tcp|udp)([46]) (.+)<->(.+)$/);
    if (!m) { proc = { name: label.replace(/\.\d+$/, ''), pid: label.split('.').pop() }; continue; }
    const v6 = m[2] === '6';
    const local = splitEndpoint(m[3], v6), remote = splitEndpoint(m[4], v6);
    if (!proc || remote.ip.startsWith('*') || f[col('interface')] === 'lo0') continue;
    const kind = kindOf(remote.ip);
    if (kind === 'self') continue;
    const num = n => Number(f[col(n)]) || 0;
    rows.push({
      id: proc.pid + ' ' + label, pid: proc.pid, proc: proc.name, proto: m[1],
      ip: remote.ip, port: remote.port, kind, iface: f[col('interface')],
      pIn: num('packets_in'), bIn: num('bytes_in'), pOut: num('packets_out'), bOut: num('bytes_out'),
      rtt: parseFloat(f[col('rtt_avg')]) || null,
    });
  }
  return rows;
}

// Which door the traffic uses, and whether it is a VPN.
async function route() {
  const table = await run('/usr/sbin/netstat', ['-rn', '-f', 'inet']);
  const defs = table.split('\n').filter(l => l.startsWith('default')).map(l => l.trim().split(/\s+/));
  const vpn = !!defs[0] && /^(utun|ppp|ipsec)/.test(defs[0][3]);
  const phys = defs.find(d => /^en/.test(d[3]));
  return { vpn, iface: phys ? phys[3] : 'en0', router: phys ? phys[1] : null };
}

async function wireTotals(iface) {
  const out = await run('/usr/sbin/netstat', ['-ibn', '-I', iface]);
  const line = out.split('\n').find(l => l.includes('<Link#'));
  if (!line) return null;
  const f = line.trim().split(/\s+/).slice(-7); // Ipkts Ierrs Ibytes Opkts Oerrs Obytes Coll
  return { pIn: +f[0], bIn: +f[2], pOut: +f[3], bOut: +f[5] };
}

// ---------- sampling ----------
let prev = new Map(), prevWire = null, prevTime = 0, tunnel = null;
const diff = (a, b) => Math.max(0, a - b);

async function sample() {
  const [rows, r, apps] = await Promise.all([connections(), route(), appNames()]);
  const wire = await wireTotals(r.iface);
  const now = Date.now();
  const secs = prevTime ? (now - prevTime) / 1000 : 0;

  // With a VPN on, the busiest server reached outside the tunnel is the VPN server itself.
  if (r.vpn) {
    const score = new Map();
    for (const c of rows) if (c.iface === r.iface && c.kind === 'internet')
      {
      const k = `${c.pid} ${c.port}`;
      score.set(k, (score.get(k) || 0) + c.bIn + c.bOut);
    }
    const best = [...score].sort((a, b) => b[1] - a[1])[0];
    if (best) tunnel = best[0];
  } else tunnel = null;

  const next = new Map(), list = [];
  let carrier = null;
  for (const c of rows) {
    next.set(c.id, c);
    const old = prev.get(c.id);
    const d = k => !prevTime ? 0 : old ? diff(c[k], old[k]) : c[k];
    const app = apps.get(c.pid) || c.proc;
    if (c.iface === r.iface && `${c.pid} ${c.port}` === tunnel) { carrier = { app, ip: c.ip }; continue; }
    list.push({
      id: c.id, app, ip: c.ip, port: c.port, proto: c.proto, kind: c.kind, rtt: c.rtt,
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
    secs, vpn: r.vpn, carrier, conns: list,
    wire: { pIn: w('pIn'), pOut: w('pOut'), bIn: w('bIn'), bOut: w('bOut') },
  };
  prev = next; prevWire = wire && { ...wire, iface: r.iface }; prevTime = now;
  return data;
}

const clients = new Set();
let looping = false;
async function loop() {
  if (looping) return;
  looping = true;
  prevTime = 0; prev = new Map(); prevWire = null;
  while (clients.size) {
    try {
      const msg = `data: ${JSON.stringify(await sample())}\n\n`;
      for (const res of clients) res.write(msg);
    } catch (e) { console.error(e.message); }
    await new Promise(r => setTimeout(r, INTERVAL));
  }
  looping = false;
}

// ---------- web server ----------
const PUBLIC = path.join(__dirname, 'public');
const THREE = path.join(__dirname, 'node_modules', 'three');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };

http.createServer((req, res) => {
  // Refuse other websites trying to reach this through a made-up host name.
  if (![`localhost:${PORT}`, `127.0.0.1:${PORT}`].includes(req.headers.host)) return res.writeHead(403).end();
  const url = req.url.split('?')[0];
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
}).listen(PORT, '127.0.0.1', () => console.log(`Network Galaxy is running:  http://localhost:${PORT}`));
