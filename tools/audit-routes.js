const fs = require('fs');
const path = require('path');

const CLIENT = path.resolve(__dirname, '..', 'client', 'src');
const SERVER = path.resolve(__dirname, '..', 'server', 'src');

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(jsx?|js)$/.test(e.name)) out.push(p);
  }
  return out;
}

// ---- server routes ----
const indexJs = fs.readFileSync(path.join(SERVER, 'index.js'), 'utf8');
const mounts = {};
for (const m of indexJs.matchAll(/app\.use\('(\/[^']*)',\s*(\w+)\s*\)/g)) {
  if (/\w+Routes?$/.test(m[2])) mounts[m[2]] = m[1];
}
const serverRoutes = new Set(); // METHOD /full/path
for (const [varName, base] of Object.entries(mounts)) {
  const file = path.join(SERVER, 'routes', varName.replace(/Routes$/, '').toLowerCase() + '.js');
  if (!fs.existsSync(file)) { console.log('!! missing file for', varName, file); continue; }
  const src = fs.readFileSync(file, 'utf8');
  for (const m of src.matchAll(/router\.(get|post|put|patch|delete)\s*\(\s*'([^']*)'/g)) {
    serverRoutes.add(`${m[1].toUpperCase()} ${base}${m[2] === '/' ? '' : m[2]}`);
  }
}
for (const s of [...serverRoutes].sort()) console.log('SRV', s);
console.log('server endpoints:', serverRoutes.size);

// ---- client calls ----
const calls = new Map(); // raw template -> [file,line]
for (const f of walk(CLIENT)) {
  const src = fs.readFileSync(f, 'utf8');
  const lines = src.split('\n');
  lines.forEach((line, i) => {
    const re = /api\.(get|post|put|patch|delete)\s*\(\s*[`'"]([^`'"]*)[`'"]/g;
    let m;
    while ((m = re.exec(line))) {
      calls.set(m[1].toUpperCase() + ' ' + m[2], (calls.get(m[1].toUpperCase() + ' ' + m[2]) || []).concat(`${path.relative(CLIENT, f)}:${i + 1}`));
    }
  });
}

// Collapse every parameter name to a single ':' so that client `${id}` and
// server ':examId' compare equal, then compare path shapes exactly.
// Client paths are relative to the axios baseURL, which already ends in /api.
function shape(t, isClient) {
  let p = String(t).replace(/\$\{[^}]*\}/g, ':').replace(/\?.*$/, '');
  const segs = p.split('/').filter(Boolean)
    .map(seg => (seg.startsWith(':') ? ':' : seg));
  if (isClient && segs[0] !== 'api') segs.unshift('api');
  return '/' + segs.join('/');
}
const serverShapes = new Map();
for (const r of serverRoutes) {
  const [m, p] = r.split(' ');
  const s = shape(p, false);
  if (!serverShapes.has(s)) serverShapes.set(s, []);
  serverShapes.get(s).push(r);
}

console.log('\n=== CLIENT CALLS WITH NO MATCHING SERVER SHAPE ===');
let bad = 0;
for (const [call, where] of [...calls.entries()].sort()) {
  const [method, raw] = call.split(' ');
  if (raw.includes('${endpoint}') || /^\$\{/.test(raw)) continue; // resolved at runtime
  const s = shape(raw, true);
  if (serverShapes.has(s)) continue;
  bad++;
  console.log(`  ${method} ${raw}`);
  console.log(`     at ${where.slice(0, 3).join(', ')}${where.length > 3 ? ` (+${where.length - 3})` : ''}`);
}
console.log(`\ntotal unmatched client calls: ${bad}`);

// Reverse: server endpoints nobody calls.
console.log('\n=== SERVER ENDPOINTS NEVER CALLED BY THE CLIENT ===');
const calledShapes = new Set([...calls.keys()].map(c => c.split(' ')[1]).map(t => shape(t, true)));
for (const s of [...serverShapes.keys()].sort()) {
  if (!calledShapes.has(s)) console.log('  ' + serverShapes.get(s).join('  |  '));
}

