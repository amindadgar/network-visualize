import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const IN = new THREE.Color('#3fd8ff'), OUT = new THREE.Color('#ffa53f');

// ---------- scene ----------
const scene = new THREE.Scene();
scene.background = new THREE.Color('#05060f');
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 1000);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
$('scene').append(renderer.domElement);
const labels = new CSS2DRenderer();
labels.setSize(innerWidth, innerHeight);
Object.assign(labels.domElement.style, { position: 'fixed', inset: 0, pointerEvents: 'none' });
$('scene').append(labels.domElement);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
// Stand far enough back that everything fits in the gap between the side panels.
const home = () => {
  const free = Math.max(0.5, (innerWidth - 560) / innerWidth);
  const d = Math.max(76, 84 / (0.93 * camera.aspect * free));
  camera.position.set(-1, d * 0.18, d);
  controls.target.set(-1, 0, 0);
};
home();
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.75, 0.5, 0.18));
composer.addPass(new OutputPass());
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
  labels.setSize(innerWidth, innerHeight);
  home();
});

scene.add(new THREE.AmbientLight('#8890cc', 1.2));
const sun = new THREE.DirectionalLight('#ffffff', 2); sun.position.set(10, 30, 20); scene.add(sun);

const starPos = new Float32Array(3600);
for (let i = 0; i < 1200; i++) {
  const p = new THREE.Vector3().randomDirection().multiplyScalar(180 + Math.random() * 200);
  starPos.set([p.x, p.y, p.z], i * 3);
}
const starGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(starPos, 3));
const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: '#7d86b8', size: 0.8 }));
scene.add(stars);

const mat = (color, glow = 0.25) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: glow, roughness: 0.5 });

function label(html, y, parent) {
  const el = document.createElement('div');
  el.className = 'label';
  el.innerHTML = html;
  const o = new CSS2DObject(el);
  o.position.y = y;
  parent.add(o);
  return el;
}

const clickable = [];
function station(pos, title, sub, info, build) {
  const g = new THREE.Group();
  g.position.copy(pos);
  build(g);
  const text = label(`${title}<small>${sub}</small>`, -3.4, g);
  g.traverse(o => { if (o.isMesh) { o.userData.info = info; clickable.push(o); } });
  scene.add(g);
  return { group: g, text, tag: g.children[g.children.length - 1] };
}
const box = (g, w, h, d, color, x = 0, y = 0, z = 0, glow) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, glow));
  m.position.set(x, y, z); g.add(m); return m;
};

// ---------- the fixed landmarks ----------
const ME = V(-33, 0, 0), ROUTER = V(-17, 0, 0), EXIT = V(0, 0, 0);
let state = { vpn: false, carrier: null };

const me = station(ME, '💻 Your computer', 'where it all starts', () => ({
  title: '💻 Your computer',
  text: 'Every envelope you send starts here, and every reply ends here. Apps write the messages; your computer chops them into small envelopes.',
}), g => {
  box(g, 5, 0.4, 3.4, '#8f9bd8', 0, -1.4, 0.4);
  box(g, 5, 3.2, 0.25, '#4b56a8', 0, 0.3, -1.3);
  box(g, 4.5, 2.7, 0.1, '#2f7fd0', 0, 0.3, -1.12, 0.7);
});

me.tag.position.y = 3.6;

station(ROUTER, '📮 Your router', 'the mailbox at your door', () => ({
  title: '📮 Your Wi-Fi router',
  text: 'The box that connects your home to the rest of the world. Every envelope leaving your home goes through it.',
}), g => {
  box(g, 3.4, 0.9, 2.2, '#5a8f7b');
  for (const x of [-1.2, 1.2]) box(g, 0.18, 2.2, 0.18, '#8fd6bb', x, 1.4, -0.6);
  for (const x of [-0.8, 0, 0.8]) box(g, 0.25, 0.25, 0.1, '#7dffb0', x, 0, 1.15, 1.5);
});

