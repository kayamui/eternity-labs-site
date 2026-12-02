// Procedural single-cell map in the style of a UMAP embedding: a handful of
// anisotropic clusters plus sparse "trajectory" bridges between related ones.
// It is illustrative, generated deterministically in the browser, and labelled
// as such on the page.

function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rand) {
  const u = 1 - rand(), v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// Cluster palette: teal family with a few cooler and violet accents (cell types).
const PALETTE = [
  [0.25, 0.82, 0.76], [0.36, 0.73, 0.94], [0.55, 0.62, 0.98], [0.30, 0.90, 0.62],
  [0.62, 0.85, 0.90], [0.74, 0.58, 0.95], [0.20, 0.68, 0.70], [0.45, 0.88, 0.85],
];

/**
 * Generate n points inside rect {x0,y0,x1,y1}.
 * Returns {cluster:Float32Array(2n), cloud:Float32Array(2n), color:Float32Array(3n), group:Uint8Array(n)}
 */
export function generateCells(n, rect, seed = 1907) {
  const rand = mulberry32(seed);
  const cx = (rect.x0 + rect.x1) / 2, cy = (rect.y0 + rect.y1) / 2;
  const R = Math.min(rect.x1 - rect.x0, rect.y1 - rect.y0) / 2;

  // Eight clusters on a loose ring, with shape and population variation.
  const clusters = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + (rand() - 0.5) * 0.6;
    const r = R * (0.38 + rand() * 0.42);
    clusters.push({
      x: cx + Math.cos(a) * r * 1.35, y: cy + Math.sin(a) * r,
      sx: R * (0.07 + rand() * 0.09), sy: R * (0.05 + rand() * 0.07),
      rot: rand() * Math.PI, w: 0.5 + rand(),
    });
  }
  const bridges = [[0, 1], [1, 2], [3, 4], [5, 6], [2, 7]];
  const totalW = clusters.reduce((s, c) => s + c.w, 0);

  const cluster = new Float32Array(2 * n), cloud = new Float32Array(2 * n);
  const color = new Float32Array(3 * n), group = new Uint8Array(n);

  for (let i = 0; i < n; i++) {
    let x, y, g;
    const roll = rand();
    if (roll < 0.06) {
      // trajectory bridge between two related clusters
      const [a, b] = bridges[Math.floor(rand() * bridges.length)];
      const t = rand(), A = clusters[a], B = clusters[b];
      x = A.x + (B.x - A.x) * t + gauss(rand) * R * 0.025;
      y = A.y + (B.y - A.y) * t + gauss(rand) * R * 0.025;
      g = t < 0.5 ? a : b;
    } else {
      let pick = rand() * totalW; g = 0;
      while (pick > clusters[g].w && g < clusters.length - 1) { pick -= clusters[g].w; g++; }
      const c = clusters[g];
      const u = gauss(rand) * c.sx, v = gauss(rand) * c.sy;
      x = c.x + u * Math.cos(c.rot) - v * Math.sin(c.rot);
      y = c.y + u * Math.sin(c.rot) + v * Math.cos(c.rot);
    }
    cluster[2 * i] = x; cluster[2 * i + 1] = y;

    // Unordered starting cloud: a soft disc the clusters condense out of.
    const ang = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * R * 1.3;
    cloud[2 * i] = cx + Math.cos(ang) * rr * 1.4; cloud[2 * i + 1] = cy + Math.sin(ang) * rr;

    const p = PALETTE[g % PALETTE.length];
    color[3 * i] = p[0]; color[3 * i + 1] = p[1]; color[3 * i + 2] = p[2];
    group[i] = g;
  }
  return { cluster, cloud, color, group };
}
