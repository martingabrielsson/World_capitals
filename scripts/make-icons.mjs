// Genererar appikoner och delningsbild (PNG) utan externa bibliotek.
// Kör: node scripts/make-icons.mjs  ->  icons/*.png och og.png
import fs from "node:fs";
import zlib from "node:zlib";

const NAVY = [11, 29, 46], SEA = [29, 79, 120], LAND = [63, 143, 107], YELLOW = [255, 183, 3], WHITE = [255, 255, 255];

// --- minimal PNG-kodare ---
const crcTable = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePng(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

// --- ritning med 3x3 supersampling ---
class Canvas {
  constructor(w, h, bg) { this.w = w; this.h = h; this.px = Buffer.alloc(w * h * 4); this.fill(bg); }
  fill(c) { for (let i = 0; i < this.w * this.h; i++) { this.px[i * 4] = c[0]; this.px[i * 4 + 1] = c[1]; this.px[i * 4 + 2] = c[2]; this.px[i * 4 + 3] = 255; } }
  // inside(x,y) -> bool i bildkoordinater
  paint(inside, color, x0 = 0, y0 = 0, x1 = this.w, y1 = this.h) {
    const S = 3;
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(this.h, Math.ceil(y1)); y++) {
      for (let x = Math.max(0, Math.floor(x0)); x < Math.min(this.w, Math.ceil(x1)); x++) {
        let hit = 0;
        for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) if (inside(x + (sx + 0.5) / S, y + (sy + 0.5) / S)) hit++;
        if (!hit) continue;
        const a = hit / (S * S), i = (y * this.w + x) * 4;
        for (let k = 0; k < 3; k++) this.px[i + k] = Math.round(this.px[i + k] * (1 - a) + color[k] * a);
      }
    }
  }
  png() { return encodePng(this.w, this.h, this.px); }
}
const circle = (cx, cy, r) => (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
const ellipse = (cx, cy, rx, ry) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const tri = (ax, ay, bx, by, cx, cy) => (x, y) => {
  const d = (px, py, qx, qy, rx, ry) => (px - rx) * (qy - ry) - (qx - rx) * (py - ry);
  const d1 = d(x, y, ax, ay, bx, by), d2 = d(x, y, bx, by, cx, cy), d3 = d(x, y, cx, cy, ax, ay);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
};

// En jordglob med nål, centrerad i (cx,cy) med radie R
function globe(cv, cx, cy, R) {
  const disc = circle(cx, cy, R);
  cv.paint(circle(cx, cy, R * 1.06), YELLOW);          // gul kant
  cv.paint(disc, SEA);
  const land = [[-0.35, -0.28, 0.34, 0.2], [-0.15, 0.32, 0.2, 0.3], [0.32, 0.25, 0.3, 0.18], [0.3, -0.38, 0.22, 0.12], [-0.62, 0.08, 0.14, 0.2]];
  for (const [dx, dy, rx, ry] of land) cv.paint((x, y) => disc(x, y) && ellipse(cx + dx * R, cy + dy * R, rx * R, ry * R)(x, y), LAND);
  // nål
  const px = cx + R * 0.12, py = cy - R * 0.14, pr = R * 0.3;
  cv.paint(tri(px - pr * 0.86, py + pr * 0.5, px + pr * 0.86, py + pr * 0.5, px, py + pr * 2.1), NAVY, px - pr * 1.4, py - pr * 1.4, px + pr * 1.4, py + pr * 2.4);
  const edge = pr * 1.12;
  cv.paint(circle(px, py, edge), NAVY);
  cv.paint(tri(px - edge * 0.86, py + edge * 0.5, px + edge * 0.86, py + edge * 0.5, px, py + edge * 2.0), NAVY);
  cv.paint(circle(px, py, pr), YELLOW);
  cv.paint(tri(px - pr * 0.86, py + pr * 0.5, px + pr * 0.86, py + pr * 0.5, px, py + pr * 1.95), YELLOW);
  cv.paint(circle(px, py, pr * 0.42), WHITE);
}

// --- 5x7-bitmapstil för delningsbilden ---
const FONT = {
  A: "01110 10001 10001 11111 10001 10001 10001", D: "11110 10001 10001 10001 10001 10001 11110",
  E: "11111 10000 10000 11110 10000 10000 11111", H: "10001 10001 10001 11111 10001 10001 10001",
  I: "01110 00100 00100 00100 00100 00100 01110", K: "10001 10010 10100 11000 10100 10010 10001",
  L: "10000 10000 10000 10000 10000 10000 11111", M: "10001 11011 10101 10101 10001 10001 10001",
  N: "10001 11001 10101 10011 10001 10001 10001", O: "01110 10001 10001 10001 10001 10001 01110",
  P: "11110 10001 10001 11110 10000 10000 10000", R: "11110 10001 10001 11110 10100 10010 10001",
  S: "01111 10000 10000 01110 00001 00001 11110", T: "11111 00100 00100 00100 00100 00100 00100",
  U: "10001 10001 10001 10001 10001 10001 01110", V: "10001 10001 10001 10001 10001 01010 00100",
};
function text(cv, str, x, y, scale, color) {
  let cx = x;
  for (const ch of str) {
    if (ch === " ") { cx += 4 * scale; continue; }
    const base = ch === "Ä" ? "A" : ch;
    const rows = FONT[base].split(" ");
    rows.forEach((row, r) => [...row].forEach((bit, c) => {
      if (bit === "1") cv.paint((px, py) => px >= cx + c * scale && px < cx + (c + 1) * scale && py >= y + r * scale && py < y + (r + 1) * scale, color);
    }));
    if (ch === "Ä") for (const c of [1, 3]) cv.paint((px, py) => px >= cx + c * scale && px < cx + (c + 1) * scale && py >= y - 2 * scale && py < y - scale, color);
    cx += 6 * scale;
  }
}

fs.mkdirSync("icons", { recursive: true });
for (const [name, size] of [["icon-192", 192], ["icon-512", 512], ["apple-touch-icon", 180]]) {
  const cv = new Canvas(size, size, NAVY);
  globe(cv, size / 2, size / 2, size * 0.34); // innanför maskbarhetens säkra zon
  fs.writeFileSync(`icons/${name}.png`, cv.png());
}
const og = new Canvas(1200, 630, NAVY);
globe(og, 270, 315, 215);
text(og, "VÄRLDENS", 540, 190, 10, WHITE);
text(og, "HUVUDSTÄDER", 540, 290, 9, WHITE);
text(og, "UTMANA EN KOMPIS", 540, 420, 5, YELLOW);
fs.writeFileSync("og.png", og.png());
console.log("Skapade icons/icon-192.png, icons/icon-512.png, icons/apple-touch-icon.png och og.png");