const exit = station(EXIT, '🌍 The Internet', 'many roads lead from here', () => state.vpn ? {
  title: '🛰 Your VPN server',
  text: 'A go-between computer somewhere else. Your envelopes travel to it inside a locked tunnel, and it forwards them on. Websites see its address instead of yours.',
  rows: state.carrier ? [['Run by the app', state.carrier.app], ['Its address', state.carrier.ip]] : [],
} : {
  title: '🌍 The Internet',
  text: 'A huge web of cables and computers. Your envelopes hop across it to reach the computer they are addressed to.',
}, g => {
  g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(2, 1), new THREE.MeshStandardMaterial({ color: '#8c7bff', emissive: '#5b48d8', emissiveIntensity: 0.6, wireframe: true })));
  g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(1.1, 2), mat('#6a58e0', 0.4)));
});

const lineMat = new THREE.LineBasicMaterial({ color: '#5661a8', transparent: true, opacity: 0.45 });
const lineOf = curve => new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(40)), lineMat.clone());
const wire1 = new THREE.LineCurve3(ME, ROUTER), wire2 = new THREE.LineCurve3(ROUTER, EXIT);
scene.add(lineOf(wire1), lineOf(wire2));

const tunnel = new THREE.Group();
const tube = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 14, 24, 1, true),
  new THREE.MeshBasicMaterial({ color: '#7a68ff', transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false }));
tube.rotation.z = Math.PI / 2;
tunnel.add(tube);
for (let i = 0; i < 7; i++) {
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.05, 8, 40), new THREE.MeshBasicMaterial({ color: '#6a5ae0' }));
  ring.rotation.y = Math.PI / 2; ring.position.x = -7 + i * 14 / 6; tunnel.add(ring);
}
tunnel.position.set(-8.5, 0, 0);
label('🚇 Secret tunnel (VPN)<small>sealed on this stretch</small>', 3, tunnel);
tunnel.visible = false;
scene.add(tunnel);

// ---------- destinations ----------
const dests = new Map();   // one planet per company or computer
const slots = [];

// Spread planets over a dome to the right of the hub, filling the front first.
function slotPos(i) {
  const a = i * 2.39996, r = Math.sqrt((i + 0.6) / 36);
  return V(22 + Math.cos(a) * r * 14, Math.sin(a) * r * 22, ((i % 5) - 2) * 3.5);
}

const DOORS = {
  443: ['a locked (encrypted) web connection', true], 80: ['a plain web connection, not locked', false],
  53: ['the internet phone book (turning names into addresses)', false], 22: ['secure remote control', true],
  5223: ['Apple notifications', true], 5228: ['Google notifications', true], 993: ['locked email', true],
  587: ['sending email', true], 123: ['asking what time it is', false], 5353: ['looking for nearby devices', false],
};

function titleFor(c) {
  if (c.router) return { key: 'router-self', title: 'Your router itself' };
  if (c.kind === 'masked') return { key: c.ip, title: `Hidden site #${c.ip.split('.').slice(2).join('.')}` };
  if (c.kind === 'shout') return { key: 'shout', title: 'Everyone nearby' };
  if (c.kind === 'home') return { key: c.ip, title: c.name ? c.name.replace(/\.(local|lan|home)\.?$/, '') : `A device near you (…${c.ip.slice(-4)})` };
  if (c.owner) return { key: c.owner, title: c.owner };
  if (c.name) { const short = c.name.split('.').slice(-2).join('.'); return { key: short, title: short }; }
  return { key: c.ip, title: `Unnamed computer ${c.ip.split(/[.:]/).slice(-2).join('.')}` };
}

const EXPLAIN = {
  internet: 'A computer out on the internet that your computer is exchanging envelopes with.',
  masked: 'Your VPN app gives this site a temporary stand-in address, so its real name is not visible from here. The app talking to it is your best clue.',
  home: 'Something on your own home network, such as a phone, TV, printer or speaker. These messages never go out to the internet.',
  shout: 'Not one computer: a message called out to every device nearby, usually "is anyone there?" to find printers, speakers and TVs.',
};

