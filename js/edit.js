// Page editor: drag the four corners to crop, rotate, or enhance.
import { h, btn } from "./ui.js";
import { svg } from "./scan.js";
import { findCorners, warp } from "./crop.js";

function enhance(c) {
  const x = c.getContext("2d"), img = x.getImageData(0, 0, c.width, c.height), d = img.data, hist = new Array(256).fill(0);
  for (let i = 0; i < d.length; i += 4) hist[(d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10 | 0]++;
  const at = (part) => { let n = 0, v = 0; while (v < 255 && (n += hist[v]) < part * c.width * c.height) v++; return v; };
  const lo = at(0.02), scale = 255 / Math.max(40, at(0.92) - lo); // paper to white, ink darker
  for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) d[i + k] = (d[i + k] - lo) * scale;
  x.putImageData(img, 0, 0);
}

function rotate(c) {
  const o = h("canvas", {});
  o.width = c.height; o.height = c.width;
  const x = o.getContext("2d");
  x.translate(o.width, 0); x.rotate(Math.PI / 2); x.drawImage(c, 0, 0);
  return o;
}

/** Opens the editor on a page data URL; calls done(canvas) when the person accepts. */
export async function editPage(url, done) {
  const img = new Image();
  await new Promise((ok, fail) => { img.onload = ok; img.onerror = fail; img.src = url; });
  let c = h("canvas", { class: "ed-img" }), q;
  c.width = img.width; c.height = img.height; c.getContext("2d").drawImage(img, 0, 0);
  const stage = h("div", { class: "ed-stage" });
  const shade = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  shade.setAttribute("preserveAspectRatio", "none");
  const line = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
  shade.append(line);
  const dots = [0, 1, 2, 3].map((i) => {
    const dot = h("span", { class: "ed-dot" });
    dot.addEventListener("pointerdown", (e) => dot.setPointerCapture(e.pointerId));
    dot.addEventListener("pointermove", (e) => {
      if (!dot.hasPointerCapture(e.pointerId)) return;
      const r = stage.getBoundingClientRect();
      q[i] = [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * c.width, Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) * c.height];
      draw();
    });
    return dot;
  });
  const whole = () => [[0, 0], [c.width, 0], [c.width, c.height], [0, c.height]];
  function draw() {
    shade.setAttribute("viewBox", "0 0 " + c.width + " " + c.height);
    line.setAttribute("points", q.join(" "));
    dots.forEach((d, i) => { d.style.left = q[i][0] / c.width * 100 + "%"; d.style.top = q[i][1] / c.height * 100 + "%"; });
  }
  const use = (next) => { c = next; c.className = "ed-img"; q = whole(); stage.replaceChildren(c, shade, ...dots); draw(); };
  const auto = () => {
    const s = 320 / Math.max(c.width, c.height), small = h("canvas", {});
    small.width = Math.round(c.width * s); small.height = Math.round(c.height * s);
    const x = small.getContext("2d");
    x.drawImage(c, 0, 0, small.width, small.height);
    const found = findCorners(x.getImageData(0, 0, small.width, small.height).data, small.width, small.height);
    q = found ? found.map(([a, b]) => [a / s, b / s]) : whole();
    draw();
  };
  const close = () => box.remove();
  const accept = () => {
    const full = q.every((p, i) => Math.hypot(p[0] - whole()[i][0], p[1] - whole()[i][1]) < 2);
    done(full ? c : warp(c, q)); close();
  };
  const tool = (label, d, fn) => h("button", { type: "button", onclick: fn }, svg(d), h("small", {}, label));
  const box = h("div", { class: "cam ed", role: "dialog", "aria-label": "Edit page" },
    h("div", { class: "ed-top" }, btn("Cancel", "", close), h("span", {}, "Drag the corners"), btn("Done", "ed-done", accept)),
    h("div", { class: "ed-wrap" }, stage),
    h("div", { class: "ed-tools" },
      tool("Auto edges", "M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M8 12h8", auto),
      tool("Enhance", "M12 3v3M12 18v3M3 12h3M18 12h3M6 6l2 2M16 16l2 2M18 6l-2 2M8 16l-2 2", () => enhance(c)),
      tool("Rotate", "M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5", () => use(rotate(c))),
      tool("Full page", "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5", () => { q = whole(); draw(); })));
  use(c);
  document.body.append(box);
}
