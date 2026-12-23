// Generates Aurora launcher icons (adaptive foreground + legacy mipmaps) from
// the same ribbon artwork as assets/logo.svg. Pure Node (zlib), no deps.
// Run: node scripts/generate-launcher-icons.mjs
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RES = join(ROOT, 'android/app/src/main/res');

// ---------- cubic bezier ribbons (mirrors assets/logo.svg) ----------
function cubic(p0, c1, c2, p1, t) {
  const u = 1 - t;
  return [
    u*u*u*p0[0] + 3*u*u*t*c1[0] + 3*u*t*t*c2[0] + t*t*t*p1[0],
    u*u*u*p0[1] + 3*u*u*t*c1[1] + 3*u*t*t*c2[1] + t*t*t*p1[1]
  ];
}
function samplePath(segments, perSeg = 110) {
  const pts = [];
  segments.forEach(([p0, c1, c2, p1], si) => {
    for (let i = 0; i <= perSeg; i++) {
      const [x, y] = cubic(p0, c1, c2, p1, i / perSeg);
      pts.push({ x, y, t: (si + i / perSeg) / segments.length });
    }
  });
  return pts;
}
const RIBBONS = [
  {
    width: 34, opacity: 1,
    stops: [[0, [124, 92, 255]], [0.5, [0, 212, 255]], [1, [55, 255, 176]]],
    pts: samplePath([[[62,300],[150,190],[210,340],[300,240]], [[300,240],[360,174],[410,210],[452,158]]])
  },
  {
    width: 22, opacity: 0.75,
    stops: [[0, [0, 212, 255]], [1, [124, 92, 255]]],
    pts: samplePath([[[66,350],[160,270],[230,390],[322,300]], [[322,300],[378,246],[420,272],[456,224]]])
  },
  {
    width: 16, opacity: 0.9,
    stops: [[0, [255, 92, 138]], [1, [255, 179, 92]]],
    pts: samplePath([[[70,252],[150,170],[220,280],[308,196]], [[308,196],[366,142],[414,164],[450,120]]])
  }
];
RIBBONS.forEach(r => {
  r.buckets = new Map();
  r.pts.forEach(p => {
    const k = Math.floor(p.x / 24);
    if (!r.buckets.has(k)) r.buckets.set(k, []);
    r.buckets.get(k).push(p);
  });
});
function nearest(ribbon, x, y) {
  let bestD2 = Infinity, bestT = 0;
  const bk = Math.floor(x / 24);
  for (let k = bk - 2; k <= bk + 2; k++) {
    const arr = ribbon.buckets.get(k);
    if (!arr) continue;
    for (const p of arr) {
      const dx = p.x - x, dy = p.y - y, d2 = dx*dx + dy*dy;
      if (d2 < bestD2) { bestD2 = d2; bestT = p.t; }
    }
  }
  return { d: Math.sqrt(bestD2), t: bestT };
}
function gradient(stops, t) {
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const [t0, c0] = stops[i-1], [t1, c1] = stops[i];
      const k = t1 === t0 ? 0 : (t - t0) / (t1 - t0);
      return [0,1,2].map(j => c0[j] + (c1[j] - c0[j]) * k);
    }
  }
  return stops[stops.length - 1][1];
}
const clamp01 = v => Math.max(0, Math.min(1, v));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

function over(dst, src, alpha) {
  const ia = 1 - alpha;
  dst[0] = src[0] * alpha + dst[0] * ia;
  dst[1] = src[1] * alpha + dst[1] * ia;
  dst[2] = src[2] * alpha + dst[2] * ia;
}

const STARS = [[132,128,5,.9],[388,368,4,.7],[330,96,3.5,.75],[108,392,3.5,.55]];
const TRI = [[236,200],[236,312],[332,256]];
function inTriangle(x, y, [a,b,c]) {
  const sign = (p1,p2,p3) => (p1[0]-p3[0])*(p2[1]-p3[1]) - (p2[0]-p3[0])*(p1[1]-p3[1]);
  const d1 = sign([x,y], a, b), d2 = sign([x,y], b, c), d3 = sign([x,y], c, a);
  const neg = (d1 < 0) || (d2 < 0) || (d3 < 0);
  const pos = (d1 > 0) || (d2 > 0) || (d3 > 0);
  return !(neg && pos);
}

