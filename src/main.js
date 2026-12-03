import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { createRenderer } from "./story/gl.js";
import { loadSim, makeSampleBuffers } from "./story/sim.js";
import { generateCells } from "./story/cells.js";
import { lightColor } from "./story/lights.js";

gsap.registerPlugin(ScrollTrigger);

const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------------------------------------------------------------- smooth scroll
if (!reduced) {
  const lenis = new Lenis({ lerp: 0.09 });
  lenis.on("scroll", ScrollTrigger.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
  document.querySelectorAll('a[href^="#"]').forEach((a) =>
    a.addEventListener("click", (e) => {
      const id = a.getAttribute("href");
      if (id.length > 1 && document.querySelector(id)) { e.preventDefault(); lenis.scrollTo(id, { offset: -56 }); }
    }));
}

// ---------------------------------------------------------------- helpers
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const rise = (p, a, b) => clamp01((p - a) / (b - a));
const ease = (t) => t * t * (3 - 2 * t);                    // smoothstep
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const mix = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------- story progress
let progress = 0;
ScrollTrigger.create({
  trigger: "#story", start: "top top", end: "bottom bottom",
  onUpdate: (self) => { progress = self.progress; },
});

const panels = [...document.querySelectorAll(".panel")].map((el) => ({
  el, r: el.dataset.fade.split(",").map(Number),
}));
const scaleItems = [...document.querySelectorAll(".scale li")];

function updatePanels(p) {
  for (const { el, r } of panels) {
    const o = rise(p, r[0], r[1]) * (1 - rise(p, r[2], r[3]));
    el.style.opacity = o.toFixed(3);
    el.style.visibility = o > 0.01 ? "visible" : "hidden";
    if (!el.classList.contains("panel-zoom")) el.style.transform = `translateY(${((1 - o) * 18).toFixed(1)}px)`;
  }
  // Scale ruler: cell → patient → health system → city, passing through the zoom.
  const idx = p < 0.45 ? 0 : p < 0.5 ? 1 : p < 0.56 ? 2 : 3;
  scaleItems.forEach((li, i) => li.classList.toggle("is-active", i === idx));
}

// ---------------------------------------------------------------- stage
const canvas = document.getElementById("stage-canvas");
const renderer = createRenderer(canvas);
const toggle = document.getElementById("sim-toggle");
const storyEl = document.getElementById("story");
const T = storyEl.dataset;                      // translated strings: waiting, enRoute, arrived, pause, play
const locale = document.documentElement.lang || "en";
let theme = document.documentElement.dataset.theme === "light" ? "light" : "dark";

// Vehicle colours per theme: stopped, slow, moving.
const VEHICLE = {
  dark: { stop: [0.9, 0.28, 0.3], slow: [0.95, 0.79, 0.3], move: [0.3, 0.86, 0.38], amb: [0.9, 0.28, 0.3] },
  light: { stop: [0.78, 0.17, 0.2], slow: [0.8, 0.55, 0.02], move: [0.1, 0.56, 0.3], amb: [0.78, 0.13, 0.17] },
};
const roVehicles = document.getElementById("ro-vehicles");
const roAmbulance = document.getElementById("ro-ambulance");

let sim = null, cells = null, buf = null, points = null, delays = null;
let simFrame = 0, simLo = 0, simHi = 0, paused = reduced, stageVisible = true;
const SPEEDUP = 8;

// Where on screen the scene is drawn (fractions of the viewport).
// Desktop: right-hand side. Phone: below the hero text at first, then the top half
// once the bottom-anchored cards take over, so text and particles never overlap.
const DESKTOP_AREA = { l: 0.38, t: 0.1, r: 0.9, b: 0.95 };
const PHONE_HERO = { l: 0.12, t: 0.68, r: 0.88, b: 0.97 };
const PHONE_STORY = { l: 0.04, t: 0.13, r: 0.96, b: 0.5 };
// The hero's height depends on the language (German headlines run to five lines),
// so the cloud starts just below wherever the hero buttons actually end.
function measureHero() {
  const panel = document.querySelector(".panel-hero"), actions = panel?.querySelector(".hero-actions");
  if (!actions) return;
  const bottom = panel.offsetTop + actions.offsetTop + actions.offsetHeight;
  PHONE_HERO.t = Math.min(0.82, bottom / window.innerHeight + 0.04);
}
function areaFor(w, p) {
  if (w > 860) return DESKTOP_AREA;
  const k = easeInOut(rise(p, 0.14, 0.22));        // move up only once the hero has faded
  const a = {};
  for (const side of ["l", "t", "r", "b"]) a[side] = mix(PHONE_HERO[side], PHONE_STORY[side], k);
  return a;
}

function fmt(sec) {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

async function init() {
  if (!renderer) { document.body.classList.add("no-webgl"); return; }
  renderer.resize();
  renderer.setTheme(theme);
  sim = await loadSim();
  renderer.setRoads(sim.roads.xy, sim.roads.cls, sim.roads.count);

  // Cells condense inside the central part of the corridor view, so the
  // zoom-out to the city reads as the same space growing.
  const v = sim.view, cx = (v.x0 + v.x1) / 2, cy = (v.y0 + v.y1) / 2;
  const hw = (v.x1 - v.x0) * 0.3, hh = (v.y1 - v.y0) * 0.3;
  cells = generateCells(sim.n, { x0: cx - hw, y0: cy - hh, x1: cx + hw, y1: cy + hh });
  buf = makeSampleBuffers(sim.n);
  points = new Float32Array((sim.n + 1 + sim.meta.lights.length) * renderer.STRIDE);
  delays = new Float32Array(sim.n).map((_, i) => ((i * 2654435761) % 1000) / 1000 * 0.35);

  const [a0, a1] = sim.ambulanceFrames;
  simLo = Math.max(0, a0 - 3); simHi = Math.min(sim.meta.frames - 1, a1 + 15);
  simFrame = reduced ? a0 + (a1 - a0) * 0.5 : simLo;

  measureHero();
  document.fonts?.ready.then(measureHero);          // headline height changes once web fonts load
  window.addEventListener("resize", () => { renderer.resize(); measureHero(); });
  new IntersectionObserver(([e]) => { stageVisible = e.isIntersecting; }).observe(document.getElementById("story"));
  gsap.ticker.add(tick);
}

let lastReadout = 0;
function tick(time, deltaMs) {
  const p = progress;
  updatePanels(p);
  if (!sim || !stageVisible) return;

  const dt = Math.min(deltaMs, 50) / 1000;
  const playing = !paused && p > 0.6;
  if (playing) {
    simFrame += (dt * SPEEDUP) / sim.meta.frameSeconds;
    if (simFrame > simHi) simFrame = simLo;
  }
  sim.sample(simFrame, buf);

  const form = ease(rise(p, 0.0, 0.16));          // cloud → clusters
  const morph = rise(p, 0.42, 0.64);              // clusters → vehicles
  const roadAlpha = ease(rise(p, 0.5, 0.66));
  const zoom = mix(1.18, 1.0, easeInOut(morph));

  renderer.fit(sim.view, areaFor(renderer.width, p), zoom);

  const S = renderer.STRIDE, n = sim.n, amb = sim.ambulance;
  const V = VEHICLE[theme], light = theme === "light";
  const cellK = light ? 0.55 : 1;                 // darker cell palette on light paper
  const breathe = reduced ? 0 : 1;
  const v = sim.view, wob = (v.x1 - v.x0) * 0.0025;
  let k = 0, active = 0;

  for (let i = 0; i < n; i++) {
    const cxp = mix(cells.cloud[2 * i], cells.cluster[2 * i], form) + Math.sin(time * 0.7 + i) * wob * breathe;
    const cyp = mix(cells.cloud[2 * i + 1], cells.cluster[2 * i + 1], form) + Math.cos(time * 0.6 + i * 1.3) * wob * breathe;
    const m = easeInOut(clamp01((morph - delays[i]) / 0.65));
    const on = buf.active[i] === 1;
    if (on && p > 0.6) active++;

    let r = cells.color[3 * i] * cellK, g = cells.color[3 * i + 1] * cellK, b = cells.color[3 * i + 2] * cellK;
    let a = light ? 0.9 : 0.85, size = 4.2, x = cxp, y = cyp;

    if (on) {
      x = mix(cxp, buf.x[i], m); y = mix(cyp, buf.y[i], m);
      const s = buf.speed[i];
      const c = s < 1.5 ? V.stop : s < 6 ? V.slow : V.move;
      const cr = c[0], cg = c[1], cb = c[2];
      r = mix(r, cr, m); g = mix(g, cg, m); b = mix(b, cb, m);
      a = mix(0.85, light ? 1 : (s < 1.5 ? 0.7 : 0.9), m);
      size = mix(4.2, light ? 3.9 : 3.3, m);
    } else {
      a = 0.85 * (1 - m);                          // cells without a vehicle fade away
    }
    if (i === amb && on) { r = mix(r, V.amb[0], m); g = mix(g, V.amb[1], m); b = mix(b, V.amb[2], m); a = 1; size = mix(4.2, 9, m); }

    points[k++] = x; points[k++] = y; points[k++] = r; points[k++] = g; points[k++] = b; points[k++] = a; points[k++] = size;
  }

  let count = n;
  if (amb != null && buf.active[amb] && morph > 0.9) {         // pulsing halo around the ambulance
    const pulse = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(time * 4);
    points[k++] = buf.x[amb]; points[k++] = buf.y[amb];
    points[k++] = V.amb[0]; points[k++] = V.amb[1]; points[k++] = V.amb[2]; points[k++] = (light ? 0.12 : 0.18) + 0.12 * pulse; points[k++] = 26 + 8 * pulse;
    count++;
  }
  if (roadAlpha > 0.05) {
    for (const l of sim.lightStates(simFrame)) {
      const c = lightColor(l.state);
      if (!c) continue;
      points[k++] = l.x; points[k++] = l.y; points[k++] = c[0]; points[k++] = c[1]; points[k++] = c[2]; points[k++] = roadAlpha; points[k++] = 7;
      count++;
    }
  }

  renderer.frame({ roadAlpha, points, pointCount: count });

  if (time - lastReadout > 0.25 && p > 0.6) {
    lastReadout = time;
    roVehicles.textContent = active.toLocaleString(locale);
    const [a0, a1] = sim.ambulanceFrames, fs = sim.meta.frameSeconds;
    roAmbulance.textContent = simFrame < a0 ? T.waiting
      : simFrame <= a1 ? T.enRoute.replace("{t}", fmt((simFrame - a0) * fs))
      : T.arrived.replace("{t}", fmt((a1 - a0) * fs));
  }
}

// ---------------------------------------------------------------- controls
if (reduced) toggle.hidden = true;
toggle.addEventListener("click", () => {
  paused = !paused;
  toggle.setAttribute("aria-pressed", String(paused));
  toggle.textContent = paused ? T.play : T.pause;
});

// Theme switch: remembered per browser; the canvas re-colours on the next frame.
const themeBtn = document.querySelector(".theme-toggle");
function applyTheme(next) {
  theme = next;
  document.documentElement.dataset.theme = next;
  renderer?.setTheme(next);
  themeBtn.setAttribute("aria-label", next === "dark" ? themeBtn.dataset.labelLight : themeBtn.dataset.labelDark);
}
applyTheme(theme);
themeBtn.addEventListener("click", () => {
  const next = theme === "dark" ? "light" : "dark";
  localStorage.setItem("theme", next);
  applyTheme(next);
});

// Close the language menu when clicking elsewhere.
const langMenu = document.querySelector(".lang");
document.addEventListener("click", (e) => { if (langMenu.open && !langMenu.contains(e.target)) langMenu.open = false; });

// Background video plays only while visible, and never for reduced motion.
const flowVideo = document.querySelector(".flow-video");
if (flowVideo && !reduced) {
  new IntersectionObserver(([e]) => {
    if (e.isIntersecting) { flowVideo.preload = "auto"; flowVideo.play().catch(() => {}); } else flowVideo.pause();
  }, { threshold: 0.15 }).observe(flowVideo);
}

// ---------------------------------------------------------------- contact form
// Submitted with fetch so the visitor keeps their place in the scroll story. Without
// JavaScript the form still posts normally and Web3Forms redirects back with ?sent=1.
const form = document.getElementById("contact-form");
const formStatus = form.querySelector(".form-status");
const formButton = form.querySelector('button[type="submit"]');
const formLabel = formButton.textContent;

function showStatus(message, isError) {
  formStatus.textContent = message;
  formStatus.classList.toggle("is-error", isError);
  formStatus.hidden = false;
}

// "Request a demo" / "Request the deck" open the form with the matching topic chosen.
document.querySelectorAll("a[data-topic]").forEach((a) =>
  a.addEventListener("click", () => { form.elements.topic.value = a.dataset.topic; }));

// Back from the no-JavaScript fallback: confirm, then drop ?sent=1 so a reload doesn't repeat it.
if (new URLSearchParams(location.search).has("sent")) {
  showStatus(form.dataset.sent, false);
  history.replaceState(null, "", location.pathname + location.hash);
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  formButton.disabled = true;
  formButton.textContent = form.dataset.sending;
  formStatus.hidden = true;
  try {
    const res = await fetch(form.action, {
      method: "POST", headers: { Accept: "application/json" }, body: new FormData(form),
    });
    const data = await res.json().catch(() => ({}));
    // Web3Forms can answer 200 with success:false (spam check, rate limit), so require both.
    if (res.ok && data.success) {
      const topic = form.elements.topic.value;
      form.reset();                                 // clear fields, prevent a double send
      form.elements.topic.value = topic;            // but keep the chosen topic
      showStatus(form.dataset.sent, false);
    } else {
      showStatus(form.dataset.error, true);         // keep what they typed so they can copy it
    }
  } catch {
    showStatus(form.dataset.error, true);
  } finally {
    formButton.disabled = false;
    formButton.textContent = formLabel;
  }
});

init();
