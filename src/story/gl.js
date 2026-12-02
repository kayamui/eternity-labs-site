// Minimal WebGL2 renderer: road lines + glowing point sprites.
// One camera (world rect -> NDC) shared by every scene, so particles can travel
// from the cell map to the city without changing coordinate systems.

const ROAD_VS = `#version 300 es
in vec2 a_pos; in float a_cls;
uniform vec2 u_scale; uniform vec2 u_offset;
out float v_cls;
void main() { v_cls = a_cls; gl_Position = vec4(a_pos * u_scale + u_offset, 0.0, 1.0); }`;

const ROAD_FS = `#version 300 es
precision mediump float;
in float v_cls; uniform float u_alpha; uniform vec3 u_c0; uniform vec3 u_c1; uniform vec3 u_c2; out vec4 o;
void main() {
  vec3 c = v_cls > 1.5 ? u_c2 : (v_cls > 0.5 ? u_c1 : u_c0);
  float a = v_cls > 1.5 ? 0.9 : (v_cls > 0.5 ? 0.85 : 0.6);
  o = vec4(c, a * u_alpha);
}`;

const POINT_VS = `#version 300 es
in vec2 a_pos; in vec4 a_col; in float a_size;
uniform vec2 u_scale; uniform vec2 u_offset; uniform float u_dpr;
out vec4 v_col;
void main() { v_col = a_col; gl_Position = vec4(a_pos * u_scale + u_offset, 0.0, 1.0); gl_PointSize = a_size * u_dpr; }`;

const POINT_FS = `#version 300 es
precision mediump float;
in vec4 v_col; out vec4 o;
void main() {
  float r = length(gl_PointCoord - 0.5);
  float core = smoothstep(0.5, 0.15, r);
  float glow = smoothstep(0.5, 0.0, r) * 0.45;
  float a = v_col.a * max(core, glow);
  if (a < 0.01) discard;
  o = vec4(v_col.rgb, a);
}`;

function compile(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return p;
}

export function createRenderer(canvas) {
  const gl = canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance" });
  if (!gl) return null;

  const roadProg = compile(gl, ROAD_VS, ROAD_FS);
  const pointProg = compile(gl, POINT_VS, POINT_FS);
  const loc = (p, n) => gl.getUniformLocation(p, n);

  // ---- roads (static) ----
  const roadVao = gl.createVertexArray();
  let roadCount = 0;
  function setRoads(xy, cls, count) {
    gl.bindVertexArray(roadVao);
    const b1 = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b1); gl.bufferData(gl.ARRAY_BUFFER, xy, gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(roadProg, "a_pos");
    gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 2, gl.UNSIGNED_SHORT, true, 0, 0);
    const b2 = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b2); gl.bufferData(gl.ARRAY_BUFFER, cls, gl.STATIC_DRAW);
    const aCls = gl.getAttribLocation(roadProg, "a_cls");
    gl.enableVertexAttribArray(aCls); gl.vertexAttribPointer(aCls, 1, gl.UNSIGNED_BYTE, false, 0, 0);
    gl.bindVertexArray(null);
    roadCount = count;
  }

  // ---- points (dynamic): interleaved x, y, r, g, b, a, size ----
  const STRIDE = 7;
  const pointVao = gl.createVertexArray();
  const pointBuf = gl.createBuffer();
  gl.bindVertexArray(pointVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, pointBuf);
  const F = 4;
  const aP = gl.getAttribLocation(pointProg, "a_pos"), aC = gl.getAttribLocation(pointProg, "a_col"), aS = gl.getAttribLocation(pointProg, "a_size");
  gl.enableVertexAttribArray(aP); gl.vertexAttribPointer(aP, 2, gl.FLOAT, false, STRIDE * F, 0);
  gl.enableVertexAttribArray(aC); gl.vertexAttribPointer(aC, 4, gl.FLOAT, false, STRIDE * F, 2 * F);
  gl.enableVertexAttribArray(aS); gl.vertexAttribPointer(aS, 1, gl.FLOAT, false, STRIDE * F, 6 * F);
  gl.bindVertexArray(null);

  // ---- theme: background, road classes, and whether points glow additively ----
  const THEMES = {
    dark: { clear: [13 / 255, 26 / 255, 43 / 255], roads: [[0.17, 0.24, 0.35], [0.24, 0.33, 0.47], [0.94, 0.65, 0.23]], additive: true },
    light: { clear: [243 / 255, 246 / 255, 245 / 255], roads: [[0.74, 0.79, 0.82], [0.55, 0.63, 0.70], [0.80, 0.48, 0.07]], additive: false },
  };
  let theme = THEMES.dark;
  function setTheme(name) { theme = THEMES[name] || THEMES.dark; }

  // ---- camera ----
  let dpr = 1, width = 1, height = 1;
  const cam = { sx: 1, sy: 1, ox: 0, oy: 0 };

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = canvas.clientWidth; height = canvas.clientHeight;
    canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  /**
   * Fit world rect into a screen area given as fractions of the viewport
   * (area = {l, t, r, b} in 0..1, origin top-left), preserving aspect.
   * zoom > 1 magnifies around the rect centre.
   */
  function fit(rect, area, zoom = 1) {
    const aw = (area.r - area.l) * width, ah = (area.b - area.t) * height;
    const k = Math.min(aw / (rect.x1 - rect.x0), ah / (rect.y1 - rect.y0)) * zoom; // px per world unit
    cam.sx = k / (width / 2); cam.sy = k / (height / 2);
    const cxN = ((area.l + area.r) / 2) * 2 - 1;          // area centre in NDC
    const cyN = 1 - ((area.t + area.b) / 2) * 2;
    cam.ox = cxN - ((rect.x0 + rect.x1) / 2) * cam.sx;
    cam.oy = cyN - ((rect.y0 + rect.y1) / 2) * cam.sy;
  }

  function frame({ roadAlpha, points, pointCount }) {
    gl.clearColor(theme.clear[0], theme.clear[1], theme.clear[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);

    if (roadAlpha > 0.001 && roadCount) {
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(roadProg);
      gl.uniform2f(loc(roadProg, "u_scale"), cam.sx, cam.sy);
      gl.uniform2f(loc(roadProg, "u_offset"), cam.ox, cam.oy);
      gl.uniform1f(loc(roadProg, "u_alpha"), roadAlpha);
      gl.uniform3fv(loc(roadProg, "u_c0"), theme.roads[0]);
      gl.uniform3fv(loc(roadProg, "u_c1"), theme.roads[1]);
      gl.uniform3fv(loc(roadProg, "u_c2"), theme.roads[2]);
      gl.bindVertexArray(roadVao);
      gl.drawArrays(gl.LINES, 0, roadCount);
    }

    if (pointCount) {
      // additive glow on the dark ground; plain alpha on light paper
      gl.blendFunc(gl.SRC_ALPHA, theme.additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(pointProg);
      gl.uniform2f(loc(pointProg, "u_scale"), cam.sx, cam.sy);
      gl.uniform2f(loc(pointProg, "u_offset"), cam.ox, cam.oy);
      gl.uniform1f(loc(pointProg, "u_dpr"), dpr);
      gl.bindVertexArray(pointVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, pointBuf);
      gl.bufferData(gl.ARRAY_BUFFER, points.subarray(0, pointCount * STRIDE), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.POINTS, 0, pointCount);
    }
    gl.bindVertexArray(null);
  }

  return { gl, resize, fit, setRoads, frame, setTheme, STRIDE, get width() { return width; }, get height() { return height; } };
}
