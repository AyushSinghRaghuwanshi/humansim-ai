// Shrinks the mint.gg car models (CC0, see ASSET_LICENSES.md) for the game: their three 2048 px
// textures become 1024 px (colour) and 512 px (roughness/metal and normal), which takes each file
// from about 2 MB to about 0.3 MB and the graphics memory for all of them from ~800 MB to ~60 MB.
// Geometry is copied unchanged.
//   node frontend/scripts/pack-mint-cars.mjs <folder of downloaded .glb> frontend/public/assets/vehicles/mint
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import sharp from 'sharp';

const [from, to] = process.argv.slice(2).map((p) => resolve(p));
if (!from || !to) throw new Error('Usage: node pack-mint-cars.mjs <from> <to>');
await mkdir(to, { recursive: true });

function readGlb(bytes) {
  const jsonLength = bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString());
  const binStart = 20 + jsonLength + 8;
  const binLength = bytes.readUInt32LE(20 + jsonLength);
  return { json, bin: bytes.subarray(binStart, binStart + binLength) };
}

function writeGlb(json, bin) {
  const pad = (buf, fill) => Buffer.concat([buf, Buffer.alloc((4 - (buf.length % 4)) % 4, fill)]);
  const jsonChunk = pad(Buffer.from(JSON.stringify(json)), 0x20);
  const binChunk = pad(bin, 0);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonChunk.length + 8 + binChunk.length, 8);
  const chunk = (buf, type) => { const h = Buffer.alloc(8); h.writeUInt32LE(buf.length, 0); h.writeUInt32LE(type, 4); return Buffer.concat([h, buf]); };
  return Buffer.concat([header, chunk(jsonChunk, 0x4e4f534a), chunk(binChunk, 0x004e4942)]);
}

for (const file of (await readdir(from)).filter((f) => f.endsWith('.glb')).sort()) {
  const { json, bin } = readGlb(await readFile(join(from, file)));
  const material = json.materials[0];
  const sizeOf = new Map([[material.pbrMetallicRoughness.baseColorTexture.index, 1024]]);
  const imageSize = (textureIndex) => sizeOf.get(textureIndex) ?? 512;
  // Rebuild the binary buffer: geometry views copied as they are, images re-encoded.
  const parts = [];
  let offset = 0;
  const views = json.bufferViews.map((view) => ({ ...view }));
  const imageViews = new Map(json.textures.map((t, i) => [json.images[t.source].bufferView, i]));
  for (const [i, view] of views.entries()) {
    let data = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
    if (imageViews.has(i)) {
      const size = imageSize(imageViews.get(i));
      data = await sharp(data).resize(size, size).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
    }
    const padding = (4 - (offset % 4)) % 4;
    if (padding) { parts.push(Buffer.alloc(padding)); offset += padding; }
    view.byteOffset = offset;
    view.byteLength = data.length;
    parts.push(data);
    offset += data.length;
  }
  json.bufferViews = views;
  json.buffers = [{ byteLength: offset }];
  json.asset.generator = 'HumanSim pack-mint-cars';
  const out = writeGlb(json, Buffer.concat(parts));
  await writeFile(join(to, file), out);
  console.log(file, `${(out.length / 1024).toFixed(0)} KB`);
}
