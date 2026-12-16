// Windows: a PowerShell helper (windows.ps1) stays running and prints one
// reading per line. Per-connection sizes need an Administrator terminal.
const { spawn } = require('child_process');
const path = require('path');
const readline = require('readline');
const { run, ifaceByAddress } = require('./shared');

let child = null, latest = null, waiting = null, errors = '', apps = {}, admin = false;

function deliver(value, error) {
  if (!waiting) { latest = value; return; }
  const { resolve, reject, timer } = waiting;
  clearTimeout(timer); waiting = null;
  error ? reject(error) : resolve(value);
}

function start() {
  errors = '';
  const me = child = spawn('powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'RemoteSigned', '-File', path.join(__dirname, 'windows.ps1')],
    { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  readline.createInterface({ input: me.stdout }).on('line', line => {
    if (child !== me || !line.startsWith('{')) return;
    try { deliver(parse(JSON.parse(line), ifaceByAddress())); } catch (e) { console.error(e.message); }
  });
  me.stderr.on('data', d => { errors = (errors + d).slice(-500); });
  const gone = why => {
    if (child !== me) return;
    child = null;
    deliver(null, new Error(`The Windows helper stopped. ${errors.trim() || why}`));
  };
  me.on('error', e => gone(e.message));
  me.on('exit', code => gone(`Exit code ${code}`));
}

function parse(msg, ifaces) {
  apps = msg.apps;
  admin = msg.admin;
  const rows = msg.conns.map(c => ({
    id: `${c.pid} ${c.local}:${c.lport} ${c.remote}:${c.rport}`, proto: 'tcp',
    ends: { local: c.local, lport: c.lport, remote: c.remote, rport: c.rport },
    pid: String(c.pid), app: msg.apps[c.pid] || 'Windows',
    ip: c.remote.split('%')[0].toLowerCase(), port: String(c.rport),
    iface: ifaces.get(c.local.split('%')[0].toLowerCase()),
    counted: c.counted, bIn: c.bIn, bOut: c.bOut, pIn: c.pIn, pOut: c.pOut, rtt: null,
  }));
  const note = 'On Windows, only TCP connections are listed (some video and calls are missing).' +
    (msg.admin ? '' : ' Run the terminal as Administrator to see how much each one sends.');
  return { at: msg.at, rows, route: { vpn: msg.vpn, iface: msg.iface, router: msg.router }, wire: msg.wire, note };
}

function read() {
  if (!child) start();
  if (latest) { const v = latest; latest = null; return Promise.resolve(v); }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { waiting = null; reject(new Error(`No answer from the Windows helper yet. ${errors.trim()}`)); }, 20000);
    waiting = { resolve, reject, timer };
  });
}

function stop() {
  const old = child;
  child = null; latest = null;
  old?.kill();
}

const processes = async () => new Map(Object.entries(apps).map(([pid, app]) => [pid, { app }]));

// Without /F the program is asked to close, so it can save its work first.
const end = pid => run('taskkill.exe', ['/PID', String(pid)]);

const ipv4 = s => /^\d+\.\d+\.\d+\.\d+$/.test(s);
const canCut = row => admin && ipv4(row.ends.local) && ipv4(row.ends.remote);
const cutHelp = () => admin ? null : 'To cut single connections, run the terminal as Administrator.';

async function cut({ ends }) {
  await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'RemoteSigned',
    '-File', path.join(__dirname, 'cut.ps1'), ends.local, String(ends.lport), ends.remote, String(ends.rport)]);
}

module.exports = { read, stop, parse, processes, end, cut, canCut, cutHelp };
