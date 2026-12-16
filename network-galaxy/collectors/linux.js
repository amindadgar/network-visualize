// Linux: "ss" (from iproute2) for connections, /proc for totals. Root is optional;
// without it only your own programs are named.
const fs = require('fs');
const path = require('path');
const { run, ifaceByAddress } = require('./shared');

const VPN = /^(tun|tap|wg|ppp|ipsec|tailscale|zt|proton|nordlynx|mullvad)/;

function endpoint(s) {
  const i = s.lastIndexOf(':');
  return { ip: s.slice(0, i).replace(/[[\]]/g, '').split('%')[0].toLowerCase(), port: s.slice(i + 1) };
}

function parseSs(out) {
  // Details of a connection arrive on indented lines below it.
  const rows = [];
  for (const line of out.replace(/\n[ \t]+/g, ' ').split('\n')) {
    const f = line.trim().split(/\s+/);
    if (!/^(tcp|udp)$/.test(f[0]) || f.length < 6) continue;
    const local = endpoint(f[4]), remote = endpoint(f[5]);
    if (!remote.ip || remote.ip === '*' || remote.port === '*') continue;
    const who = line.match(/users:\(\("([^"]*)",pid=(\d+)/);
    const num = re => Number((line.match(re) || [])[1]) || 0;
    rows.push({
      id: `${f[0]} ${f[4]} ${f[5]}`, proto: f[0], ip: remote.ip, port: remote.port, localIp: local.ip,
      ends: { local: f[4], remote: f[5] },
      pid: who ? who[2] : '0', proc: who ? who[1] : 'System or another user',
      counted: f[0] === 'tcp', // Linux keeps no per-connection counters for UDP
      bIn: num(/\bbytes_received:(\d+)/), bOut: num(/\bbytes_sent:(\d+)/) || num(/\bbytes_acked:(\d+)/),
      pIn: num(/\bsegs_in:(\d+)/), pOut: num(/\bsegs_out:(\d+)/),
      rtt: num(/\brtt:([\d.]+)/) || null,
    });
  }
  return rows;
}

// "used" is the output of `ip route get`, "defaults" of `ip route show default`.
function parseRoute(used, defaults) {
  const active = (used.match(/\bdev (\S+)/) || [])[1] || '';
  const list = defaults.split('\n').map(l => ({ dev: (l.match(/\bdev (\S+)/) || [])[1], via: (l.match(/\bvia (\S+)/) || [])[1] }));
  const phys = list.find(d => d.dev && !VPN.test(d.dev));
  return { vpn: VPN.test(active), iface: phys ? phys.dev : active, router: phys?.via || null };
}

function parseNetDev(text, iface) {
  const line = text.split('\n').find(l => l.trim().startsWith(iface + ':'));
  if (!line) return null;
  const f = line.slice(line.indexOf(':') + 1).trim().split(/\s+/).map(Number);
  return { bIn: f[0], pIn: f[1], bOut: f[8], pOut: f[9] };
}

function appName(c) {
  try { return path.basename(fs.readlinkSync(`/proc/${c.pid}/exe`)).replace(/ \(deleted\)$/, ''); }
  catch { return c.proc; }
}

function processes() {
  const map = new Map();
  for (const pid of fs.readdirSync('/proc').filter(n => /^\d+$/.test(n))) {
    try {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
      let exe = '';
      try { exe = fs.readlinkSync(`/proc/${pid}/exe`).replace(/ \(deleted\)$/, ''); } catch {}
      map.set(pid, {
        app: exe ? path.basename(exe) : stat.slice(stat.indexOf('(') + 1, stat.lastIndexOf(')')),
        path: exe, ppid: stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1],
      });
    } catch {} // it closed while we were looking
  }
  return map;
}

const isRoot = () => process.getuid() === 0;

// Asks the kernel to close one connection. "ss" prints it back if it did.
async function cut(row) {
  const clean = s => s.replace(/%[^\]:]+/, ''); // drop the adapter suffix
  const out = await run('ss', ['-H', '-n', '-t', '-K', 'src', clean(row.ends.local), 'dst', clean(row.ends.remote)]);
  if (!out.trim()) throw new Error('Linux did not close it. It may be gone already, or this kernel does not allow it.');
}

async function read() {
  const [out, used, defaults] = await Promise.all([
    run('ss', ['-H', '-n', '-t', '-u', '-i', '-p']),
    run('ip', ['-4', 'route', 'get', '1.1.1.1']).catch(() => ''), // fails when offline
    run('ip', ['-4', 'route', 'show', 'default']),
  ]);
  const rows = parseSs(out), r = parseRoute(used, defaults), ifaces = ifaceByAddress();
  for (const c of rows) { c.iface = ifaces.get(c.localIp); c.app = appName(c); }
  const wire = r.iface ? parseNetDev(fs.readFileSync('/proc/net/dev', 'utf8'), r.iface) : null;
  const note = 'On Linux, UDP traffic (much video and calling) is listed without its size.' +
    (process.getuid() ? ' Some system programs are not named unless you run with sudo.' : '');
  return { at: Date.now(), rows, route: r, wire, note };
}

module.exports = {
  read, stop() {}, parseSs, parseRoute, parseNetDev, processes, cut,
  end: async pid => process.kill(pid, 'SIGTERM'),
  canCut: row => isRoot() && row.proto === 'tcp',
  cutHelp: () => isRoot() ? null : 'To cut single connections, start Network Galaxy with sudo.',
};
