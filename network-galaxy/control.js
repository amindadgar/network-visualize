// The only two things the page may change: quit an app, or cut one connection.
// Both are limited to connections that are currently listed.

// Never quit these: doing so can freeze the desktop, log you out or drop the network.
const PROTECTED = new Set(['launchd', 'kernel_task', 'windowserver', 'loginwindow', 'finder', 'dock', 'mdnsresponder',
  'systemd', 'init', 'systemd-resolved', 'systemd-networkd', 'networkmanager', 'dbus-daemon', 'sshd', 'gnome-shell', 'xorg',
  'system', 'idle', 'svchost', 'lsass', 'services', 'wininit', 'winlogon', 'csrss', 'smss', 'explorer', 'dwm',
  'windowsterminal', 'conhost', 'cmd', 'powershell', 'pwsh']);
const SYSTEM_PATHS = /^\/(System\/Library|usr\/libexec|usr\/sbin|sbin)\//;

// Which processes to end for this app, or an explanation of why not.
function targets(procs, row, self = process.pid, parent = process.ppid) {
  const owner = procs.get(String(row.pid));
  if (!Number(row.pid) || !owner) throw new Error('That program has already closed, or cannot be identified.');
  if (owner.app !== row.app) throw new Error('The list changed. Please try again.');
  const list = [...procs].filter(([, p]) => p.app === row.app);
  // This server and whatever started it (usually your terminal).
  const mine = new Set([String(self), String(parent)]);
  for (let id = String(self), i = 0; procs.get(id)?.ppid && i < 40; i++) mine.add(id = String(procs.get(id).ppid));
  if (list.some(([pid]) => mine.has(pid)))
    throw new Error(`${row.app} is running Network Galaxy itself, so it cannot be quit from here.`);
  if (PROTECTED.has(row.app.toLowerCase()) || list.some(([pid, p]) => Number(pid) <= 4 || SYSTEM_PATHS.test(p.path || '')))
    throw new Error(`${row.app} is part of the operating system, so it is left alone.`);
  return list.map(([pid]) => Number(pid));
}

async function quit(collector, row) {
  const pids = targets(await collector.processes(), row);
  const results = await Promise.allSettled(pids.map(pid => collector.end(pid)));
  if (results.every(r => r.status === 'rejected'))
    throw new Error(`Could not quit ${row.app}. It may belong to the system or another user.`);
  return `Asked ${row.app} to quit.`;
}

async function cut(collector, row) {
  if (!collector.canCut(row)) throw new Error(collector.cutHelp() || 'This connection cannot be cut.');
  await collector.cut(row);
  return `Cut the connection from ${row.app}. It may reconnect on its own.`;
}

module.exports = { quit, cut, targets };
