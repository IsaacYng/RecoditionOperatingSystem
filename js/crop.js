// Auto crop: find the paper against its background, then straighten it.

/** RGBA pixels -> corners [tl, tr, br, bl] as [x, y], or null when not sure. */
export function findCorners(px, w, h) {
  // 1) paper is the whitest thing in view; 2) otherwise anything unlike the border colour
  return search(w, h, (i) => Math.min(px[i * 4], px[i * 4 + 1], px[i * 4 + 2])) || search(w, h, borderDistance(px, w, h));
}

function borderDistance(px, w, h) {
  const edge = [[], [], []];
  for (let x = 0; x < w; x++) for (const y of [0, 1, h - 2, h - 1]) for (let c = 0; c < 3; c++) edge[c].push(px[(y * w + x) * 4 + c]);
  for (let y = 0; y < h; y++) for (const x of [0, 1, w - 2, w - 1]) for (let c = 0; c < 3; c++) edge[c].push(px[(y * w + x) * 4 + c]);
  const bg = edge.map((v) => v.sort((a, b) => a - b)[v.length >> 1]);
  return (i) => Math.min(255, (Math.abs(px[i * 4] - bg[0]) + Math.abs(px[i * 4 + 1] - bg[1]) + Math.abs(px[i * 4 + 2] - bg[2])) / 2);
}

function search(w, h, value) {
  const dist = new Uint8Array(w * h), hist = new Array(256).fill(0);
  for (let i = 0; i < w * h; i++) { dist[i] = value(i); hist[dist[i]]++; }
  // Otsu threshold
  let sum = 0, n = 0, part = 0, best = 0, cut = 0;
  hist.forEach((c, v) => (sum += c * v));
  for (let v = 0; v < 256; v++) {
    n += hist[v]; part += hist[v] * v;
    if (!n || n === w * h) continue;
    const score = n * (w * h - n) * (part / n - (sum - part) / (w * h - n)) ** 2;
    if (score > best) { best = score; cut = v; }
  }
  cut = Math.max(cut, 20);
  // Thin bright bridges (a hand, a key) pull a corner away: retry with a shrunk mask,
  // and with a stricter threshold.
  let best2 = null, size = 0; // the largest believable sheet wins
  for (const extra of [-15, 0, 12, 25, 50]) {
    let mask = Uint8Array.from(dist, (v) => (v > cut + extra ? 1 : 0)), shrunk = 0;
    for (const r of [0, 3, 6]) {
      for (; shrunk < r; shrunk++) mask = mask.map((v, i) => (v && i % w && mask[i + 1] && mask[i - 1] && mask[i - w] && mask[i + w] ? 1 : 0));
      const q = quad(w, h, mask);
      if (!q) continue;
      const full = q.map(([x, y], k) => [Math.max(0, Math.min(w, x + (k === 1 || k === 2 ? r : -r))), Math.max(0, Math.min(h, y + (k > 1 ? r : -r)))]);
      const area = Math.abs(full.reduce((a, p, i) => a + p[0] * full[(i + 1) % 4][1] - full[(i + 1) % 4][0] * p[1], 0)) / 2;
      if (area > size) { size = area; best2 = full; }
    }
  }
  return best2;
}

function quad(w, h, mask) {
  const seen = new Uint8Array(w * h);
  let top = null;
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || !mask[s]) continue;
    const stack = [s], found = [];
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop(), x = i % w;
      found.push(i);
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && !seen[j] && mask[j]) { seen[j] = 1; stack.push(j); }
    }
    if (!top || found.length > top.length) top = found;
  }
  if (!top || top.length < w * h * 0.12) return null;
  const pick = (f) => { let b = -Infinity, p; for (const i of top) { const x = i % w, y = (i / w) | 0, v = f(x, y); if (v > b) { b = v; p = [x, y]; } } return p; };
  const q = [pick((x, y) => -x - y), pick((x, y) => x - y), pick((x, y) => x + y), pick((x, y) => y - x)];
  const area = Math.abs(q.reduce((a, p, i) => a + p[0] * q[(i + 1) % 4][1] - q[(i + 1) % 4][0] * p[1], 0)) / 2;
  const fill = top.length / area;
  // a sheet of paper has corners close to a right angle
  const square = q.every((p, i) => {
    const a = q[(i + 3) % 4], b = q[(i + 1) % 4], u = [a[0] - p[0], a[1] - p[1]], v = [b[0] - p[0], b[1] - p[1]];
    return Math.abs((u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v) || 1)) < 0.34;
  });
  return square && area > w * h * 0.12 && area < w * h * 0.97 && fill > 0.8 && fill < 1.2 ? q : null;
}

// homography from a W x H rectangle onto the four corners
function mapping(W, H, q) {
  const m = [[0, 0], [W, 0], [W, H], [0, H]].flatMap(([x, y], i) => {
    const [u, v] = q[i];
    return [[x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]];
  });
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < 8; r++) if (r !== c) { const f = m[r][c] / m[c][c]; for (let k = c; k < 9; k++) m[r][k] -= f * m[c][k]; }
  }
  return m.map((r, i) => r[8] / r[i]);
}

/** canvas -> cropped, straightened canvas (the same canvas when no paper is found) */
export function autoCrop(src) {
  const s = 320 / Math.max(src.width, src.height), small = document.createElement("canvas");
  small.width = Math.round(src.width * s); small.height = Math.round(src.height * s);
  const sc = small.getContext("2d");
  sc.drawImage(src, 0, 0, small.width, small.height);
  const found = findCorners(sc.getImageData(0, 0, small.width, small.height).data, small.width, small.height);
  if (!found) return src;
  return warp(src, found.map(([x, y]) => [x / s, y / s]));
}

/** cut out the four corners q (tl, tr, br, bl) and straighten them */
export function warp(src, q) {
  const len = (a, b) => Math.hypot(q[a][0] - q[b][0], q[a][1] - q[b][1]);
  const W = Math.round(Math.max(len(0, 1), len(3, 2))), H = Math.round(Math.max(len(0, 3), len(1, 2)));
  const [a, b, c, d, e, f, g, i] = mapping(W, H, q);
  const from = src.getContext("2d").getImageData(0, 0, src.width, src.height).data;
  const out = document.createElement("canvas");
  out.width = W; out.height = H;
  const oc = out.getContext("2d"), img = oc.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const z = g * x + i * y + 1;
    const u = Math.max(0, Math.min(src.width - 1, Math.round((a * x + b * y + c) / z)));
    const v = Math.max(0, Math.min(src.height - 1, Math.round((d * x + e * y + f) / z)));
    const o = (y * W + x) * 4, k = (v * src.width + u) * 4;
    img.data[o] = from[k]; img.data[o + 1] = from[k + 1]; img.data[o + 2] = from[k + 2]; img.data[o + 3] = 255;
  }
  oc.putImageData(img, 0, 0);
  return out;
}
