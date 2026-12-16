const { execFile } = require('child_process');
const os = require('os');

const run = (cmd, args) => new Promise((resolve, reject) =>
  execFile(cmd, args, { maxBuffer: 8 << 20, timeout: 8000 }, (err, out) =>
    err ? reject(new Error(`Could not run "${cmd}": ${err.message.split('\n')[0]}`)) : resolve(out)));

// Which of this computer's network adapters owns a given local address.
function ifaceByAddress() {
  const map = new Map();
  for (const [name, list] of Object.entries(os.networkInterfaces()))
    for (const a of list || []) map.set(a.address.toLowerCase(), name);
  return map;
}

module.exports = { run, ifaceByAddress };
