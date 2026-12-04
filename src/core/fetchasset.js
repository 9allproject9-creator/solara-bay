// Fetching the game's binary asset files (.glb models, .bin car meshes and motion clips) as an ArrayBuffer.
// The claude.ai artifact can't carry .glb / .bin files (its host serves only web file types), and its frame may only
// fetch from its own origin, so there each of those files is published beside the page as base64 text named
// <file>.b64.txt (tools/artifact-files.mjs). Where the file itself isn't next to the page, that copy is tried
// before giving up on this place; callers then move on to their next place (the GitHub Pages copy).
export async function fetchBinary(url) {
  const r = await fetch(url);
  if (r.ok && !/text\/html/.test(r.headers.get('content-type') || '')) return r.arrayBuffer();
  if (/^[a-z]+:/i.test(url)) throw new Error(r.status + ' ' + url); // (only next to the page, never on another site)
  const t = await fetch(url + '.b64.txt');
  if (!t.ok) throw new Error(r.status + ' ' + url);
  return fromBase64(await t.text());
}

export function fromBase64(s) {
  s = s.trim();
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s).buffer;
  const bin = atob(s), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}
