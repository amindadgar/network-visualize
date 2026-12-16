// macOS: nettop, netstat and ps. No admin password needed.
const path = require('path');
const { run } = require('./shared');

function splitEndpoint(s, v6) {
  const i = s.lastIndexOf(v6 ? '.' : ':');
  return { ip: s.slice(0, i).split('%')[0], port: s.slice(i + 1) };
}

async function processes() {
  const map = new Map();
  for (const line of (await run('/bin/ps', ['-axo', 'pid=,ppid=,comm='])).split('\n')) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/);
    if (!m) continue;
    const bundle = m[3].match(/\/([^/]+)\.app\//); // outermost app, so helpers count as their app
    map.set(m[1], { app: bundle ? bundle[1] : path.basename(m[3]), path: m[3], ppid: m[2] });
  }
  return map;
}

function parseNettop(out) {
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
    const num = n => Number(f[col(n)]) || 0;
    rows.push({
      id: proc.pid + ' ' + label, pid: proc.pid, proc: proc.name, proto: m[1],
      ip: remote.ip, port: remote.port, counted: true, iface: f[col('interface')],
      pIn: num('packets_in'), bIn: num('bytes_in'), pOut: num('packets_out'), bOut: num('bytes_out'),
      rtt: parseFloat(f[col('rtt_avg')]) || null,
    });
  }
  return rows;
}

const connections = async () => parseNettop(await run('/usr/bin/nettop', ['-L', '1', '-x', '-n', '-J',
  'interface,state,packets_in,bytes_in,packets_out,bytes_out,rtt_avg']));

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

async function read() {
  const [rows, r, apps] = await Promise.all([connections(), route(), processes()]);
  for (const c of rows) c.app = apps.get(c.pid)?.app || c.proc;
  return { at: Date.now(), rows, route: r, wire: await wireTotals(r.iface) };
}

module.exports = {
  read, stop() {}, parseNettop, processes,
  end: async pid => process.kill(pid, 'SIGTERM'),
  // macOS offers no supported way to close a single connection of another app.
  canCut: () => false,
  cutHelp: () => 'macOS does not allow cutting a single connection. You can quit the app instead.',
};
