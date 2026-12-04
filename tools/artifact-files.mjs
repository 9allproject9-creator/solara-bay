// Lists what the claude.ai artifact has to be published with: the built page (dist/index.html) and every asset file
// the game loads at run time (docs/assets/**: people, cars, props, loading-screen art), as the { as, path } entries
// the artifact publish call takes. The artifact frame's content security policy only allows fetches and images from
// the artifact's own origin (connect-src / img-src 'self'), so the GitHub Pages fallback in the loaders is blocked
// there: without these files beside the page the game falls back to its procedural people, cars and props.
// The artifact host serves only web file types, not .glb / .bin, so each of those is written as base64 text to
// dist/packed/<path>.b64.txt and listed under that name; the game reads that copy where the file itself isn't there
// (src/core/fetchasset.js).
// Each file is checked to be what its extension says (magic bytes / JSON), and the totals against the publish limits.
// Usage: npm run build && node tools/artifact-files.mjs > <somewhere>/files.json
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve, relative, extname, dirname } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const list = [{ as: 'index.html', path: join(root, 'dist', 'index.html') }];
const walk = (dir) => {
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else list.push({ as: relative(join(root, 'docs'), p).split('\\').join('/'), path: p });
  }
};
walk(join(root, 'docs', 'assets'));

const MAGIC = {
  '.glb': (b) => b.toString('latin1', 0, 4) === 'glTF',
  // (car meshes start 'SBC1'; the motion clip data is raw quantized rotations, described by clips.json)
  '.bin': (b, as) => (as.startsWith('assets/cars/') ? b.toString('latin1', 0, 4) === 'SBC1' : b.length > 0),
  '.webp': (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
  '.jpg': (b) => b[0] === 0xff && b[1] === 0xd8,
  '.json': (b) => { JSON.parse(b.toString('utf8')); return true; },
  // (the artifact page is built as a fragment - <title>, <style>, <script> - that the host wraps in its own document)
  '.md': () => true, '.txt': () => true, '.html': (b) => b.toString('utf8', 0, 1) === '<',
};
const PACK = new Set(['.glb', '.bin']);
const out = [];
let total = 0;
const bad = [];
for (const f of list) {
  const b = readFileSync(f.path), ext = extname(f.path).toLowerCase();
  const ok = MAGIC[ext];
  try { if (!ok || !ok(b, f.as)) bad.push(f.as); } catch (e) { bad.push(f.as + ' (' + e.message + ')'); }
  let entry = f, size = b.length;
  if (PACK.has(ext)) {
    const p = join(root, 'dist', 'packed', f.as + '.b64.txt');
    mkdirSync(dirname(p), { recursive: true });
    const txt = b.toString('base64');
    if (!Buffer.from(txt, 'base64').equals(b)) bad.push(f.as + ' (base64 round trip)');
    writeFileSync(p, txt);
    entry = { as: f.as + '.b64.txt', path: p };
    size = txt.length;
  }
  total += size;
  if (size > 32 * 1024 * 1024) bad.push(entry.as + ' (over 32 MiB)');
  out.push(entry);
}
if (out.length > 256) bad.push(`${out.length} files (over 256 in one publish)`);
if (total > 64 * 1024 * 1024) bad.push(`${total} bytes (over 64 MiB in one publish)`);
if (bad.length) { console.error('not publishable:\n  ' + bad.join('\n  ')); process.exit(1); }
console.error(`${out.length} files, ${(total / 1048576).toFixed(1)} MiB (${out.filter((f) => f.as.endsWith('.b64.txt')).length} as base64 text)`);
console.log(JSON.stringify(out));