// ---------- render master (512-space art scaled into S×S) ----------
function render(S) {
  const img = new Uint8Array(S * S * 4);
  const sc = S / 512;
  for (let py = 0; py < S; py++) {
    for (let px = 0; px < S; px++) {
      const u = (px + 0.5) / sc, v = (py + 0.5) / sc;
      // radial background
      const r = Math.hypot(u - 179, v - 143) / 486;
      let rgb;
      if (r < 0.55) { const k = r / 0.55; rgb = [0,1,2].map(j => 27 + (10-27)*k + (j===2 ? (20-46)*k*0 : 0)); rgb = [27+(10-27)*k, 27+(10-27)*k, 46+(20-46)*k]; }
      else { const k = Math.min(1, (r - 0.55) / 0.45); rgb = [10+(5-10)*k, 10+(5-10)*k, 20+(8-20)*k]; }
      // ribbons: halo then core
      for (const rb of RIBBONS) {
        const { d, t } = nearest(rb, u, v);
        const col = gradient(rb.stops, t);
        const halo = smooth(rb.width/2 + 18, rb.width/2, d) * 0.16 * rb.opacity;
        if (halo > 0.003) over(rgb, col, halo);
        const core = smooth(rb.width/2 + 2.5, rb.width/2 - 2.5, d) * rb.opacity;
        if (core > 0.003) over(rgb, col, core);
      }
      // stars
      for (const [sx, sy, sr, sa] of STARS) {
        const d = Math.hypot(u - sx, v - sy);
        const a = smooth(sr + 1.5, sr - 1.5, d) * sa;
        if (a > 0.003) over(rgb, [255,255,255], a);
      }
      // play triangle
      if (inTriangle(u, v, TRI.map(([x,y]) => [x, y]))) over(rgb, [255,255,255], 0.96);
      const o = (py * S + px) * 4;
      img[o] = rgb[0]; img[o+1] = rgb[1]; img[o+2] = rgb[2]; img[o+3] = 255;
    }
  }
  return { data: img, size: S };
}

function resample(src, dstSize) {
  const { data, size } = src;
  const out = new Uint8Array(dstSize * dstSize * 4);
  const ratio = size / dstSize;
  for (let y = 0; y < dstSize; y++) for (let x = 0; x < dstSize; x++) {
    const x0 = Math.floor(x * ratio), x1 = Math.max(x0 + 1, Math.floor((x + 1) * ratio));
    const y0 = Math.floor(y * ratio), y1 = Math.max(y0 + 1, Math.floor((y + 1) * ratio));
    let r=0,g=0,b=0,a=0,n=0;
    for (let sy = y0; sy < y1 && sy < size; sy++) for (let sx = x0; sx < x1 && sx < size; sx++) {
      const o = (sy * size + sx) * 4;
      r += data[o]; g += data[o+1]; b += data[o+2]; a += data[o+3]; n++;
    }
    const o = (y * dstSize + x) * 4;
    out[o] = r/n; out[o+1] = g/n; out[o+2] = b/n; out[o+3] = a/n;
  }
  return { data: out, size: dstSize };
}

function roundedClip(img) {
  const { data, size } = img;
  const r = size * 118 / 512;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const cx = Math.min(Math.max(x, r), size - r);
    const cy = Math.min(Math.max(y, r), size - r);
    if (Math.hypot(x - cx, y - cy) > r + 0.5) data[(y * size + x) * 4 + 3] = 0;
  }
  return img;
}

// ---------- minimal PNG encoder ----------
const CRC_TABLE = (() => {
  const t = [];
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function toPNG({ data, size }) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    Buffer.from(data.buffer, data.byteOffset + y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

// ---------- generate ----------
const master = render(432);
const fgSizes = { mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 };
const legacySizes = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
for (const [density, fg] of Object.entries(fgSizes)) {
  const dir = join(RES, `mipmap-${density}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'ic_launcher_foreground.png'), toPNG(resample(master, fg)));
  const legacy = roundedClip(resample(master, legacySizes[density]));
  writeFileSync(join(dir, 'ic_launcher.png'), toPNG(legacy));
  writeFileSync(join(dir, 'ic_launcher_round.png'), toPNG(legacy));
  console.log(density, 'fg', fg, 'legacy', legacySizes[density]);
}
// adaptive background colour matching the dark design
writeFileSync(join(RES, 'values/ic_launcher_background.xml'),
  '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#050508</color>\n</resources>\n');
console.log('done');
