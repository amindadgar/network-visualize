// Starts the real server, makes some traffic, and checks that it shows up.
const { spawn } = require('child_process');
const https = require('https');
const path = require('path');
const assert = require('assert');

const PORT = 4599, base = `http://localhost:${PORT}`;
const server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')],
  { env: { ...process.env, PORT }, stdio: ['ignore', 'pipe', 'inherit'] });

// One connection that stays open and keeps receiving data.
const agent = new https.Agent({ keepAlive: true, maxSockets: 1 });
const visit = () => https.get('https://example.com/', { agent }, r => r.resume()).on('error', e => console.log('visit:', e.message));
const traffic = setInterval(visit, 700);

async function main() {
  await new Promise(resolve => server.stdout.once('data', resolve));
  for (const file of ['/', '/app.js', '/three/build/three.module.js'])
    assert.strictEqual((await fetch(base + file)).status, 200, file);

  const stream = await fetch(base + '/live', { signal: AbortSignal.timeout(90000) });
  let buffer = '', readings = 0, last;
  for await (const chunk of stream.body) {
    buffer += Buffer.from(chunk).toString();
    const parts = buffer.split('\n\n');
    buffer = parts.pop();
    for (const part of parts) {
      last = JSON.parse(part.slice(6));
      if (last.error) { console.log('reading error:', last.error); continue; }
      const mine = last.conns.filter(c => /node/i.test(c.app) && c.port === '443');
      console.log(`reading ${++readings}: ${last.conns.length} connections, ${mine.length} from this test,`,
        `sizes ${mine.map(c => `${c.counted}:${c.totIn}/${c.totOut}`).join(' ')}, wire in ${last.wire.bIn}`);
      if (readings > 1 && mine.some(c => c.counted && c.totIn > 0 && c.totOut > 0)) return;
    }
    if (readings >= 12) break;
  }
  throw new Error(`The test connection never appeared with sizes. Note: ${last?.note}`);
}

main().then(() => console.log('OK'), e => { console.error(e.message); process.exitCode = 1; })
  .finally(() => { clearInterval(traffic); agent.destroy(); server.kill(); setTimeout(() => process.exit(), 1000).unref(); });
