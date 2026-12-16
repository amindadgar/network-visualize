// Checks that each system's raw output is understood. Run with: npm test
const test = require('node:test');
const assert = require('node:assert');

test('macOS nettop', () => {
  const { parseNettop } = require('../collectors/macos');
  const rows = parseNettop([
    ',interface,state,packets_in,bytes_in,packets_out,bytes_out,rtt_avg,',
    'Google Chrome H.42,,,9,900,8,800,,',
    'tcp4 192.168.1.5:50000<->93.184.216.34:443,en0,Established,9,900,8,800,12.50 ms,',
    'tcp4 127.0.0.1:1<->127.0.0.1:2,lo0,Established,1,1,1,1,,',
  ].join('\n'));
  assert.strictEqual(rows.length, 1);
  assert.deepStrictEqual([rows[0].pid, rows[0].ip, rows[0].port, rows[0].bIn, rows[0].pOut, rows[0].rtt],
    ['42', '93.184.216.34', '443', 900, 8, 12.5]);
});

test('Linux ss', () => {
  const { parseSs } = require('../collectors/linux');
  const rows = parseSs([
    'tcp   ESTAB 0 0 192.168.1.5:50000 93.184.216.34:443 users:(("firefox",pid=42,fd=7))',
    '\t cubic rtt:12.5/3 minrtt:9 bytes_sent:800 bytes_acked:801 bytes_received:900 segs_out:8 segs_in:9 rcv_rtt:99',
    'tcp   ESTAB 0 0 [2001:db8::2]:50001 [2606:4700::1111]:443',
    '\t cubic bytes_acked:5 bytes_received:6',
    'udp   ESTAB 0 0 192.168.1.5%wlan0:68 192.168.1.1:67',
  ].join('\n'));
  assert.strictEqual(rows.length, 3);
  assert.deepStrictEqual([rows[0].pid, rows[0].proc, rows[0].bIn, rows[0].bOut, rows[0].pIn, rows[0].rtt],
    ['42', 'firefox', 900, 800, 9, 12.5]);
  assert.deepStrictEqual([rows[1].ip, rows[1].bOut, rows[1].pid], ['2606:4700::1111', 5, '0']);
  assert.deepStrictEqual([rows[2].counted, rows[2].localIp], [false, '192.168.1.5']);
});

test('Linux route and totals', () => {
  const { parseRoute, parseNetDev } = require('../collectors/linux');
  assert.deepStrictEqual(
    parseRoute('1.1.1.1 dev wg0 table 51820 src 10.0.0.2', 'default via 192.168.1.1 dev wlan0 proto dhcp\n'),
    { vpn: true, iface: 'wlan0', router: '192.168.1.1' });
  assert.deepStrictEqual(parseNetDev('  wlan0: 1000 10 0 0 0 0 0 0 2000 20 0 0 0 0 0 0', 'wlan0'),
    { bIn: 1000, pIn: 10, bOut: 2000, pOut: 20 });
});

test('Windows helper reading', () => {
  const { parse } = require('../collectors/windows');
  const out = parse({
    at: 1, admin: false, vpn: false, iface: 'Wi-Fi', router: '192.168.1.1', wire: null, apps: { 42: 'msedge' },
    conns: [{ pid: 42, local: '192.168.1.5', lport: 50000, remote: '93.184.216.34', rport: 443, counted: false, bIn: 0, bOut: 0, pIn: 0, pOut: 0 }],
  }, new Map([['192.168.1.5', 'Wi-Fi']]));
  assert.deepStrictEqual([out.rows[0].app, out.rows[0].iface, out.rows[0].port, out.rows[0].counted],
    ['msedge', 'Wi-Fi', '443', false]);
  assert.match(out.note, /Administrator/);
});