function addDest(key, title, c) {
  let slot = 0;
  while (slots[slot]) slot++;
  if (slot >= 36) return null;
  const local = c.kind === 'home' || c.kind === 'shout' || c.router;
  const pos = local ? V(-18 + (slot % 5 - 2) * 3, -9 - (slot % 3) * 3.5, (slot % 7 - 3) * 2.5) : slotPos(slot);
  const hue = [...key].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);
  const color = new THREE.Color().setHSL(hue / 360, 0.55, 0.5);
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), mat(color, 0.22));
  mesh.position.copy(pos);
  const d = { key, title, slot, pos, mesh, local, kind: c.kind, apps: new Map(), ips: new Set(), ports: new Set(), names: new Set(),
    bIn: 0, bOut: 0, pIn: 0, pOut: 0, rtt: null, tunneled: c.tunneled, last: performance.now() };
  d.text = label('', -1.9, mesh);
  d.curve = new THREE.QuadraticBezierCurve3();
  d.line = lineOf(new THREE.LineCurve3(EXIT, pos));
  mesh.userData.dest = d;
  clickable.push(mesh);
  scene.add(mesh, d.line);
  slots[slot] = d;
  dests.set(key, d);
  return d;
}

// Lines start at the VPN server / internet hub, or at the router for home devices
// and for traffic that skips the VPN tunnel.
function shape(d) {
  const direct = d.local || (state.vpn && !d.tunneled);
  const from = direct ? ROUTER : EXIT;
  const mid = from.clone().lerp(d.pos, 0.5);
  if (!d.local) mid.y += direct ? 12 : 3;
  d.curve.v0.copy(from); d.curve.v1.copy(mid); d.curve.v2.copy(d.pos);
  d.line.geometry.setFromPoints(d.curve.getPoints(40));
  d.path = direct ? [wire1, d.curve] : [wire1, wire2, d.curve];
}

function removeDest(d) {
  d.text.remove();
  scene.remove(d.mesh, d.line);
  d.mesh.geometry.dispose(); d.line.geometry.dispose();
  clickable.splice(clickable.indexOf(d.mesh), 1);
  slots[d.slot] = null;
  dests.delete(d.key);
  if (selected === d) select(null);
}

// ---------- envelopes ----------
const MAX = 1800;
const envelopes = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, 0.36, 0.12), new THREE.MeshBasicMaterial(), MAX);
envelopes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
envelopes.frustumCulled = false;
envelopes.count = 0;
scene.add(envelopes);
let flying = [], clock = 0;

function send(d, incoming, n) {
  for (let i = 0; i < n && flying.length < MAX; i++) flying.push({
    d, incoming, start: clock + Math.random() * 1.5, dur: 2.2 + Math.random() * 0.8,
    jx: (Math.random() - 0.5) * 0.8, jz: (Math.random() - 0.5) * 0.8,
  });
}

const dummy = new THREE.Object3D();
function moveEnvelopes() {
  flying = flying.filter(e => clock - e.start < e.dur && dests.get(e.d.key) === e.d);
  let n = 0;
  for (const e of flying) {
    if (clock < e.start || (focus && !e.d.apps.has(focus))) continue;
    let t = (clock - e.start) / e.dur;
    if (e.incoming) t = 1 - t;
    const path = e.d.path, lens = path.map(c => c.isLineCurve3 ? c.v1.distanceTo(c.v2) : c.v0.distanceTo(c.v2));
    let left = t * lens.reduce((a, b) => a + b, 0), i = 0;
    while (i < path.length - 1 && left > lens[i]) left -= lens[i++];
    path[i].getPoint(Math.min(1, left / lens[i]), dummy.position);
    const spread = Math.sin(t * Math.PI);
    dummy.position.y += e.jx * spread + (e.incoming ? -0.35 : 0.35);
    dummy.position.z += e.jz * spread;
    dummy.quaternion.copy(camera.quaternion);
    dummy.updateMatrix();
    envelopes.setMatrixAt(n, dummy.matrix);
    envelopes.setColorAt(n, e.incoming ? IN : OUT);
    n++;
  }
  envelopes.count = n;
  envelopes.instanceMatrix.needsUpdate = true;
  if (envelopes.instanceColor) envelopes.instanceColor.needsUpdate = true;
}

