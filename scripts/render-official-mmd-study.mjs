// Orthographic CPU inspection only: no MMD physics, morphs, sphere maps or Toon.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
const root = path.resolve('work/reference-studies/mihoyo-mmd');
const faceStudy = process.argv.includes('--face-study');
for (const sample of ['sample-01', 'sample-02']) {
  const dir = path.join(root, sample),
    m = JSON.parse(fs.readFileSync(path.join(dir, 'geometry.json'))),
    tex = [];
  for (const name of m.textures) {
    if (!/\.png$/i.test(name)) {
      tex.push(null);
      continue;
    }
    const file = path.resolve(dir, name.replaceAll('\\', '/'));
    if (!file.startsWith(dir + path.sep)) throw Error('Texture outside sample');
    const { data, info } = await sharp(file)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    tex.push({ data, ...info });
  }
  const bounds = (ids) => {
    const a = [Infinity, Infinity, Infinity],
      b = [-Infinity, -Infinity, -Infinity];
    for (const id of ids) {
      const v = m.vertices[id].position;
      for (let k = 0; k < 3; k++) {
        a[k] = Math.min(a[k], v[k]);
        b[k] = Math.max(b[k], v[k]);
      }
    }
    return { a, b };
  };
  const full = bounds(m.indices),
    faceMat = m.materials.find((x) => x.name === '面' || x.name === '面1'),
    head = bounds(
      m.indices.slice(faceMat.offset, faceMat.offset + faceMat.triangles * 3),
    );
  const jobs = [
    ['body-textured', false, false, false],
    ['head-textured', true, false, false],
    ['head-clay', true, true, false],
    ['head-wire', true, true, true],
    ['head-side', true, true, false, true],
  ];
  for (const [name, close, clay, wire, side = false] of jobs) {
    const W = 640,
      H = 800,
      buf = Buffer.alloc(W * H * 4),
      depth = new Float32Array(W * H).fill(-Infinity);
    for (let i = 0; i < W * H; i++) {
      buf[i * 4] = 28;
      buf[i * 4 + 1] = 34;
      buf[i * 4 + 2] = 43;
      buf[i * 4 + 3] = 255;
    }
    const b = close ? head : full,
      c = b.a.map((x, k) => (x + b.b[k]) / 2),
      height = (b.b[1] - b.a[1]) * (close ? 1.8 : 1.12),
      scale = H / height;
    const v = m.vertices.map((v) => ({
      x: W / 2 + (side ? v.position[2] - c[2] : v.position[0] - c[0]) * scale,
      y: H / 2 - (v.position[1] - c[1]) * scale,
      z: side ? v.position[0] : -v.position[2],
      uv: v.uv,
      n: v.normal,
    }));
    for (const mat of m.materials) {
      if (mat.diffuse[3] < 0.01) continue;
      if (
        faceStudy &&
        !['面', '面1', '目', '白目', '口舌', '齿', '眉', '睫', '二重'].includes(
          mat.name,
        )
      )
        continue;
      const t = tex[mat.texture];
      for (let j = mat.offset; j < mat.offset + mat.triangles * 3; j += 3) {
        const a = v[m.indices[j]],
          b = v[m.indices[j + 1]],
          c = v[m.indices[j + 2]],
          den = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
        if (Math.abs(den) < 1e-9) continue;
        const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x))),
          x1 = Math.min(W - 1, Math.ceil(Math.max(a.x, b.x, c.x))),
          y0 = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y))),
          y1 = Math.min(H - 1, Math.ceil(Math.max(a.y, b.y, c.y)));
        for (let y = y0; y <= y1; y++)
          for (let x = x0; x <= x1; x++) {
            const aa =
                ((b.y - c.y) * (x + 0.5 - c.x) +
                  (c.x - b.x) * (y + 0.5 - c.y)) /
                den,
              bb =
                ((c.y - a.y) * (x + 0.5 - c.x) +
                  (a.x - c.x) * (y + 0.5 - c.y)) /
                den,
              cc = 1 - aa - bb;
            if (Math.min(aa, bb, cc) < 0) continue;
            const z = aa * a.z + bb * b.z + cc * c.z,
              q = y * W + x;
            if (z < depth[q] - 1e-5) continue;
            let rgba = [255, 255, 255, 255];
            if (t) {
              const u = aa * a.uv[0] + bb * b.uv[0] + cc * c.uv[0],
                vv = aa * a.uv[1] + bb * b.uv[1] + cc * c.uv[1],
                tx = Math.max(
                  0,
                  Math.min(t.width - 1, Math.floor(u * t.width)),
                ),
                ty = Math.max(
                  0,
                  Math.min(t.height - 1, Math.floor(vv * t.height)),
                ),
                at = (ty * t.width + tx) * 4;
              rgba = [...t.data.subarray(at, at + 4)];
            }
            if (rgba[3] * mat.diffuse[3] < 128) continue;
            const n = a.n.map((n, k) => aa * n + bb * b.n[k] + cc * c.n[k]),
              len = Math.hypot(...n) || 1,
              shade = clay
                ? 0.55 +
                  0.45 *
                    Math.max(0, (n[0] * 0.3 + n[1] * 0.5 - n[2] * 0.8) / len)
                : 1;
            const edge = wire && Math.min(aa, bb, cc) < 0.025;
            for (let k = 0; k < 3; k++)
              buf[q * 4 + k] = edge
                ? 45
                : Math.min(
                    255,
                    (clay ? 210 : rgba[k] * mat.diffuse[k]) * shade,
                  );
            depth[q] = z;
          }
      }
    }
    await sharp(buf, { raw: { width: W, height: H, channels: 4 } })
      .png()
      .toFile(path.join(dir, (faceStudy ? 'face-study-' : '') + name + '.png'));
  }
  console.log(
    sample + ' inspection views rendered (not original-game shading)',
  );
}
