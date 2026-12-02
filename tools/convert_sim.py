"""Convert the Sanal İstanbul SUMO corridor run into compact browser assets.

Input  (Sanal İstanbul SUMO run):  positions.npz, scene.json
Output (public/data/):
  sim.json   metadata: frame step, bbox, per-vehicle segments, corridor lights
  sim.bin    Uint16 x,y pairs for every active vehicle sample (segment-major)
  roads.bin  Uint16 x1,y1,x2,y2 per road segment, followed by one Uint8 class each

Usage:  python tools/convert_sim.py <dir-with-positions.npz-and-scene.json>
Coordinates are SUMO metres, quantised to 0..65535 over the scene bbox.
"""
import json
import pathlib
import sys

import numpy as np

STEP = 4  # keep every 4th frame: 0.5 s -> 2 s per stored frame; the browser interpolates

src = pathlib.Path(sys.argv[1])
out = pathlib.Path(__file__).resolve().parent.parent / "public" / "data"
out.mkdir(parents=True, exist_ok=True)

z = np.load(src / "positions.npz", allow_pickle=False)
arr, ids, times = z["arr"], [str(i) for i in z["ids"]], z["times"]
scene = json.loads((src / "scene.json").read_text(encoding="utf-8"))

(bx0, by0), (bx1, by1) = scene["bbox"]
span = max(bx1 - bx0, by1 - by0)


def q(x, y):
    """Quantise metres to uint16 over a square span (keeps aspect ratio)."""
    return (np.clip((x - bx0) / span * 65535, 0, 65535).astype(np.uint16),
            np.clip((y - by0) / span * 65535, 0, 65535).astype(np.uint16))


frames = arr[::STEP]                     # (F, N, 4)
ftimes = times[::STEP]
F = len(ftimes)

# ---- vehicles: contiguous active runs become segments --------------------
segments, chunks, offset = [], [], 0
amb_seg = None
for vi, vid in enumerate(ids):
    active = ~np.isnan(frames[:, vi, 0])
    if not active.any():
        continue
    idx = np.flatnonzero(active)
    runs = np.split(idx, np.flatnonzero(np.diff(idx) != 1) + 1)
    for run in runs:
        if len(run) < 2:
            continue
        xs, ys = q(frames[run, vi, 0], frames[run, vi, 1])
        chunks.append(np.stack([xs, ys], axis=1).reshape(-1))
        if vid == "AMB112":
            amb_seg = len(segments)
        segments.append([int(run[0]), int(len(run)), offset])
        offset += len(run)

pos = np.concatenate(chunks).astype("<u2")
(out / "sim.bin").write_bytes(pos.tobytes())

# ---- roads: line segments + class (0 minor, 1 major, 2 corridor) ----------
seg_xy, seg_cls = [], []
for e in scene["edges"]:
    pts = np.asarray(e["shape"], dtype=np.float64)
    if len(pts) < 2:
        continue
    cls = 2 if e["cor"] else (1 if e["prio"] >= 6 else 0)
    xs, ys = q(pts[:, 0], pts[:, 1])
    for i in range(len(pts) - 1):
        seg_xy.append((xs[i], ys[i], xs[i + 1], ys[i + 1]))
        seg_cls.append(cls)
roads = np.asarray(seg_xy, dtype="<u2").reshape(-1).tobytes() + np.asarray(seg_cls, dtype=np.uint8).tobytes()
(out / "roads.bin").write_bytes(roads)

# ---- corridor traffic lights: position + raw SUMO state per stored frame --
lights = []
for k in scene["cor_tls"]:
    x, y = scene["tls_geo"][k]
    qx, qy = q(np.array([x]), np.array([y]))
    states = [scene["tls"][fi * STEP].get(k, "") for fi in range(F)]
    lights.append({"x": int(qx[0]), "y": int(qy[0]), "states": states})

t0 = float(ftimes[0])
meta = {
    "source": "Sanal İstanbul, Üsküdar–Acıbadem corridor, SUMO 1.28, first (uncalibrated) model",
    "frames": F,
    "frameSeconds": float(ftimes[1] - ftimes[0]),
    "span": span,
    "aspect": (by1 - by0) / span,
    "segments": segments,          # [startFrame, count, offset into sim.bin pairs]
    "ambulance": amb_seg,
    "ambulanceFrames": [round((scene["amb_t0"] - t0) / (ftimes[1] - ftimes[0])),
                        round((scene["amb_t1"] - t0) / (ftimes[1] - ftimes[0]))],
    "roadSegments": len(seg_cls),
    "lights": lights,
}
(out / "sim.json").write_text(json.dumps(meta, separators=(",", ":")), encoding="utf-8")

kb = lambda p: (out / p).stat().st_size / 1024
print(f"frames {F} | segments {len(segments)} (ambulance #{amb_seg}) | samples {offset}")
print(f"sim.bin {kb('sim.bin'):.0f} KB | roads.bin {kb('roads.bin'):.0f} KB ({len(seg_cls)} segs) | sim.json {kb('sim.json'):.0f} KB")
