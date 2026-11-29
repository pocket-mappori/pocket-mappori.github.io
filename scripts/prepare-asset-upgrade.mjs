import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";

// node scripts/prepare-asset-upgrade.mjs docs/play/assets/<previous> docs/play/assets/<next>
const [previous, next] = process.argv.slice(2);
const basename = (name) => name.replace(/-[\w-]{8}\.(js|css)$/, ".$1");
const files = (folder) => readdirSync(folder).filter(name => /-[\w-]{8}\.(js|css)$/.test(name));
const oldFiles = files(previous);
const manifest = {};
const block = 64;
function delta(old, current) {
  const locations = new Map();
  const key = (buf, at) => buf.readUInt32LE(at) * 257 + buf.readUInt32LE(at + 4);
  for (let i = 0; i + block <= old.length; i += block) {
    const hash = key(old, i);
    if (!locations.has(hash)) locations.set(hash, []);
    const candidates = locations.get(hash);
    if (candidates.length < 6) candidates.push(i);
  }
  const parts = [];
  let literal = 0, i = 0;
  while (i + block <= current.length) {
    let longest = 0, offset = 0;
    for (const start of locations.get(key(current, i)) ?? []) {
      if (!old.subarray(start, start + block).equals(current.subarray(i, i + block))) continue;
      let n = block;
      while (i + n < current.length && start + n < old.length && old[start + n] === current[i + n]) n++;
      if (n > longest) { longest = n; offset = start; }
    }
    if (!longest) { i++; continue; }
    while (i > literal && offset > 0 && current[i - 1] === old[offset - 1]) { i--; offset--; longest++; }
    if (i > literal) parts.push(current.subarray(literal, i).toString("base64"));
    parts.push([offset, longest]);
    i += longest;
    literal = i;
  }
  if (literal < current.length) parts.push(current.subarray(literal).toString("base64"));
  const rebuilt = Buffer.concat(parts.map(p => typeof p === "string" ? Buffer.from(p, "base64") : old.subarray(p[0],p[0]+p[1])));
  if (!rebuilt.equals(current)) throw Error("Upgrade did not reconstruct source");
  return Buffer.from(JSON.stringify(parts));
}
for (const name of files(next)) {
  const candidates = oldFiles.filter(f => basename(f) === basename(name));
  const source = candidates.includes(name) ? name : candidates.length === 1 ? candidates[0] : undefined;
  if (!source) continue;
  const current = readFileSync(join(next,name)), old = readFileSync(join(previous,source));
  const sha256 = createHash("sha256").update(current).digest("hex");
  const row = {source, size:current.length, sha256};
  if (!old.equals(current)) {
    if (current.length < 32000) continue;
    const patch = delta(old, current);
    if (gzipSync(patch).length >= gzipSync(current).length * 0.68) continue;
    mkdirSync(join(next,"updates"), {recursive:true});
    row.patch = "updates/" + name + ".json";
    writeFileSync(join(next,row.patch),patch);
    console.log(name, "gzip full / patch", gzipSync(current).length, gzipSync(patch).length);
  }
  manifest[name] = row;
}
writeFileSync(join(next,"upgrade-map.js"), "self.assetUpgrade = " + JSON.stringify(manifest) + ";\n");
