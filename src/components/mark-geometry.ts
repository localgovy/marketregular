const r = (n: number) => Math.round(n * 1000) / 1000;

/** Rectangle with 45° cut corners, the stall plate silhouette. */
export function cham(x: number, y: number, w: number, h: number, c = 1.5) {
  return `M${r(x + c)} ${r(y)}H${r(x + w - c)}L${r(x + w)} ${r(y + c)}V${r(y + h - c)}L${r(x + w - c)} ${r(y + h)}H${r(x + c)}L${r(x)} ${r(y + h - c)}V${r(y + c)}Z`;
}

export function rect(x: number, y: number, w: number, h: number) {
  return `M${r(x)} ${r(y)}H${r(x + w)}V${r(y + h)}H${r(x)}Z`;
}

export function circ(cx: number, cy: number, rad: number) {
  return `M${r(cx - rad)} ${r(cy)}a${r(rad)} ${r(rad)} 0 1 0 ${r(2 * rad)} 0a${r(rad)} ${r(rad)} 0 1 0 ${r(-2 * rad)} 0Z`;
}

export function ell(cx: number, cy: number, rx: number, ry: number) {
  return `M${r(cx - rx)} ${r(cy)}a${r(rx)} ${r(ry)} 0 1 0 ${r(2 * rx)} 0a${r(rx)} ${r(ry)} 0 1 0 ${r(-2 * rx)} 0Z`;
}

export function poly(...p: number[]) {
  let d = `M${r(p[0]!)} ${r(p[1]!)}`;
  for (let i = 2; i < p.length; i += 2) d += `L${r(p[i]!)} ${r(p[i + 1]!)}`;
  return `${d}Z`;
}

/** Egg, wider below the middle. */
export function egg(cx: number, cy: number, w: number, h: number) {
  const t = cy - h / 2;
  const b = cy + h / 2;
  const hw = w / 2;
  return [
    `M${r(cx)} ${r(t)}`,
    `C${r(cx + 0.62 * hw)} ${r(t)} ${r(cx + hw)} ${r(cy - 0.22 * h)} ${r(cx + hw)} ${r(cy + 0.08 * h)}`,
    `C${r(cx + hw)} ${r(cy + 0.33 * h)} ${r(cx + 0.56 * hw)} ${r(b)} ${r(cx)} ${r(b)}`,
    `C${r(cx - 0.56 * hw)} ${r(b)} ${r(cx - hw)} ${r(cy + 0.33 * h)} ${r(cx - hw)} ${r(cy + 0.08 * h)}`,
    `C${r(cx - hw)} ${r(cy - 0.22 * h)} ${r(cx - 0.62 * hw)} ${r(t)} ${r(cx)} ${r(t)}Z`,
  ].join("");
}

/** Teardrop with the point up. */
export function drop(cx: number, tip: number, bottom: number, w: number) {
  const rad = w / 2;
  const cy = bottom - rad;
  const k = tip + (cy - tip) * 0.35;
  return `M${r(cx)} ${r(tip)}C${r(cx + rad * 0.35)} ${r(k)} ${r(cx + rad)} ${r(cy - rad * 0.55)} ${r(cx + rad)} ${r(cy)}A${r(rad)} ${r(rad)} 0 0 1 ${r(cx - rad)} ${r(cy)}C${r(cx - rad)} ${r(cy - rad * 0.55)} ${r(cx - rad * 0.35)} ${r(k)} ${r(cx)} ${r(tip)}Z`;
}

/** Vertical leaf or grain: two arcs between a top and bottom point. */
export function lens(cx: number, cy: number, len: number, wid: number) {
  const h = len / 2;
  const s = wid / 2;
  const R = (h * h + s * s) / (2 * s);
  return `M${r(cx)} ${r(cy - h)}A${r(R)} ${r(R)} 0 0 1 ${r(cx)} ${r(cy + h)}A${r(R)} ${r(R)} 0 0 1 ${r(cx)} ${r(cy - h)}Z`;
}

/** Round-topped arch, closed along the bottom. */
export function arch(x: number, w: number, top: number, bottom: number) {
  const rad = w / 2;
  return `M${r(x)} ${r(bottom)}V${r(top + rad)}A${r(rad)} ${r(rad)} 0 0 1 ${r(x + w)} ${r(top + rad)}V${r(bottom)}Z`;
}

/** Star or seal: n points alternating between outer and inner radius. */
export function star(cx: number, cy: number, outer: number, inner: number, n: number, start = -90) {
  const pts: number[] = [];
  for (let i = 0; i < n * 2; i++) {
    const rad = i % 2 === 0 ? outer : inner;
    const a = ((start + (i * 180) / n) * Math.PI) / 180;
    pts.push(cx + rad * Math.cos(a), cy + rad * Math.sin(a));
  }
  return poly(...pts);
}

const at = (cx: number, cy: number, rad: number, deg: number) => {
  const a = (deg * Math.PI) / 180;
  return [r(cx + rad * Math.cos(a)), r(cy + rad * Math.sin(a))] as const;
};

const largeArc = (a0: number, a1: number) => ((((a1 - a0) % 360) + 360) % 360 > 180 ? 1 : 0);

/** Open arc for strokes, drawn clockwise from a0 to a1 (degrees, 0 = right, 90 = down). */
export function arcPath(cx: number, cy: number, rad: number, a0: number, a1: number) {
  const [x0, y0] = at(cx, cy, rad, a0);
  const [x1, y1] = at(cx, cy, rad, a1);
  return `M${x0} ${y0}A${r(rad)} ${r(rad)} 0 ${largeArc(a0, a1)} 1 ${x1} ${y1}`;
}

/** Filled band between two radii, clockwise from a0 to a1. */
export function ringArc(cx: number, cy: number, outer: number, inner: number, a0: number, a1: number) {
  const [x0, y0] = at(cx, cy, outer, a0);
  const [x1, y1] = at(cx, cy, outer, a1);
  const [x2, y2] = at(cx, cy, inner, a1);
  const [x3, y3] = at(cx, cy, inner, a0);
  const large = largeArc(a0, a1);
  return `M${x0} ${y0}A${r(outer)} ${r(outer)} 0 ${large} 1 ${x1} ${y1}L${x2} ${y2}A${r(inner)} ${r(inner)} 0 ${large} 0 ${x3} ${y3}Z`;
}

/** Arrowhead sitting on a circle at `deg`, pointing clockwise along it. */
export function arcHead(cx: number, cy: number, rad: number, deg: number, len: number, half: number) {
  const a = (deg * Math.PI) / 180;
  const [bx, by] = [cx + rad * Math.cos(a), cy + rad * Math.sin(a)];
  const [ux, uy] = [-Math.sin(a), Math.cos(a)];
  const [nx, ny] = [Math.cos(a), Math.sin(a)];
  return poly(bx - nx * half, by - ny * half, bx + nx * half, by + ny * half, bx + ux * len, by + uy * len);
}

export const rot = (deg: number, cx = 12, cy = 12) => `rotate(${deg} ${cx} ${cy})`;

export const sc = (s: number, cx = 12, cy = 12) =>
  `translate(${r(cx)} ${r(cy)}) scale(${s}) translate(${r(-cx)} ${r(-cy)})`;

export const mv = (x: number, y: number) => `translate(${x} ${y})`;
