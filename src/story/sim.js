// Loads the Sanal İstanbul corridor run produced by tools/convert_sim.py and
// samples vehicle positions at any (fractional) frame with linear interpolation.
// World units: SUMO metres divided by meta.span, so x ∈ [0,1], y ∈ [0, aspect].

const Q = 1 / 65535;

export async function loadSim(base = "/data/") {
  const [meta, simBuf, roadBuf] = await Promise.all([
    fetch(base + "sim.json").then((r) => r.json()),
    fetch(base + "sim.bin").then((r) => r.arrayBuffer()),
    fetch(base + "roads.bin").then((r) => r.arrayBuffer()),
  ]);

  const pos = new Uint16Array(simBuf);
  const nRoad = meta.roadSegments;
  const roadXY = new Uint16Array(roadBuf, 0, nRoad * 4);
  const roadCls = new Uint8Array(roadBuf, nRoad * 8, nRoad);

  // Per-vertex class for gl.LINES (two vertices per segment).
  const roadVertexCls = new Uint8Array(nRoad * 2);
  for (let i = 0; i < nRoad; i++) roadVertexCls[2 * i] = roadVertexCls[2 * i + 1] = roadCls[i];

  // View rectangle around the corridor's signalised junctions, plus padding (≈450 m).
  const pad = 450 / meta.span;
  let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
  for (const l of meta.lights) {
    const x = l.x * Q, y = l.y * Q;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  const view = { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad };

  const n = meta.segments.length;
  const metresPerUnit = meta.span;

  /**
   * Fill out arrays for frame f (fractional).
   * out.x/out.y: world position, out.active: 0/1, out.speed: m/s.
   */
  function sample(f, out) {
    for (let i = 0; i < n; i++) {
      const [start, count, off] = meta.segments[i];
      const local = f - start;
      if (local < 0 || local > count - 1) { out.active[i] = 0; continue; }
      const k = Math.min(Math.floor(local), count - 2);
      const t = local - k;
      const a = 2 * (off + k), b = a + 2;
      const ax = pos[a] * Q, ay = pos[a + 1] * Q, bx = pos[b] * Q, by = pos[b + 1] * Q;
      out.x[i] = ax + (bx - ax) * t;
      out.y[i] = ay + (by - ay) * t;
      out.speed[i] = Math.hypot(bx - ax, by - ay) * metresPerUnit / meta.frameSeconds;
      out.active[i] = 1;
    }
  }

  function lightStates(f) {
    const fi = Math.max(0, Math.min(meta.frames - 1, Math.round(f)));
    return meta.lights.map((l) => ({ x: l.x * Q, y: l.y * Q, state: l.states[fi] }));
  }

  return {
    meta, n, view, sample, lightStates,
    roads: { xy: roadXY, cls: roadVertexCls, count: nRoad * 2 },
    ambulance: meta.ambulance,
    ambulanceFrames: meta.ambulanceFrames,
  };
}

export function makeSampleBuffers(n) {
  return { x: new Float32Array(n), y: new Float32Array(n), speed: new Float32Array(n), active: new Uint8Array(n) };
}
