# eternity-labs.net

Company website for Eternity Labs. Static site (Vite), no server, no third-party requests:
fonts, video and simulation data are all self-hosted.

## Run locally

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # static output in dist/
npm run preview    # serve dist/ locally
```

## Structure

| Path | What it is |
|---|---|
| `index.html` | English page (Turkish version: planned at `tr/index.html`) |
| `src/main.js` | Smooth scroll (Lenis), scroll progress (GSAP ScrollTrigger), story loop |
| `src/story/gl.js` | WebGL2 renderer: road lines and glowing point sprites, one shared camera |
| `src/story/cells.js` | Procedural single-cell map (illustrative, deterministic) |
| `src/story/sim.js` | Loads and interpolates the Sanal İstanbul corridor run |
| `src/story/lights.js` | Traffic-light colour rule for corridor junctions |
| `tools/convert_sim.py` | Converts SUMO output (`positions.npz`, `scene.json`) into `public/data/*` |
| `public/media/` | Web-compressed video and images (see credits in the footer) |
| `public/fonts/` | IBM Plex Sans + Condensed, Latin and Latin Extended (Turkish), OFL licence included |

## Regenerating the simulation data

Input: the Sanal İstanbul SUMO corridor run (`positions.npz` and `scene.json`).

```bash
python tools/convert_sim.py path/to/koridor/sim     # needs numpy
```

Output: `sim.bin` (~560 KB), `roads.bin` (~130 KB), `sim.json` (~80 KB); about 550 KB gzipped in total.

## Deploying

Every push to `main` builds and deploys to GitHub Pages (`.github/workflows/deploy.yml`).
Custom domain `eternity-labs.net` is set in the repository's Pages settings; DNS is managed at Spaceship
(apex A/AAAA records to GitHub Pages, `www` CNAME to `kayamui.github.io`).

## Content notes

- Use only verified figures; the corridor model is labelled as a first, uncalibrated model.
- Record the licence and credit of every new image or video in the footer.
- `contact@eternity-labs.net` needs a mailbox or forwarding at the registrar.
