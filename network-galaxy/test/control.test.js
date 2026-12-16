const test = require('node:test');
const assert = require('node:assert');
const { targets } = require('../control');

const procs = new Map([
  ['10', { app: 'Terminal', path: '/Applications/Terminal.app/x' }],
  ['11', { app: 'node', path: '/usr/local/bin/node', ppid: '10' }],
  ['20', { app: 'Chat', path: '/Applications/Chat.app/x' }],
  ['21', { app: 'Chat', path: '/Applications/Chat.app/y' }],
  ['30', { app: 'helperd', path: '/usr/libexec/helperd' }],
]);
const run = (pid, app) => targets(procs, { pid, app }, 11, 10);

test('quits every process of one app', () => assert.deepStrictEqual(run('20', 'Chat'), [20, 21]));
test('spares what is running the server', () => assert.throws(() => run('10', 'Terminal'), /running Network Galaxy/));
test('spares system programs', () => assert.throws(() => run('30', 'helperd'), /operating system/));
test('refuses unknown or changed programs', () => {
  assert.throws(() => run('0', 'Chat'), /already closed/);
  assert.throws(() => run('20', 'Other'), /list changed/);
});
