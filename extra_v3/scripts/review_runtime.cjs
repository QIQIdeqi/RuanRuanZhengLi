// Isolated v3 preview: native HTTP/CDP + headless Chrome. No desktop input.
// Production src/out-web are read only. Runtime changes exist in HTTP responses.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const out = path.resolve(__dirname, '..');
const game = path.resolve(out, '../out-web');
const work = path.join(out, '.work', 'runtime');
const renders = path.join(out, 'renders');
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const names = ['sofa', 'box', 'lamp', 'books', 'truck', 'mover', 'packbox', 'room'];
const scenesOnly = process.argv.includes('--scenes-only');
const reportFile = path.join(out, 'runtime_review.json');
const glbData = new Map();
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const report = {
  started: new Date().toISOString(), viewport: { width: 390, height: 844, deviceScaleFactor: 1 },
  mode: scenesOnly ? 'final static scenes with referenced unchanged-model animation evidence' : 'complete runtime evidence',
  scope: 'Isolated HTTP response patch only; production src/out-web unchanged.',
  previewPatches: [
    'FURN_TOP: red=1.0, yellow=0.5, green=0.608; other furniture heights unchanged.',
    'cargo_roof hidden on instantiated truck; GLB asset remains intact.',
    'Furniture outline_shell generated from existing ordinary mesh geometry, expanded 1.035 about local mesh bounds center; existing glowMat/CULL_FRONT applied.',
    'All cargo outline_shell children hidden; original furniture source geometry is unchanged.',
    'Right crew idle homes moved from cab footprint to [.7,5.6] and [1.6,5.6]; left two homes and original carry path logic unchanged.',
    '__rr gains direct onStackClick access and read-only scene/animation diagnostics. Optional visual-only seven-cargo injection is explicitly marked if used.'
  ],
  productionIntegrationPending: ['Apply approved height table and truck roof visibility in production source.', 'Implement approved top-item outline generation and hide every cargo outline in production source.', 'Adapt truckHome right crew idle positions to [.7,5.6] and [1.6,5.6] for v3 side cab; left two homes unchanged.'],
  assets: {}, checks: [], scenes: [], httpErrors: [], browserErrors: [], logs: []
};
report.visualReview = { status: 'Requires inspection of captured images', automationScope: 'Numeric scene, animation, resource and error checks only; no claim of final visual acceptance.' };
let server, child, ws, send, current = null;
function check(name, ok, evidence) {
  report.checks.push({ name, ok: Boolean(ok), evidence });
}
function replaceOne(source, old, replacement, label) {
  if (source.split(old).length !== 2) throw Error(`Preview patch anchor mismatch: ${label}`);
  return source.replace(old, replacement);
}
function patchBundle(source) {
  source = replaceOne(source,
    'FURN_TOP = { 红: 0.86, 黄: 0.7, 蓝: 0.9, 绿: 0.62',
    'FURN_TOP = { 红: 1, 黄: 0.5, 蓝: 0.9, 绿: 0.608', 'heights');
  source = replaceOne(source, 'const t = GLB_SCENE.truck.create();',
    'const t = GLB_SCENE.truck.create();\n      const v3Roof = findNode(t, "cargo_roof"); if (!v3Roof) throw Error("v3 truck missing cargo_roof"); v3Roof.active = false;', 'roof');
  source = replaceOne(source, 'const spots = [[-x, 3.3], [-x, 4.15], [x, 3.3], [x, 4.15]];',
    'const spots = [[-x, 3.3], [-x, 4.15], [0.7, 5.6], [1.6, 5.6]];', 'right crew idle layout');
  source = replaceOne(source, 'const s = GLB_FURN[color].create();\n      walk(s);', `const s = GLB_FURN[color].create();
      s.__v3Glb = true;
      const originals = [];
      const collect = n => {
        if (n.name === "outline_shell") return;
        const mf = n.getComponent(Laya.MeshFilter);
        if (n.getComponent(Laya.MeshRenderer) && mf && mf.sharedMesh) originals.push(n);
        for (let i = 0; i < n.numChildren; i++) collect(n.getChildAt(i));
      };
      collect(s);
      // Collect first: new siblings never become inputs to this loop.
      for (const n of originals) {
        const mesh = n.getComponent(Laya.MeshFilter).sharedMesh;
        const shell = new Laya.MeshSprite3D(mesh, "outline_shell");
        shell.name = "outline_shell";
        const matrix = n.transform.localMatrix.clone(), e = matrix.elements, c = mesh.bounds.getCenter(), grow = 0.035;
        e[12] -= grow * (e[0] * c.x + e[4] * c.y + e[8] * c.z);
        e[13] -= grow * (e[1] * c.x + e[5] * c.y + e[9] * c.z);
        e[14] -= grow * (e[2] * c.x + e[6] * c.y + e[10] * c.z);
        for (const i of [0, 1, 2, 4, 5, 6, 8, 9, 10]) e[i] *= 1 + grow;
        shell.transform.localMatrix = matrix;
        shell.__v3FreeTop = freeTop;
        n.parent.addChild(shell);
      }
      walk(s);`, 'outline shells');
  source = replaceOne(source, `if (cargo2) {
        const o = findNode(root, "outline_shell");
        if (o) o.active = false;
      }`, `if (cargo2) {
        const hide = n => { if (n.name === "outline_shell") { n.active = false; n.__v3FreeTop = false; } for (let i = 0; i < n.numChildren; i++) hide(n.getChildAt(i)); };
        hide(root);
      }`, 'cargo outlines');
  return replaceOne(source, 'globalThis.__rr = {', `${browserHooks.toString().replace(/^function browserHooks\(\) \{/, '').replace(/\}\s*$/, '')}
    globalThis.__rr = {
      pick: (si, bi) => { onStackClick(si, bi == null ? state.stacks[si].length - 1 : bi); return JSON.parse(JSON.stringify(state)); },
      inspect: v3Inspect,
      outlines: enabled => { v3Tree(roomRoot, n => { if (n.name === "outline_shell") n.active = enabled && !!n.__v3FreeTop; }); },
      fillSevenVisualOnly: () => {
        if (crewBusyAny()) throw Error("Wait for crew before visual injection");
        cargo.forEach(e => { if (e.mesh && !e.mesh.destroyed) e.mesh.destroy(); }); cargo = [];
        const colors = ["红", "黄", "蓝", "绿", "红", "黄", "蓝"];
        state.car = colors.slice(); state.slotCount = 7; state.status = "playing";
        colors.forEach((c, i) => { const e = { c, mesh: null, pack: 0 }; cargo.push(e); mountCargo(e, i); });
        renderUI(); return { injected: true, reason: "visual only, bypasses match/failure rules", state: JSON.parse(JSON.stringify(state)) };
      },`, 'review hooks');
}
// Inserted in startGreybox closure, where the original scene/state already live.
function browserHooks() {
  function v3Tree(n, visit) { visit(n); for (let i = 0; i < n.numChildren; i++) v3Tree(n.getChildAt(i), visit); }
  function v3Vec(v) { return [v.x, v.y, v.z]; }
  function v3Shells(root) {
    const result = [];
    v3Tree(root, n => { if (n.name === 'outline_shell') { const mr = n.getComponent(Laya.MeshRenderer); result.push({ active: n.active, freeTop: !!n.__v3FreeTop, cull: mr && mr.sharedMaterial.cull, scale: v3Vec(n.transform.localScale) }); } });
    return result;
  }
  function v3Bounds(root) {
    let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity], count = 0;
    v3Tree(root, n => {
      if (n.name === 'outline_shell') return;
      const mr = n.getComponent(Laya.MeshRenderer);
      if (!mr || !n.getComponent(Laya.MeshFilter)) return;
      const a = v3Vec(mr.bounds.getMin()), b = v3Vec(mr.bounds.getMax());
      for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], a[i]); max[i] = Math.max(max[i], b[i]); }
      count++;
    });
    return count ? { min, max, renderers: count } : null;
  }
  function v3Inspect() {
    const stacks = stackMeshes.map((st, si) => st.map((m, bi) => {
      let glb = null; for (let i = 0; i < m.numChildren; i++) if (m.getChildAt(i).__v3Glb) glb = m.getChildAt(i);
      return { si, bi, color: state.stacks[si][bi], top: bi === st.length - 1, position: v3Vec(m.transform.position), scale: v3Vec(m.transform.localScale), bounds: glb && v3Bounds(glb), shells: v3Shells(m) };
    }));
    return {
      state: JSON.parse(JSON.stringify(state)), items: globalThis.__rr.items(), stage: [W(), H()], level: levelIndex + 1,
      camera: { view: globalThis.__rr.cam(), position: v3Vec(camera.transform.position), rotation: v3Vec(camera.transform.rotationEuler) },
      heights: FURN_TOP, stacks,
      slots: truckSlots.map((sl, i) => { const p = v3Vec(sl.transform.position), expected = v3Vec(bayWorldPos(i)); return { i, position: p, expected, error: p.map((x, j) => x - expected[j]) }; }),
      roof: (() => { const n = findNode(truckRoot, 'cargo_roof'); return n && { present: true, active: n.active }; })(),
      cargo: cargo.map((e, i) => { const m = e.mesh, expected = v3Vec(bayWorldPos(i)); return { i, color: e.c, pack: e.pack, landed: !!m, parent: m && m.parent.name, position: m && v3Vec(m.transform.position), expected, error: m && v3Vec(m.transform.position).map((x, j) => x - expected[j]), shells: m ? v3Shells(m) : [] }; }),
      crew: rigs.map((r, i) => {
        const nodes = []; v3Tree(crewRoot.getChildAt(i), n => { if (n.name !== 'outline_shell') nodes.push({ name: n.name, p: v3Vec(n.transform.localPosition), q: [n.transform.localRotation.x, n.transform.localRotation.y, n.transform.localRotation.z, n.transform.localRotation.w] }); });
        const sp = v3Vec(r.sock.transform.position), held = [];
        for (let j = 0; j < r.sock.numChildren; j++) { const n = r.sock.getChildAt(j), p = v3Vec(n.transform.position); held.push({ name: n.name, position: p, socketError: p.map((x, k) => x - sp[k]) }); }
        return { i, busy: crewBusyFlags[i], clip: r.clip, carrying: r.carrying, position: v3Vec(crewRoot.getChildAt(i).transform.position), home: v3Vec(truckHome(i)), socket: sp, held, nodes, clips: ['idle', 'walk', 'carry_walk', 'lift', 'drop'].map(name => { const a = r.an.getControllerLayer().getAnimatorState(name); return { name, exists: !!a, duration: a && a.clip.duration(), looping: a && a.clip.islooping }; }) };
      })
    };
  }
}
async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
async function screenshot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const file = path.join(renders, name + '.png');
  fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
  return path.relative(out, file).replaceAll('\\', '/');
}
async function navigate(label, query) {
  current = { label, query, errors: [], logs: [], snapshots: [], screenshots: [] };
  report.scenes.push(current);
  await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/?${query}` });
  for (let i = 0; i < 120; i++) {
    await delay(250);
    const ready = await evaluate('!!globalThis.__rr && !!globalThis.__rr.inspect && __rr.inspect().crew.length === 4');
    if (ready) { await delay(500); return current; }
    if (current.errors.length) throw Error('Game boot failed: ' + current.errors.join('\n'));
  }
  throw Error('Game boot timed out: ' + label);
}
async function snapshot(label) {
  const state = await evaluate('__rr.inspect()');
  current.snapshots.push({ label, state });
  return state;
}
function maxError(entries) {
  return Math.max(0, ...entries.flatMap(e => e.error || []).map(Math.abs));
}
function checkScene(s, label) {
  check(label + ': preview furniture heights applied', s.heights['红'] === 1 && s.heights['黄'] === 0.5 && s.heights['绿'] === 0.608, s.heights);
  check(label + ': seven slot nodes align', s.slots.length === 7 && maxError(s.slots) <= 0.01, { slots: s.slots.length, maxError: maxError(s.slots) });
  check(label + ': cargo roof hidden', s.roof?.present && !s.roof.active, s.roof);
  check(label + ': five animation states retained', s.crew.length === 4 && s.crew.every(r => r.clips.every(c => c.exists && c.duration > 0)), s.crew.map(r => ({ i: r.i, clips: r.clips })));
  check(label + ': lift and drop remain non-looping', s.crew.every(r => r.clips.filter(c => c.name === 'lift' || c.name === 'drop').every(c => c.looping === false)), s.crew.map(r => r.clips));
  const items = s.stacks.flat();
  check(label + ': top shells visible, buried shells hidden', items.every(i => i.shells.length > 0 && i.shells.every(sh => sh.active === i.top)), items.map(i => ({ si: i.si, bi: i.bi, top: i.top, shells: i.shells })));
  check(label + ': every source furniture has measured bounds', items.every(i => i.bounds !== null), items.filter(i => !i.bounds));
  const gaps = s.stacks.flatMap(st => st.slice(1).map((item, j) => item.bounds && st[j].bounds ? { si: item.si, lower: j, upper: j + 1, gap: item.bounds.min[1] - st[j].bounds.max[1] } : null).filter(Boolean));
  check(label + ': stacked source bounds do not overlap', gaps.every(g => g.gap >= -0.012), gaps);
}
// Find a legal seven-item car without allowing a triple to auto-pack first.
function sevenPath(stacks, car = [], sequence = []) {
  if (car.length === 7) return sequence;
  for (let i = 0; i < stacks.length; i++) {
    const c = stacks[i].at(-1);
    if (!c || car.filter(x => x === c).length === 2) continue;
    const next = stacks.map(s => s.slice()); next[i].pop();
    const found = sevenPath(next, car.concat(c), sequence.concat(i));
    if (found) return found;
  }
  return null;
}
async function main() {
  fs.mkdirSync(work, { recursive: true }); fs.mkdirSync(renders, { recursive: true });
  for (const n of names) { const f = path.join(out, n + '.glb'), data = fs.readFileSync(f); glbData.set(n, data); report.assets[n] = { file: path.relative(out, f), bytes: data.length, sha256: crypto.createHash('sha256').update(data).digest('hex') }; }
  if (scenesOnly) {
    const animationFile = path.join(out, 'runtime_animation_review.json');
    if (fs.existsSync(reportFile)) {
      const previous = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
      if (previous.mode === 'complete runtime evidence') fs.copyFileSync(reportFile, animationFile);
    }
    const previous = JSON.parse(fs.readFileSync(animationFile, 'utf8'));
    const comparison = names.map(name => ({ name, animationEvidenceSha256: previous.assets[name].sha256, currentSha256: report.assets[name].sha256, unchanged: previous.assets[name].sha256 === report.assets[name].sha256 }));
    report.animationEvidence = {
      file: 'runtime_animation_review.json', capturedAt: previous.started,
      automatedChecksPassed: previous.automatedChecksPassed,
      checkCount: previous.checks.length,
      explanation: 'Previous full action/cargo run remains evidence for unchanged mover, truck and other runtime assets. Only lamp geometry may differ; final lamp appearance is verified by this static run. Previous report retains its own full asset hashes.',
      assetComparison: comparison
    };
    check('referenced animation evidence matches unchanged runtime models', previous.automatedChecksPassed === true && comparison.filter(a => a.name !== 'lamp').every(a => a.unchanged), report.animationEvidence);
  }
  const bundle = patchBundle(fs.readFileSync(path.join(game, 'js/bundle.js'), 'utf8'));
  new (require('node:vm').Script)(bundle, { filename: 'v3-http-response-bundle.js' });
  server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const asset = /^\/res\/([^/]+)\.glb$/.exec(url.pathname);
    const file = asset && names.includes(asset[1]) ? path.join(out, asset[1] + '.glb') : path.resolve(game, '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(game + path.sep) && !file.startsWith(out + path.sep)) { res.writeHead(403).end(); return; }
    try {
      // Freeze assets per run so a concurrent exporter cannot mix GLB revisions.
      const data = url.pathname === '/js/bundle.js' ? bundle : asset && glbData.has(asset[1]) ? glbData.get(asset[1]) : fs.readFileSync(file);
      res.setHeader('Content-Type', ({ '.js': 'application/javascript', '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.glb': 'model/gltf-binary', '.png': 'image/png' })[path.extname(file)] || 'application/octet-stream');
      res.setHeader('Cache-Control', 'no-store'); res.end(data);
    } catch (e) { if (url.pathname !== '/favicon.ico') report.httpErrors.push({ url: url.pathname, error: String(e) }); res.writeHead(404).end(String(e)); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const endpoint = await new Promise((resolve, reject) => {
    child = spawn(chrome, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${path.join(work, 'profile')}`, `--disk-cache-dir=${path.join(work, 'cache')}`, `--crash-dumps-dir=${path.join(work, 'crashes')}`, '--disable-breakpad', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--window-size=390,844', 'about:blank'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, TEMP: work, TMP: work } });
    child.once('error', reject); let buffer = '';
    child.stderr.on('data', d => { buffer += d; const m = buffer.match(/DevTools listening on (ws:\/\/[^\s]+)/); if (m) resolve(m[1]); });
    child.once('exit', code => reject(Error('Chrome exited before debugger connection: ' + code)));
  });
  const u = new URL(endpoint);
  const target = await (await fetch(`http://${u.host}/json/new?about:blank`, { method: 'PUT' })).json();
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  let id = 0; const waiting = new Map();
  ws.addEventListener('message', e => {
    const msg = JSON.parse(e.data);
    if (msg.id) { const p = waiting.get(msg.id); if (!p) return; waiting.delete(msg.id); clearTimeout(p.timer); msg.error ? p.reject(Error(JSON.stringify(msg.error))) : p.resolve(msg.result); }
    if (msg.method === 'Runtime.consoleAPICalled') { const text = msg.params.args.map(a => a.value ?? a.description ?? '').join(' '); report.logs.push(text); current?.logs.push(text); if (msg.params.type === 'error') { report.browserErrors.push(text); current?.errors.push(text); } }
    if (msg.method === 'Runtime.exceptionThrown') { const text = msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text; report.browserErrors.push(text); current?.errors.push(text); }
  });
  send = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; const timer = setTimeout(() => { waiting.delete(n); reject(Error('CDP timeout: ' + method)); }, 20000); waiting.set(n, { resolve, reject, timer }); ws.send(JSON.stringify({ id: n, method, params })); });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  for (const lv of [1, 4, 9]) {
    await navigate('level' + lv, 'lv=' + lv);
    const s = await snapshot('initial actual gameplay camera'); checkScene(s, 'level' + lv);
    current.screenshots.push(await screenshot('laya_level' + lv + '_actual_highlight'));
    if (lv === 4) {
      if (scenesOnly) { fs.copyFileSync(path.join(renders, 'laya_level4_actual_highlight.png'), path.join(renders, 'laya_truck_empty.png')); current.screenshots.push('renders/laya_truck_empty.png'); }
      await evaluate('__rr.outlines(false)'); current.screenshots.push(await screenshot('laya_level4_without_outline')); await evaluate('__rr.outlines(true)');
    }
    console.log('V3_SCENE_CAPTURED', lv);
  }
  if (!scenesOnly) {
  await navigate('mover_action', 'lv=4&slow=4');
  await evaluate('__rr.pick(0)');
  const beats = new Map(), samples = [];
  for (let i = 0; i < 240; i++) {
    const s = await evaluate('__rr.inspect()'); samples.push(s.crew[0]);
    const r = s.crew[0], beat = r.clip === 'lift' && !r.carrying ? 'grab_lift' : r.carrying && r.held.length ? 'hung_at_hand' : r.clip === 'drop' ? 'drop' : s.cargo[0]?.landed ? 'landed' : null;
    if (beat && !beats.has(beat)) { beats.set(beat, s); current.screenshots.push(await screenshot('laya_mover_' + beat)); }
    if (s.cargo[0]?.landed && !s.crew.some(x => x.busy)) break;
    await delay(75);
  }
  current.snapshots.push(...[...beats].map(([label, state]) => ({ label, state })));
  current.animationSamples = samples;
  const observedClips = [...new Set(samples.map(s => s.clip))];
  check('all five mover clips actually play', ['idle', 'walk', 'carry_walk', 'lift', 'drop'].every(c => observedClips.includes(c)), observedClips);
  check('mover grab / hand / drop / landed observed', ['grab_lift', 'hung_at_hand', 'drop', 'landed'].every(x => beats.has(x)), [...beats.keys()]);
  const held = [...beats.values()].flatMap(s => s.crew.flatMap(r => r.held));
  check('held furniture follows hand_socket origin', held.length > 0 && held.every(h => Math.max(...h.socketError.map(Math.abs)) <= 0.001), held);
  const animatedJoints = ['pelvis', 'spine', 'head', 'upperarm.L', 'forearm.L', 'upperarm.R', 'forearm.R', 'thigh.L', 'thigh.R'];
  const jointChanges = animatedJoints.map(name => ({ name, distinctLocalTransforms: new Set(samples.map(s => JSON.stringify(s.nodes.find(n => n.name === name)))).size }));
  check('mover animation changes joint local transforms', jointChanges.filter(j => j.distinctLocalTransforms > 3).length >= 2, { samples: samples.length, joints: jointChanges });
  await navigate('crew4_sidecab_layout', 'lv=4&slow=4');
  const beforeCrew = await snapshot('four crew at v3 idle homes');
  await evaluate('for (let i = 0; i < 4; i++) __rr.pick(i)');
  const assigned = await snapshot('four original top clicks dispatched');
  check('all four crew dispatched without input emulation', assigned.crew.every(r => r.busy), assigned.crew.map(r => ({ i: r.i, busy: r.busy })));
  const rightSamples = [];
  let returned = null;
  for (let i = 0; i < 240; i++) {
    const s = await evaluate('__rr.inspect()'); rightSamples.push(s.crew.slice(2));
    if (!s.crew.some(r => r.busy) && s.cargo.length === 4 && s.cargo.every(c => c.landed)) { returned = s; break; }
    await delay(75);
  }
  current.rightCrewSamples = rightSamples;
  for (const idx of [0, 1]) {
    const observations = rightSamples.map(s => s[idx]), clips = [...new Set(observations.map(r => r.clip))];
    check('right crew ' + (idx + 2) + ' uses original five-clip carry path', ['idle', 'walk', 'carry_walk', 'lift', 'drop'].every(c => clips.includes(c)) && observations.some(r => r.held.length > 0), { clips, heldObserved: observations.some(r => r.held.length > 0) });
  }
  check('four crew return to v3 homes after delivery', !!returned && returned.crew.every(r => r.position.every((v, j) => Math.abs(v - r.home[j]) < 0.01)), returned && returned.crew.map(r => ({ i: r.i, position: r.position, home: r.home })));
  check('right idle layout adapted, left homes preserved', beforeCrew.crew[2].home[0] === 0.7 && beforeCrew.crew[2].home[2] === 5.6 && beforeCrew.crew[3].home[0] === 1.6 && beforeCrew.crew[3].home[2] === 5.6 && beforeCrew.crew[0].home[2] === 3.3 && beforeCrew.crew[1].home[2] === 4.15, beforeCrew.crew.map(r => r.home));
  if (returned) { current.snapshots.push({ label: 'all four delivered and returned', state: returned }); current.screenshots.push(await screenshot('laya_crew4_returned')); }
  await navigate('truck_empty_full_same_camera', 'lv=4');
  const empty = await snapshot('empty truck, natural level4'); current.screenshots.push(await screenshot('laya_truck_empty'));
  const sequence = sevenPath(empty.state.stacks);
  current.fillMode = sequence ? { type: 'natural gameplay', directHook: '__rr.pick -> existing onStackClick', sequence } : { type: 'debug visual injection', reason: 'No legal seven-item path without triple packing' };
  if (sequence) {
    for (const si of sequence) {
      await evaluate(`__rr.pick(${si})`);
      let settled = false;
      for (let j = 0; j < 160; j++) { const s = await evaluate('__rr.inspect()'); if (!s.crew.some(r => r.busy) && s.cargo.every(e => e.landed)) { settled = true; break; } await delay(75); }
      if (!settled) throw Error('Carry did not settle during seven-item load');
    }
  } else current.injection = await evaluate('__rr.fillSevenVisualOnly()');
  const full = await snapshot('seven landed cargo'); current.screenshots.push(await screenshot('laya_truck_full7'));
  check('empty/full camera identical', JSON.stringify(empty.camera) === JSON.stringify(full.camera), { empty: empty.camera, full: full.camera });
  check('all seven cargo land at their slots', full.cargo.length === 7 && full.cargo.every(c => c.landed) && maxError(full.cargo) <= 0.01, { count: full.cargo.length, maxError: maxError(full.cargo), cargo: full.cargo });
  check('cargo outlines all hidden', full.cargo.every(c => c.shells.length && c.shells.every(sh => !sh.active)), full.cargo.map(c => ({ i: c.i, shells: c.shells })));
  }
  check('no browser exceptions or console errors', report.browserErrors.length === 0, report.browserErrors);
  check('all required HTTP assets served', report.httpErrors.length === 0, report.httpErrors);
  report.finished = new Date().toISOString(); report.automatedChecksPassed = report.checks.every(c => c.ok);
  if (!report.automatedChecksPassed) throw Error('Runtime review has failed assertions; inspect runtime_review.json');
  console.log('V3_RUNTIME_EVIDENCE_CAPTURED', JSON.stringify({ scenes: report.scenes.length, checks: report.checks.length, automatedChecksPassed: report.automatedChecksPassed, screenshots: report.scenes.flatMap(s => s.screenshots).length }));
}
main().catch(e => { report.failure = e.stack || String(e); report.automatedChecksPassed = false; console.error(e); process.exitCode = 1; }).finally(async () => {
  if (ws && send && ws.readyState === WebSocket.OPEN) { try { await send('Browser.close'); } catch (_) {} }
  if (ws) ws.close(); if (child && child.exitCode === null) child.kill(); if (server) server.close();
  fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(reportFile, JSON.stringify(report, null, 2));
  // Own disposable profile only. Resolve and verify before any recursive removal.
  const disposable = path.resolve(work); const boundary = path.resolve(out, '.work') + path.sep;
  if (!disposable.startsWith(boundary) || path.basename(disposable) !== 'runtime') throw Error('Refusing unsafe temporary directory cleanup');
  for (let i = 0; i < 15; i++) { try { fs.rmSync(disposable, { recursive: true, force: true }); report.tempCleanup = 'removed ' + disposable; break; } catch (e) { report.tempCleanup = String(e); await delay(200); } }
  fs.writeFileSync(reportFile, JSON.stringify(report, null, 2));
});
