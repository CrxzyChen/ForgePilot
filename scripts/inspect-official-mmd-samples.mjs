// Read-only inspection of downloaded PMX samples; never executes archive files.
import fs from 'node:fs';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import sharp from 'sharp';
const root = path.resolve('work/reference-studies/mihoyo-mmd');
function unpack(file, dest) {
  const b = fs.readFileSync(file);
  let end = b.length - 22;
  while (
    end >= Math.max(0, b.length - 65557) &&
    b.readUInt32LE(end) !== 0x06054b50
  )
    end--;
  if (end < 0) throw Error('ZIP directory missing');
  let p = b.readUInt32LE(end + 16);
  const count = b.readUInt16LE(end + 10),
    files = [];
  for (let i = 0; i < count; i++) {
    if (b.readUInt32LE(p) !== 0x02014b50) throw Error('ZIP directory invalid');
    const flag = b.readUInt16LE(p + 8),
      method = b.readUInt16LE(p + 10),
      packed = b.readUInt32LE(p + 20),
      size = b.readUInt32LE(p + 24),
      nl = b.readUInt16LE(p + 28),
      el = b.readUInt16LE(p + 30),
      cl = b.readUInt16LE(p + 32),
      local = b.readUInt32LE(p + 42);
    const name = new TextDecoder(flag & 0x800 ? 'utf-8' : 'gbk')
      .decode(b.subarray(p + 46, p + 46 + nl))
      .replaceAll('\\', '/');
    p += 46 + nl + el + cl;
    if (
      name.includes('..') ||
      name.startsWith('/') ||
      name.includes(':') ||
      size > 32 * 1024 * 1024
    )
      throw Error('Unsafe ZIP entry');
    if (name.endsWith('/')) continue;
    if (!/\.(pmx|png|bmp|txt)$/i.test(name))
      throw Error('Unexpected archive file');
    const start =
        local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28),
      payload = b.subarray(start, start + packed),
      data =
        method === 0
          ? payload
          : method === 8
            ? inflateRawSync(payload, { maxOutputLength: 32 * 1024 * 1024 })
            : null;
    if (!data || data.length !== size) throw Error('Invalid archive size');
    const target = path.join(dest, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (fs.existsSync(target)) {
      if (!fs.readFileSync(target).equals(data))
        throw Error('Refusing overwrite');
    } else fs.writeFileSync(target, data);
    files.push(name);
  }
  return files;
}
function pmx(b) {
  let p = 0;
  const u8 = () => b[p++],
    i32 = () => {
      const n = b.readInt32LE(p);
      p += 4;
      return n;
    },
    f = () => {
      const n = b.readFloatLE(p);
      p += 4;
      return n;
    },
    vec = (n) => Array.from({ length: n }, f);
  if (b.toString('ascii', 0, 4) !== 'PMX ') throw Error('Not PMX');
  p = 4;
  const version = f(),
    headerLength = u8(),
    h = Array.from({ length: headerLength }, u8),
    dec = new TextDecoder(h[0] ? 'utf-8' : 'utf-16le');
  const str = () => {
    const n = i32();
    if (n < 0 || n > b.length - p) throw Error('Bad PMX string');
    const s = dec.decode(b.subarray(p, p + n));
    p += n;
    return s;
  };
  const index = (size, unsigned = false) => {
    let n;
    if (size === 1) n = unsigned ? b.readUInt8(p) : b.readInt8(p);
    else if (size === 2) n = unsigned ? b.readUInt16LE(p) : b.readInt16LE(p);
    else if (size === 4) n = unsigned ? b.readUInt32LE(p) : b.readInt32LE(p);
    else throw Error('Bad index size');
    p += size;
    return n;
  };
  const name = str(),
    englishName = str(),
    comment = str(),
    englishComment = str(),
    count = i32(),
    vertices = [];
  for (let i = 0; i < count; i++) {
    const position = vec(3),
      normal = vec(3),
      uv = vec(2);
    p += h[1] * 16;
    const deform = u8();
    if (deform === 0) index(h[5]);
    else if (deform === 1) {
      index(h[5]);
      index(h[5]);
      f();
    } else if (deform === 2 || deform === 4) {
      for (let j = 0; j < 4; j++) index(h[5]);
      vec(4);
    } else if (deform === 3) {
      index(h[5]);
      index(h[5]);
      f();
      vec(9);
    } else throw Error('Deform unsupported');
    f();
    vertices.push({ position, normal, uv });
  }
  const ic = i32(),
    indices = Array.from({ length: ic }, () => index(h[2], true));
  if (ic % 3 || indices.some((i) => i >= count))
    throw Error('Invalid triangles');
  const textures = Array.from({ length: i32() }, str),
    materials = [];
  let offset = 0;
  for (let i = 0, n = i32(); i < n; i++) {
    const name = str(),
      englishName = str(),
      diffuse = vec(4),
      specular = vec(3),
      power = f(),
      ambient = vec(3),
      flags = u8(),
      edgeColor = vec(4),
      edgeSize = f(),
      texture = index(h[3]),
      sphere = index(h[3]),
      sphereMode = u8(),
      sharedToon = u8(),
      toon = sharedToon ? u8() : index(h[3]),
      memo = str(),
      surfaceCount = i32();
    materials.push({
      name,
      englishName,
      diffuse,
      specular,
      power,
      ambient,
      flags,
      edgeColor,
      edgeSize,
      texture,
      sphere,
      sphereMode,
      sharedToon,
      toon,
      memo,
      offset,
      triangles: surfaceCount / 3,
    });
    offset += surfaceCount;
  }
  if (offset !== ic) throw Error('Material triangle partition mismatch');
  const boneCount = i32();
  return {
    version,
    name,
    englishName,
    comment,
    englishComment,
    vertices,
    indices,
    textures,
    materials,
    boneCount,
  };
}
const summaries = [];
for (const sample of ['sample-01', 'sample-02']) {
  const dest = path.join(root, sample),
    files = unpack(path.join(root, 'downloads', sample + '.zip'), dest),
    model = pmx(
      fs.readFileSync(
        path.join(
          dest,
          files.find((n) => n.endsWith('.pmx')),
        ),
      ),
    );
  const textureInfo = [];
  for (const name of files.filter((n) => /\.png$/i.test(n))) {
    const meta = await sharp(path.join(dest, name)).metadata();
    textureInfo.push({
      name,
      width: meta.width,
      height: meta.height,
      channels: meta.channels,
    });
  }
  const summary = {
    sample,
    name: model.name,
    version: model.version,
    vertices: model.vertices.length,
    triangles: model.indices.length / 3,
    bones: model.boneCount,
    comment: model.comment,
    materials: model.materials,
    textures: model.textures,
    textureInfo,
  };
  summaries.push(summary);
  fs.writeFileSync(
    path.join(dest, 'inspection.json'),
    JSON.stringify(summary, null, 2),
  );
  // Reuse the decoded geometry for a separate local diagnostic viewer.
  fs.writeFileSync(path.join(dest, 'geometry.json'), JSON.stringify(model));
  const readme = files.find((n) => /readme/i.test(n));
  if (readme) {
    const data = fs.readFileSync(path.join(dest, readme));
    console.log(
      sample +
        ' README: ' +
        new TextDecoder('utf-8', { fatal: true }).decode(data),
    );
  }
  console.log(
    JSON.stringify({
      sample,
      name: summary.name,
      vertices: summary.vertices,
      triangles: summary.triangles,
      bones: summary.bones,
      materials: summary.materials.map((m) => ({
        name: m.name,
        triangles: m.triangles,
        texture: model.textures[m.texture],
      })),
      textureInfo,
    }),
  );
}
fs.writeFileSync(
  path.join(root, 'inspection.json'),
  JSON.stringify(summaries, null, 2),
);