// ---------- words ----------
function size(b) {
  if (b < 1000) return `${Math.round(b)} B`;
  if (b < 1e6) return `${(b / 1e3).toFixed(b < 1e4 ? 1 : 0)} KB`;
  if (b < 1e9) return `${(b / 1e6).toFixed(1)} MB`;
  return `${(b / 1e9).toFixed(2)} GB`;
}
function likeWhat(bps) {
  if (bps < 2e3) return 'Very quiet: just little "still there?" notes.';
  if (bps < 5e4) return 'A gentle trickle, about a few pages of text every second.';
  if (bps < 5e5) return 'Busy: roughly a photo or two every second.';
  if (bps < 3e6) return 'A lot: similar to watching video.';
  return 'Flat out: a big download or upload is going on.';
}
const said = new Map();
function note(html) {
  // Don't repeat the same kind of news for half a minute.
  const gist = html.replace(/[\d.]+ [KMG]?B /, '');
  if (performance.now() - (said.get(gist) ?? -Infinity) < 30000) return;
  said.set(gist, performance.now());
  const li = document.createElement('li');
  li.innerHTML = `<time>${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time>${html}`;
  $('feed').prepend(li);
  while ($('feed').children.length > 30) $('feed').lastChild.remove();
}

// ---------- detail card ----------
let selected = null, focus = null;
function select(what) {
  selected = what;
  renderCard();
}
function renderCard() {
  const card = $('card');
  if (!selected) { card.hidden = true; return; }
  let info;
  if (typeof selected === 'function') info = selected();
  else {
    const d = selected;
    const doors = [...d.ports].map(p => DOORS[p] ? DOORS[p][0] : `door number ${p}`);
    const locked = [...d.ports].every(p => DOORS[p]?.[1]);
    info = {
      title: d.title,
      text: d.key === 'router-self' ? 'Your computer talking to the router itself, for example to look up names or stay connected.' : EXPLAIN[d.kind],
      rows: [
        ['Who is talking', [...d.apps.keys()].join(', ')],
        ['Received', d.counted ? `${size(d.bIn)} (${d.pIn.toLocaleString()} envelopes)` : 'Not measured'],
        ['Sent', d.counted ? `${size(d.bOut)} (${d.pOut.toLocaleString()} envelopes)` : 'Not measured'],
        ['Used for', [...new Set(doors)].join('; ')],
        ['Privacy', locked ? '🔒 These kinds of connection are normally locked' : '❔ Cannot confirm it is locked'],
        ...(d.rtt ? [['Reply time', `${Math.round(d.rtt)} ms round trip`]] : []),
        ['Route', d.local ? 'Stays inside your home' : state.vpn ? (d.tunneled ? 'Through the VPN tunnel' : 'Skips the VPN tunnel') : 'Router, then the internet'],
        ['Address', [...d.ips].slice(0, 4).join(', ') + (d.ips.size > 4 ? ` and ${d.ips.size - 4} more` : '')],
        ...(d.names.size ? [['Registered name', [...d.names].slice(0, 2).join(', ')]] : []),
      ],
      foot: 'Totals count from when this page was opened. Company names are a best guess from the address.',
    };
  }
  card.hidden = false;
  card.innerHTML = `<button class="close">✕</button><h2>${esc(info.title)}</h2><p>${esc(info.text)}</p>` +
    (info.rows?.length ? `<dl>${info.rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : '') +
    (info.foot ? `<p class="muted">${esc(info.foot)}</p>` : '');
  if (selected.key) card.innerHTML += '<p><button class="manage">⚙️ Manage these connections</button></p>';
  card.querySelector('.close').onclick = () => select(null);
  const manage = card.querySelector('.manage');
  if (manage) manage.onclick = () => openManage(selected.key);
}

// ---------- manage ----------
// The key arrives in the link printed by the server; keep it out of the address bar.
const fromLink = location.hash.match(/key=([0-9a-f]+)/)?.[1];
if (fromLink) { sessionStorage.setItem('key', fromLink); window.history.replaceState(null, '', location.pathname); }
const key = sessionStorage.getItem('key');
let only = null;

function openManage(planet) {
  only = planet || null;
  $('manage').hidden = false;
  $('manageResult').textContent = '';
  renderManage(true);
}

function renderManage(force) {
  // Don't move buttons around while the pointer is over them.
  if ($('manage').hidden || (!force && $('manageList').matches(':hover'))) return;
  const apps = new Map();
  for (const c of state.conns || []) {
    if (only && titleFor(c).key !== only) continue;
    if (!apps.has(c.app)) apps.set(c.app, []);
    apps.get(c.app).push(c);
  }
  $('manageHelp').textContent = !key ? 'View only. To make changes, open the link shown in your terminal.'
    : state.cutHelp || 'Cut closes one connection. Quit app closes the whole program.';
  const off = key ? '' : 'disabled';
  $('manageList').innerHTML = [...apps].sort(([a], [b]) => a.localeCompare(b)).map(([app, list]) =>
    `<div class="app"><h3>${esc(app)}</h3>${list[0].canQuit ? `<button class="danger" data-act="quit" data-id="${esc(list[0].id)}" ${off}>Quit app</button>` : ''}</div><ul>` +
    list.map(c => `<li><span>${esc(titleFor(c).title)} <small>${esc(DOORS[c.port]?.[0] || `door ${c.port}`)}</small></span>` +
      (c.canCut ? `<button data-act="cut" data-id="${esc(c.id)}" ${off}>Cut</button>` : '') + '</li>').join('') +
    '</ul>').join('') || '<p class="muted">No open connections right now.</p>';
}

function ask(title, text, yes) {
  $('confirmTitle').textContent = title;
  $('confirmText').textContent = text;
  $('confirmYes').textContent = yes;
  $('confirm').returnValue = '';
  $('confirm').showModal();
  return new Promise(resolve => $('confirm').addEventListener('close', () => resolve($('confirm').returnValue === 'yes'), { once: true }));
}
$('confirmYes').onclick = () => $('confirm').close('yes');
$('confirmNo').onclick = () => $('confirm').close();

$('manageList').onclick = async e => {
  const button = e.target.closest('button[data-act]');
  const c = button && state.conns.find(x => x.id === button.dataset.id);
  if (!c) return;
  const quit = button.dataset.act === 'quit';
  const vpn = state.carrier?.app === c.app ? ' This app is your VPN: without it your traffic goes out unprotected.' : '';
  const sure = await ask(quit ? `Quit ${c.app}?` : 'Cut this connection?',
    (quit ? 'Every window of this app will close, and unsaved work may be lost.' : `${c.app} will lose its link to ${titleFor(c).title}. It may reconnect on its own.`) + vpn,
    quit ? 'Quit app' : 'Cut');
  if (!sure) return;
  try {
    const res = await fetch('/action', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Galaxy-Key': key },
      body: JSON.stringify({ action: button.dataset.act, id: c.id }) });
    const { ok, message } = await res.json();
    $('manageResult').textContent = `${ok ? '✅' : '⚠️'} ${message}`;
  } catch { $('manageResult').textContent = '⚠️ Could not reach Network Galaxy.'; }
};
$('manageBtn').onclick = () => $('manage').hidden ? openManage() : ($('manage').hidden = true);
$('manageClose').onclick = () => { $('manage').hidden = true; };

// ---------- live data ----------
// Programs with cryptic names, under names a person would recognise.
const FRIENDLY = {
  mDNSResponder: 'macOS address book (DNS)', apsd: 'macOS notifications', identityservicesd: 'Apple account sign-in',
  rapportd: 'Apple device-to-device', claude: 'Claude', cloudd: 'iCloud', nsurlsessiond: 'macOS background downloads',
  trustd: 'macOS security checks', sharingd: 'AirDrop & sharing',
  chrome: 'Google Chrome', msedge: 'Microsoft Edge', firefox: 'Firefox', svchost: 'Windows background services',
  System: 'Windows itself', OneDrive: 'OneDrive', 'systemd-resolved': 'Linux address book (DNS)',
};
let paused = false, started = false;
const appTotals = new Map();
const history = [];

function update(data) {
  if (data.error) { $('status').textContent = `🔴 ${data.error}`; return; }
  $('note').textContent = data.note || '';
  const now = performance.now();
  if (started && data.vpn !== state.vpn) note(data.vpn ? '🚇 VPN tunnel switched on' : '🚇 VPN tunnel switched off');
  state = data;
  tunnel.visible = data.vpn;
  exit.text.innerHTML = data.vpn ? '🛰 VPN server<small>your go-between</small>' : '🌍 The Internet<small>many roads lead from here</small>';
  $('status').textContent = data.vpn ? '🟢 Live. Your VPN tunnel is on.' : '🟢 Live. No VPN: traffic goes straight out.';

  for (const c of data.conns) {
    c.app = FRIENDLY[c.app] || c.app;
    const { key, title } = titleFor(c);
    const bytes = c.bIn + c.bOut, pkts = c.pIn + c.pOut;
    let d = dests.get(key);
    if (!d) {
      // Only show places that have actually exchanged something.
      if (c.counted && !c.totIn && !c.totOut && !pkts) continue;
      d = addDest(key, title, c);
      if (!d) continue;
      if (started) note(`<b>${esc(c.app)}</b> started talking to <b>${esc(d.title)}</b>`);
    }
    d.apps.set(c.app, now); d.ips.add(c.ip); d.ports.add(c.port);
    if (c.name) d.names.add(c.name);
    d.counted ||= c.counted; d.tunneled = c.tunneled; d.rtt = c.rtt ?? d.rtt;
    d.bIn += c.bIn; d.bOut += c.bOut; d.pIn += c.pIn; d.pOut += c.pOut;
    d.last = now;
    shape(d);
    // One dot can stand for many envelopes, so busy links stay readable.
    if (c.pIn) send(d, true, Math.min(30, Math.ceil(c.pIn ** 0.7)));
    if (c.pOut) send(d, false, Math.min(30, Math.ceil(c.pOut ** 0.7)));
    const a = appTotals.get(c.app) || { total: 0, last: 0 };
    a.total += bytes; a.last = now; appTotals.set(c.app, a);
    if (c.bIn > 1e6) note(`📦 <b>${esc(c.app)}</b> received ${size(c.bIn)} from <b>${esc(d.title)}</b>`);
    if (c.bOut > 1e6) note(`📤 <b>${esc(c.app)}</b> sent ${size(c.bOut)} to <b>${esc(d.title)}</b>`);
  }

  for (const d of dests.values()) {
    if (now - d.last > 20000) { removeDest(d); continue; }
    const s = 0.7 + Math.min(1.4, Math.log10(1 + (d.bIn + d.bOut) / 3000) * 0.45);
    d.mesh.scale.setScalar(s);
    d.text.innerHTML = `${esc(d.title)}<small>${d.counted ? size(d.bIn + d.bOut) : 'size unknown'}</small>`;
  }

  [...dests.values()].filter(d => !focus || d.apps.has(focus))
    .sort((a, b) => (b.bIn + b.bOut) - (a.bIn + a.bOut))
    .forEach((d, i) => { d.rank = i; });

  if (data.secs) {
    const down = data.wire.bIn / data.secs, up = data.wire.bOut / data.secs;
    $('down').textContent = size(down) + '/s';
    $('up').textContent = size(up) + '/s';
    $('downP').textContent = `${Math.round(data.wire.pIn / data.secs).toLocaleString()} envelopes/s`;
    $('upP').textContent = `${Math.round(data.wire.pOut / data.secs).toLocaleString()} envelopes/s`;
    $('meaning').textContent = likeWhat(down + up);
    history.push([down, up]);
    if (history.length > 60) history.shift();
    drawGraph();
  }

  const apps = [...appTotals].sort((a, b) => b[1].total - a[1].total).slice(0, 30);
  $('appList').replaceChildren(...apps.map(([name, a]) => {
    const li = document.createElement('li');
    li.className = name === focus ? 'on' : '';
    li.innerHTML = `<span>${now - a.last < 4000 ? '🟢' : '⚪'} ${esc(name)}</span><span>${size(a.total)}</span>`;
    li.dataset.app = name;
    return li;
  }));
  if (selected && !$('card').matches(':hover')) renderCard();
  renderManage();
  applyFocus();
  started = true;
}

function applyFocus() {
  for (const d of dests.values()) {
    const show = !focus || d.apps.has(focus);
    d.mesh.visible = d.line.visible = show;
  }
}
$('appList').onclick = e => {
  const li = e.target.closest('li');
  if (!li) return;
  focus = focus === li.dataset.app ? null : li.dataset.app;
  for (const x of $('appList').children) x.className = x.dataset.app === focus ? 'on' : '';
  applyFocus();
};

function drawGraph() {
  const c = $('graph').getContext('2d'), w = 280, h = 54;
  c.clearRect(0, 0, w, h);
  const max = Math.max(5000, ...history.flat());
  [['#3fd8ff', 0], ['#ffa53f', 1]].forEach(([color, i]) => {
    c.beginPath(); c.strokeStyle = color; c.lineWidth = 2;
    history.forEach((v, x) => c[x ? 'lineTo' : 'moveTo']((x + 60 - history.length) * w / 59, h - 2 - v[i] / max * (h - 4)));
    c.stroke();
  });
}

const feed = new EventSource('/live');
feed.onmessage = e => { if (!paused && !document.hidden) update(JSON.parse(e.data)); };
feed.onerror = () => { $('status').textContent = '🔴 Lost contact. Is "npm start" still running?'; };

// ---------- controls ----------
const ray = new THREE.Raycaster();
let downAt = null;
const pick = e => {
  ray.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, -e.clientY / innerHeight * 2 + 1), camera);
  return ray.intersectObjects(clickable.filter(o => o.visible), false)[0]?.object;
};
renderer.domElement.addEventListener('pointerdown', e => { downAt = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointerup', e => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
  const hit = pick(e);
  select(hit ? hit.userData.dest || hit.userData.info : null);
});
let hovered = null;
renderer.domElement.addEventListener('pointermove', e => {
  const hit = pick(e);
  hovered = hit?.userData.dest || null;
  renderer.domElement.style.cursor = hit ? 'pointer' : 'grab';
});

let speed = 1;
$('pause').onclick = e => { paused = !paused; e.target.textContent = paused ? '▶ Unfreeze' : '⏸ Freeze'; e.target.classList.toggle('on', paused); };
$('slow').onclick = e => { speed = speed === 1 ? 0.25 : 1; e.target.classList.toggle('on', speed !== 1); };
$('recenter').onclick = home;
$('help').onclick = () => $('intro').showModal();
$('go').onclick = () => { $('intro').close(); localStorage.setItem('seenIntro', '1'); };
if (!localStorage.getItem('seenIntro')) $('intro').showModal();

// Show a planet's name only where it will not cover a busier planet's name.
const at = new THREE.Vector3();
function placeNames() {
  const taken = [];
  const order = [...dests.values()].sort((a, b) => (b === hovered || b === selected) - (a === hovered || a === selected) || (a.rank ?? 99) - (b.rank ?? 99));
  for (const d of order) {
    at.copy(d.pos).project(camera);
    const x = (at.x + 1) / 2 * innerWidth, y = (1 - at.y) / 2 * innerHeight;
    const free = !taken.some(([px, py]) => Math.abs(px - x) < 115 && Math.abs(py - y) < 34);
    d.text.style.visibility = free || d === hovered || d === selected ? '' : 'hidden';
    if (free) taken.push([x, y]);
  }
}

const timer = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(timer.getDelta(), 0.1);
  if (!paused) clock += dt * speed;
  moveEnvelopes();
  placeNames();
  exit.group.children[0].rotation.y += dt * 0.3;
  stars.rotation.y += dt * 0.004;
  controls.update();
  composer.render();
  labels.render(scene, camera);
});
