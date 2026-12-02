// Spectral Drape (光谱点阵帷幕) — DeepSeek Harness browser skin.
//
// The drape is a WebGL point cloud: a regular dot grid draped over a folding
// surface, projected through a tilted camera. Dot size and colour follow the
// surface lighting; ridges compress into bright threads, panels folding away
// fall into shadow. Pointer movement pushes the cloth, clicks send out rings.
//
// Mount strategy follows the proven skin pattern used by community DSH skins:
// a fixed full-window surface inserted just before #root, plus translucent
// shell tokens so the app frame lets it through. Everything is removed again
// on ctx disposal.
window.__ModuleLoader__.load({
  id: 'dsh-spectral-drape',
  factory(require) {
    var module = { exports: {} };
    var exports = module.exports;

    const NS = 'sdrape';
    const LS_KEY = 'dsh-spectral-drape:params';
    const LS_ON = 'dsh-spectral-drape:enabled';

    const DEFAULTS = Object.freeze({
      schema: 7,
      baseColor: '#6d4aff',
      hiColor: '#e9e2ff',
      bgColor: '#08090c',
      density: 2.0,
      pointSize: 0.62,
      softness: 0.55,
      brightness: 1,
      colorShift: 0.3,
      dprCap: 2,
      threads: 1.2,
      amplitude: 1.35,
      frequency: 0.6,
      width: 2.2,
      depth: 1.05,
      seed: 0,
      foldB: 0.15,
      dent: 0.42,
      rough: 0.65,
      pitch: -44,
      yaw: -26,
      roll: 0,
      zoom: 1,
      speed: 0.7,
      rippleStrength: 0.9,
      intro: 0,
      quality: 1,
      fpsCap: 60,
      wander: 0,
      // low / mid / high: internal buffer + point budget. mid is the default:
      // the low tier was sharp enough to be unreadable on a normal screen.
      preset: 'mid',
      // 'auto' uses WebGL and drops to the Canvas 2D renderer when WebGL is
      // unavailable or dies; 'webgl' / '2d' pin one renderer (testing, and a
      // machine whose GPU stack is known to be broken).
      renderer: 'auto',
    });

    // [key, label, min, max, sliderStep, fineStep, section]
    const SLIDERS = [
      ['density', '密度', 0.4, 2.2, 0.001, 0.01, 'dots'],
      ['pointSize', '点大小', 0.15, 1.2, 0.001, 0.01, 'dots'],
      ['softness', '柔和度', 0, 1, 0.001, 0.01, 'dots'],
      ['brightness', '亮度', 0.2, 1.8, 0.001, 0.01, 'dots'],
      ['colorShift', '色彩偏移', 0, 1, 0.001, 0.01, 'dots'],
      ['dprCap', '像素比上限', 1, 3, 0.01, 0.05, 'dots'],
      ['threads', '丝束', 0.2, 2.4, 0.001, 0.01, 'fold'],
      ['amplitude', '振幅', 0, 2.2, 0.001, 0.01, 'fold'],
      ['frequency', '频率', 0.2, 3, 0.001, 0.01, 'fold'],
      ['width', '宽度', 0.3, 3.2, 0.001, 0.01, 'fold'],
      ['depth', '深度', 0, 1.6, 0.001, 0.01, 'fold'],
      ['seed', '种子', 0, 10, 0.01, 0.05, 'fold'],
      ['foldB', '交叉褶', 0, 1.2, 0.001, 0.01, 'fold'],
      ['dent', '坑洞', 0, 1.2, 0.001, 0.01, 'fold'],
      ['rough', '不规则', 0, 1, 0.001, 0.01, 'fold'],
      ['pitch', '俯仰', -80, 80, 0.1, 1, 'fold'],
      ['yaw', '偏航', -80, 80, 0.1, 1, 'fold'],
      ['roll', '旋转', -180, 180, 0.1, 1, 'fold'],
      ['zoom', '缩放', 0.55, 2, 0.001, 0.01, 'fold'],
      ['speed', '演化速度', 0, 2, 0.001, 0.01, 'motion'],
      ['rippleStrength', '涟漪力度', 0, 2, 0.001, 0.01, 'motion'],
      ['quality', '渲染精度', 0.5, 1.5, 0.01, 0.05, 'perf'],
      ['fpsCap', '帧率上限', 24, 60, 1, 1, 'perf'],
    ];

    const ANGLE_KEYS = new Set(['pitch', 'yaw', 'roll']);
    const metaOf = (key) => SLIDERS.find((s) => s[0] === key);
    const fmt = (key, value) => {
      if (ANGLE_KEYS.has(key)) return Number(value).toFixed(0);
      if (key === 'fpsCap') return String(Math.round(value));
      return Number(value).toFixed(2);
    };

    const SECTIONS = { dots: '点阵与颜色', fold: '褶皱与视角', motion: '速度与交互', perf: '性能' };

    // Three tiers instead of one squeezed low tier. 'budget' is the internal
    // pixel count for WebGL (CSS scales the canvas up), 'points' the dot cap.
    const PRESETS = Object.freeze({
      low:  { label: '低配', budget: 640000,  points: 24000 },
      mid:  { label: '中配', budget: 1400000, points: 46000 },
      high: { label: '高配', budget: 2400000, points: 62000 },
    });
    const presetOf = (p) => PRESETS[p && p.preset] || PRESETS.mid;

    // Density used to be a raw grid multiplier, so anything above ~1 was
    // swallowed by the point cap and the slider looked dead. Now the slider
    // maps across the whole point budget at any window aspect.
    const DENSITY_MIN = 0.4, DENSITY_MAX = 2.2;
    function gridForDensity(density, aspect, maxPts) {
      const d = Math.min(DENSITY_MAX, Math.max(DENSITY_MIN, density));
      const s = (d - DENSITY_MIN) / (DENSITY_MAX - DENSITY_MIN);
      const pts = Math.max(900, Math.round(maxPts * Math.pow(s, 1.55)));
      let rows = Math.max(8, Math.round(Math.sqrt(pts / Math.max(0.35, aspect))));
      let cols = Math.max(8, Math.round(pts / rows));
      return { cols, rows };
    }

    function clamp(value, min, max, fallback) {
      const n = Number(value);
      if (!Number.isFinite(n)) return fallback;
      return Math.min(max, Math.max(min, n));
    }

    function normalize(raw) {
      const out = { ...DEFAULTS };
      if (!raw || typeof raw !== 'object') return out;
      for (const key of Object.keys(DEFAULTS)) {
        if (key === 'baseColor' || key === 'hiColor' || key === 'bgColor') {
          if (typeof raw[key] === 'string' && /^#[0-9a-f]{6}$/i.test(raw[key])) out[key] = raw[key];
          continue;
        }
        if (key === 'wander') { out.wander = raw.wander > 0.5 ? 1 : 0; continue; }
        if (key === 'intro') { out.intro = raw.intro > 0.5 ? 1 : 0; continue; }
        if (key === 'preset') {
          out.preset = (raw.preset === 'low' || raw.preset === 'high') ? raw.preset : 'mid';
          continue;
        }
        if (key === 'renderer') {
          out.renderer = (raw.renderer === 'webgl' || raw.renderer === '2d') ? raw.renderer : 'auto';
          continue;
        }
        const meta = metaOf(key);
        if (meta) out[key] = clamp(raw[key], meta[2], meta[3], DEFAULTS[key]);
      }
      return out;
    }

      const colorCache = new Map();
      function hex2rgb(hex) {
        const hit = colorCache.get(hex);
        if (hit) return hit;
        const rgb = hex2rgbRaw(hex);
        colorCache.set(hex, rgb);
        return rgb;
      }
      function hex2rgbRaw(hex) {
      const n = parseInt(hex.slice(1), 16);
      return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    }

    // ---------------------------------------------------------------- shaders
    const VS = `
precision highp float;
attribute vec2 aGrid;
uniform vec2  uRes;
uniform float uPointSize, uSoftness, uBrightness, uColorShift;
uniform float uThreads, uAmp, uFreq, uWidth, uDepth, uSeed, uPit, uDent, uRough;
uniform float uPitch, uYaw, uRoll, uZoom;
uniform float uTime, uSpeed, uRawTime;
uniform vec3  uBase, uHi;
uniform vec3  uMouse;
uniform vec4  uRipples[10];
uniform int   uRippleCount;
varying vec3  vCol;
varying float vAlpha;

// interaction-only displacement: pointer bump + click ripples.
// Uses raw (unscaled) time: ripple ages must not be squeezed by the flow speed.
float rippleField(vec2 p, float ti){
  vec2 dm = p - uMouse.xy;
  float f = uMouse.z * 0.55 * exp(-dot(dm,dm)*1.8);
  for (int i=0;i<10;i++){
    if (i>=uRippleCount) break;
    vec4 r = uRipples[i];
    float age = ti - r.z;
    if (age < 0.0 || age > 2.6) continue;
    float d = length(p - r.xy);
    // one crest per click: a single expanding ring. Ripples from earlier
    // clicks stay in the field, so a new ring crosses the old ones and the
    // crests superpose where the fronts meet (interference), instead of one
    // click spraying three concentric rings.
    float front = age * 2.55;
    float crest = exp(-pow((d - front)*6.4, 2.0));
    f += crest * exp(-age*1.35) * r.w * 1.25;
  }
  return f;
}

// Second fold system at a different angle: crinkles in many directions,
// so dark hollows appear naturally between folds instead of stamped craters.
float foldLayer2(vec2 p, float t){
  float a = sin(dot(p, vec2(0.56, 0.83)) * uFreq * 1.55
              + 0.55*sin(p.x*1.2 + t*0.10) + uSeed*3.0);
  float b = sin(dot(p, vec2(-0.83, 0.56)) * uFreq * 2.10
              - 0.40*sin(p.y*1.5 - t*0.08) + uSeed*1.7);
  return 0.78*a + 0.40*b;
}

// Dune field: long ridges with a gentle windward face and a steep lee face,
// wandering across the cloth. Deep hollows sit between the ridges.
float hash21(vec2 p){
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}

float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f*f*(3.0 - 2.0*f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// Irregular pits instead of regular dunes: a warped low-frequency field decides
// where the cloth sags, a second field cuts isolated deep hollows. Nothing
// repeats like the old sin ridges, so the depth changes hollow to hollow.
float pitField(vec2 p, float rough, float t){
  vec2 q = p*0.78 + uSeed*1.3;
  // the field travels slowly, and the warp that shapes it drifts at a
  // different rate: hollows deform in place instead of bobbing up and down
  q += vec2(sin(t*0.006), cos(t*0.004)) * (0.5 + 0.5*rough);
  // one noise sample split into a two-axis warp: same look, half the cost
  float w = vnoise(q*0.55 + vec2(3.1 + t*0.0035, 9.7 + t*0.003)) - 0.5;
  q += w * (0.55 + 1.5*rough) * vec2(0.92, -0.72);
  float broad = vnoise(q*0.85 + vec2(1.7 + t*0.002, 4.4 - t*0.0013));
  float pits  = vnoise(q*1.75 + vec2(21.0 - t*0.0016, 3.0 + t*0.002));
  // every hollow gets its own depth instead of one stamped value...
  float depth = (0.35 + 1.45 * broad) * (0.55 + 0.9 * rough);
  // ...and a wide, squared falloff, so the hollow eases in over the whole
  // noise range instead of ending on a crater rim
  float hollow = 1.0 - smoothstep(0.08, 0.88, pits);
  hollow *= hollow;
  return (broad - 0.5) * 1.2 - hollow * depth;
}

// The hollow's own contribution, so its floor can be shaded by real depth.
float pitFieldVal(vec2 p, float t){
  return uDent > 0.001 ? uDent * pitField(p, uRough, t) : 0.0;
}

float height(vec2 p, float t, float ti){
  float warp  = 0.55*sin(p.y*uFreq*0.30 + t*0.045 + uSeed*2.0);
  float mainF = sin(p.x*uFreq*0.95 + warp + uSeed*2.0
                    + uRough*0.85*sin(p.y*0.63 + p.x*0.41 + t*0.017));
  float cross = sin(p.y*uFreq*0.55 - t*0.050 + uSeed*3.0);
  float ribs  = sin(p.x*uThreads*6.0 + p.y*0.35 + t*0.025 + uSeed);
  float h = 0.95*mainF + 0.24*cross + 0.022*ribs;
  h += 0.22*sin((p.x*0.3 + p.y*0.7)*uFreq*0.7 + t*0.055 + uSeed*1.3);
  h += uPit * foldLayer2(p, t);
  if (uDent > 0.001) h += uDent * pitField(p, uRough, t);
  h += 0.32 * rippleField(p, ti);
  return h;
}

void main(){
  float aspect = uRes.x / uRes.y;
  vec2 p = (aGrid - 0.5) * 2.0;
  p.x *= aspect;
  p *= uWidth;

  float t = uTime * uSpeed + uSeed*7.0;
  float ti = uRawTime;
  float pit0 = pitFieldVal(p, t);
  float h0 = height(p, t, ti);
  float h = h0 * uDepth;

  // forward differences: three height evaluations instead of five
  float e = 0.02;
  float hx = (height(p+vec2(e,0.0), t, ti) - h0) / e * uDepth;
  float hy = (height(p+vec2(0.0,e), t, ti) - h0) / e * uDepth;
  vec3 n = normalize(vec3(-hx*uAmp, -hy*uAmp, 1.0));

  vec3 pos = vec3(p, h*uAmp);

  float ry = radians(uYaw), rx = radians(uPitch), rz = radians(uRoll);
  float cy=cos(ry), sy=sin(ry), cx=cos(rx), sx=sin(rx), cz=cos(rz), sz=sin(rz);
  mat3 Ry = mat3(cy,0.0,-sy, 0.0,1.0,0.0, sy,0.0,cy);
  mat3 Rx = mat3(1.0,0.0,0.0, 0.0,cx,sx, 0.0,-sx,cx);
  mat3 Rz = mat3(cz,sz,0.0, -sz,cz,0.0, 0.0,0.0,1.0);
  vec3 rp = Ry * (Rx * (Rz * pos));
  vec3 rn = Ry * (Rx * (Rz * n));

  float camZ = 6.0;
  float f = 4.2 * uZoom;
  float zz = camZ - rp.z;
  if (zz < 0.35) { gl_Position = vec4(2.0,2.0,2.0,1.0); gl_PointSize = 0.0; vCol=vec3(0.0); vAlpha=0.0; return; }
  vec2 sc = vec2(rp.x * f / zz, rp.y * f / zz);
  vec2 clip = vec2(sc.x / max(aspect,0.0001), sc.y);
  gl_Position = vec4(clip, 0.0, 1.0);

  vec3 L = normalize(vec3(-0.30, 0.46, 0.86));
  float diff = max(dot(n, L), 0.0);
  float fres = pow(1.0 - clamp(abs(n.z), 0.0, 1.0), 3.0);
  float facing = clamp(rn.z*0.9 + 0.42, 0.0, 1.0);
  float lit = smoothstep(0.30, 0.62, facing);
  float b = 0.15 + (0.16 + 0.62*pow(diff, 1.2) + 0.45*fres) * (0.28 + 0.72*lit);
  // a hollow's floor loses a little light with depth: 30%, smoothstepped
  float sink = clamp(-pit0 * 1.3, 0.0, 1.0);
  b *= 1.0 - 0.55 * (sink * sink * (3.0 - 2.0 * sink));
  // expanding rings catch the light: water crests read as bright arcs
  float rip = rippleField(p, ti);
  b += clamp(rip, 0.0, 1.0) * 1.15;
  b *= uBrightness;

  float grad = clamp(0.5 + 0.5*sin(p.y*0.9 + uSeed*2.0 + t*0.25), 0.0, 1.0);
  float mixT = smoothstep(0.10, 0.55, b*(0.75 + uColorShift*0.5) + uColorShift*grad*0.25);
  vec3 col = mix(uBase, uHi, mixT);
  vCol = col * b;

  float persp = f / zz;
  float perspNorm = persp / (4.2 / 6.0);
  // slope compression: on a near-edge-on panel the lattice squeezes together,
  // so the dots there must grow or the bands read as gaps
  float steep = clamp(1.0 - abs(n.z), 0.0, 1.0);
  float size = uPointSize * 6.0 * (0.42 + 1.15*clamp(b,0.0,1.5)) * (0.9 + 0.55*steep) * (uRes.y/1080.0) * perspNorm;
  gl_PointSize = clamp(size, 0.65, 40.0);

  float edge = smoothstep(0.0, 0.06, min(min(aGrid.x,1.0-aGrid.x), min(aGrid.y,1.0-aGrid.y)));
  vAlpha = edge * clamp(b*1.6, 0.0, 1.0);
}
`;

    const FS = `
precision highp float;
uniform float uSoftness;
varying vec3 vCol;
varying float vAlpha;
void main(){
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d) * 2.0;
  if (r > 1.0) discard;
  float coreR = mix(1.0, 0.55, uSoftness);
  float aa = 0.10;
  float core = 1.0 - smoothstep(coreR - aa, coreR + aa, r);
  float glow = exp(-r*r*4.0) * uSoftness * 0.7;
  float a = (core + glow) * vAlpha;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vCol * a, a);
}
`;

    // --------------------------------------------------------------- renderer
    // A 2×2 canvas is enough to ask a driver whether it will give us WebGL at
    // all, but the *real* canvas can also fail on size/memory. So every variant
    // is tried on a throwaway canvas and only the winner is bound for real.
    // why the last WebGL attempt died: 'context' | 'shader' | 'program' | ''
    let glFail = '';
    const GL_VARIANTS = [
      ['high-performance', { antialias: false, alpha: true, premultipliedAlpha: false, depth: false, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false }],
      ['default', { antialias: false, alpha: true, premultipliedAlpha: false, depth: false, powerPreference: 'default', failIfMajorPerformanceCaveat: false }],
      ['low-power', { antialias: false, alpha: true, premultipliedAlpha: false, depth: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: false }],
      ['plain', { alpha: true, depth: false, failIfMajorPerformanceCaveat: false }],
      ['bare', undefined],
    ];

    function probeGL(opts) {
      try {
        const cv = document.createElement('canvas');
        cv.width = 2; cv.height = 2;
        const gl = opts ? cv.getContext('webgl', opts) : cv.getContext('webgl');
        return !!(gl && !gl.isContextLost());
      } catch { return false; }
    }

    function createDrape(canvas, glOpts) {
      let gl = null;
      try {
        gl = glOpts ? (canvas.getContext('webgl', glOpts) || canvas.getContext('experimental-webgl', glOpts))
          : (canvas.getContext('webgl') || canvas.getContext('experimental-webgl'));
      } catch {
        return null;
      }
      if (!gl || gl.isContextLost()) { glFail = 'context'; return null; }

      function compile(type, src) {
        const s = gl.createShader(type);
        if (!s) return null;
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
          gl.deleteShader(s);
          return null;
        }
        return s;
      }
      // Weak / ancient drivers refuse `highp` in the fragment stage; retry the
      // same program at mediump before giving up on WebGL entirely.
      let vs = compile(gl.VERTEX_SHADER, VS);
      let fs = compile(gl.FRAGMENT_SHADER, FS);
      if (!vs || !fs) {
        if (vs) gl.deleteShader(vs);
        if (fs) gl.deleteShader(fs);
        vs = compile(gl.VERTEX_SHADER, VS.replace(/precision highp float;/g, 'precision mediump float;'));
        fs = compile(gl.FRAGMENT_SHADER, FS.replace(/precision highp float;/g, 'precision mediump float;'));
        if (vs && fs) glFail = 'shader-mediump';
      }
      if (!vs || !fs) {
        glFail = 'shader';
        if (vs) gl.deleteShader(vs);
        if (fs) gl.deleteShader(fs);
        return null;
      }
      const prog = gl.createProgram();
      if (!prog) {
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        return null;
      }
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        glFail = 'program';
        gl.deleteProgram(prog);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        return null;
      }
      gl.useProgram(prog);

      const U = {};
      ['uRes','uPointSize','uSoftness','uBrightness','uColorShift','uThreads','uAmp','uFreq','uWidth','uDepth','uSeed','uPit','uDent','uRough',
       'uPitch','uYaw','uRoll','uZoom','uTime','uSpeed','uRawTime','uBase','uHi','uMouse','uRipples','uRippleCount'].forEach(
        (n) => { U[n] = gl.getUniformLocation(prog, n); });

      const vbo = gl.createBuffer();
      const aGrid = gl.getAttribLocation(prog, 'aGrid');
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.enableVertexAttribArray(aGrid);
      gl.vertexAttribPointer(aGrid, 2, gl.FLOAT, false, 0, 0);

      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);

      let cols = 0, rows = 0, count = 0;
      function rebuildGrid(c, r) {
        if (c === cols && r === rows) return;
        cols = c; rows = r;
        const data = new Float32Array(c * r * 2);
        let k = 0;
        for (let j = 0; j < r; j++) {
          const gy = j / (r - 1);
          for (let i = 0; i < c; i++) { data[k++] = i / (c - 1); data[k++] = gy; }
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        count = c * r;
      }

      const state = { W: 0, H: 0, dpr: 1, params: normalize(null), time: 0, ripT: 0 };
      const ripples = [];
      const rippleBuf = new Float32Array(40);

      const perf = { autoQ: 1, fps: 60, slow: 0, warm: 0, lastQ: 0 };
      perf.warm = performance.now();
      function resize() {
        const p = state.params;
        const cssW = Math.max(1, window.innerWidth), cssH = Math.max(1, window.innerHeight);
        const q = Math.max(0.35, Math.min(1.5, p.quality || 1)) * perf.autoQ;
        // the preset decides the internal buffer: a background dot field does
        // not need native resolution, and a smaller canvas is what lets weak
        // GPUs come up at all
        const budget = presetOf(p).budget * q * q;
        let scale = Math.min(window.devicePixelRatio || 1, p.dprCap, Math.sqrt(budget / (cssW * cssH)));
        scale = Math.max(0.4, scale);
        const W = Math.max(1, Math.floor(cssW * scale));
        const H = Math.max(1, Math.floor(cssH * scale));
        if (W === state.W && H === state.H) return;
        state.W = W; state.H = H; state.scale = scale;
        canvas.width = W; canvas.height = H;
        gl.viewport(0, 0, W, H);
      }

      function setParams(next) { state.params = next; }

      // Same camera + projection as the vertex shader (surface -> NDC).
      function projectPoint(x, y, aspect) {
        const p = state.params;
        const ry = p.yaw * Math.PI / 180, rx = p.pitch * Math.PI / 180, rz = p.roll * Math.PI / 180;
        const cy = Math.cos(ry), sy = Math.sin(ry);
        const cx = Math.cos(rx), sx = Math.sin(rx);
        const cz = Math.cos(rz), sz = Math.sin(rz);
        // Rz * (x, y, 0)
        let vx = cz * x - sz * y;
        let vy = sz * x + cz * y;
        let vz = 0;
        // Rx * v
        const vy2 = cx * vy - sx * vz;
        const vz2 = sx * vy + cx * vz;
        // Ry * v
        const rx3 = cy * vx + sy * vz2;
        const rz3 = -sy * vx + cy * vz2;
        const f = 4.2 * p.zoom;
        const zz = 6 - rz3;
        if (zz < 0.35) return [0, 0];
        return [(rx3 * f / zz) / aspect, (vy2 * f / zz)];
      }

      // Invert the camera on the flat sheet so the bump lands exactly under the
      // cursor: Newton iteration on the two projected axes.
      function screenToSurface(nx, ny, aspect) {
        let x = 0, y = 0;
        for (let i = 0; i < 6; i++) {
          const p0 = projectPoint(x, y, aspect);
          const ex = nx - p0[0], ey = ny - p0[1];
          if (Math.abs(ex) < 1e-4 && Math.abs(ey) < 1e-4) break;
          const eps = 0.01;
          const px = projectPoint(x + eps, y, aspect);
          const py = projectPoint(x, y + eps, aspect);
          const j00 = (px[0] - p0[0]) / eps, j10 = (px[1] - p0[1]) / eps;
          const j01 = (py[0] - p0[0]) / eps, j11 = (py[1] - p0[1]) / eps;
          const det = j00 * j11 - j01 * j10;
          if (Math.abs(det) < 1e-9) break;
          x += (ex * j11 - ey * j01) / det;
          y += (-ex * j10 + ey * j00) / det;
        }
        const p = state.params;
        const lim = p.width * aspect * 3;
        return [Math.max(-lim, Math.min(lim, x)), Math.max(-lim, Math.min(lim, y))];
      }

      function rippleAt(nx, ny) {
        const p = state.params;
        const aspect = (state.W || 1) / (state.H || 1);
        const [x, y] = screenToSurface(nx, ny, aspect);
        ripples.push({ x, y, t: state.ripT, amp: p.rippleStrength });
        if (ripples.length > 10) ripples.shift();
      }

      function render(dt, checkGlError) {
        if (gl.isContextLost()) return false;
        try {
        const p = state.params;
        state.time += dt;
        // ripple age rides on the speed slider; the cloth keeps its own clock
        state.ripT += dt * (0.35 + 0.9 * p.speed);
        // intro camera: pulls back out of the cloth over ~3s after mount
        state.introT = (state.introT || 0) + dt;
        resize();
        const W = state.W, H = state.H;
        const bg = hex2rgb(p.bgColor);
        gl.clearColor(bg[0], bg[1], bg[2], 1);
        gl.clear(gl.COLOR_BUFFER_BIT);

        const aspect = W / H;
        const q = Math.max(0.35, Math.min(1.5, p.quality || 1));
        const maxPts = Math.round(presetOf(p).points * q * q);
        const grid = gridForDensity(p.density, aspect, maxPts);
        const colsN = grid.cols, rowsN = grid.rows;
        rebuildGrid(colsN, rowsN);


        // slow wander: every visual value drifts on its own period, so the
        // surface never settles into one look; turning it off eases back.
        state.wanderAmt = (state.wanderAmt || 0) +
          ((p.wander > 0.5 ? 1 : 0) - (state.wanderAmt || 0)) * Math.min(1, dt * 1.1);
        const wv = state.wanderAmt;
        const wt = state.time;
        const os = (f, ph) => Math.sin(wt * f + ph);
        const wPitch = wv * 7 * os(0.021, 1.1);
        const wYaw = wv * 9 * os(0.017, 3.4);
        const wRoll = wv * 6 * os(0.013, 5.2);
        const wZoom = 1 + wv * 0.07 * os(0.011, 0.7);
        const wAmp = 1 + wv * 0.16 * os(0.019, 2.2);
        const wFreq = 1 + wv * 0.12 * os(0.015, 4.1);
        const wWidth = 1 + wv * 0.08 * os(0.012, 0.3);
        const wDent = wv * 0.12 * os(0.016, 2.9);
        const wRough = wv * 0.15 * os(0.018, 1.7);
        const wSpeed = 1 + wv * 0.25 * os(0.014, 3.9);
        const wColor = wv * 0.12 * os(0.02, 5.7);
        const wSize = 1 + wv * 0.08 * os(0.022, 6.3);

        // ---- intro camera move: start swung away, close in and dark, then
        // settle into the resting view over ~3s (reference clip's opening)
        let ik = (state.introT || 0) / 3.0;
        if (ik > 1) ik = 1;
        ik = ik * ik * (3 - 2 * ik);
        const iOut = 1 - ik;

        gl.uniform2f(U.uRes, W, H);
        gl.uniform1f(U.uPointSize, p.pointSize * wSize);
        gl.uniform1f(U.uSoftness, p.softness);
        gl.uniform1f(U.uBrightness, p.brightness * (0.20 + 0.80 * ik));
        gl.uniform1f(U.uColorShift, Math.min(1, Math.max(0, p.colorShift + wColor)));
        gl.uniform1f(U.uThreads, p.threads);
        gl.uniform1f(U.uAmp, p.amplitude * wAmp);
        gl.uniform1f(U.uFreq, p.frequency * wFreq);
        gl.uniform1f(U.uWidth, p.width * wWidth);
        gl.uniform1f(U.uDepth, p.depth);
        gl.uniform1f(U.uSeed, p.seed);
        gl.uniform1f(U.uPit, p.foldB);
        gl.uniform1f(U.uDent, Math.min(1.5, Math.max(0, p.dent + wDent)));
        gl.uniform1f(U.uRough, Math.min(1, Math.max(0, p.rough + wRough)));
        gl.uniform1f(U.uPitch, p.pitch + wPitch - iOut * 38);
        gl.uniform1f(U.uYaw, p.yaw + wYaw + iOut * 52);
        gl.uniform1f(U.uRoll, p.roll + wRoll - iOut * 14);
        gl.uniform1f(U.uZoom, p.zoom * wZoom * (1 + iOut * 1.6));
        gl.uniform1f(U.uTime, state.time);
        gl.uniform1f(U.uSpeed, p.speed * wSpeed);
        gl.uniform1f(U.uRawTime, state.ripT);
        const b = hex2rgb(p.baseColor), hi = hex2rgb(p.hiColor);
        gl.uniform3f(U.uBase, b[0], b[1], b[2]);
        gl.uniform3f(U.uHi, hi[0], hi[1], hi[2]);
        gl.uniform3f(U.uMouse, 0, 0, 0);   // hover does nothing; click ripples only

        const buf = rippleBuf;
        buf.fill(0);
        let n = 0;
        for (const r of ripples) {
          if (state.ripT - r.t < 2.6) { buf.set([r.x, r.y, r.t, r.amp], n * 4); n++; }
        }
        gl.uniform4fv(U.uRipples, buf);
        gl.uniform1i(U.uRippleCount, n);
        gl.drawArrays(gl.POINTS, 0, count);
        // First-frame sanity check. A context that comes up and draws nothing
        // is just as broken as a dead one (that is exactly what this machine's
        // GPU stack did), and it would otherwise flip the shell translucent on
        // top of an empty canvas. Read two thin bands back and require some
        // lit pixels; runs once, on the first frame only.
        if (checkGlError) {
          if (gl.getError() !== gl.NO_ERROR) return false;
          const bandH = Math.min(24, H);
          const band = new Uint8Array(W * bandH * 4);
          const bgv = hex2rgb(state.params.bgColor);
          const bgSum = Math.round((bgv[0] + bgv[1] + bgv[2]) * 255);
          let lit = 0;
          for (const fy of [0.30, 0.70]) {
            const y = Math.max(0, Math.min(H - bandH, Math.round(H * fy - bandH * 0.5)));
            gl.readPixels(0, y, W, bandH, gl.RGBA, gl.UNSIGNED_BYTE, band);
            for (let i = 0; i < band.length; i += 4) {
              if (band[i] + band[i + 1] + band[i + 2] > bgSum + 10) { lit++; if (lit > 8) break; }
            }
            if (lit > 8) break;
          }
          if (lit <= 8) { glFail = 'blank'; return false; }
        }
        return !gl.isContextLost();
        } catch {
          return false;
        }
      }

      function dispose() {
        try {
          gl.deleteBuffer(vbo);
          gl.deleteProgram(prog);
        } catch { /* context may already be lost */ }
      }

      // debug / preview hook: force a visit now (optional overrides for checking)
      return { mode: 'webgl', render, resize, setParams, rippleAt, dispose, getFps: () => perf.fps, getPerf: () => perf,
        getStats: () => ({
          mode: 'webgl', points: count, cols, rows,
          canvas: [state.W, state.H], fps: perf.fps, autoQ: perf.autoQ,
        }) };
    }

    // ------------------------------------------------------------ 2D drape
    // Canvas 2D fallback for machines where WebGL never comes up. Nothing on
    // this path touches a WebGL context, a shader or a GPU-only API.
    //
    // The cloth is baked once per look-change into a height field (height plus
    // the surface slope of the same fold maths the shader uses), sampled
    // bilinearly every frame, projected with the same camera, and drawn as
    // brightness-bucketed 1x fillRect dots with additive ('lighter') blending.
    // Motion comes from drifting the sampling window plus a slow amplitude
    // breath, so no per-frame noise has to be evaluated.
    const D2 = Object.freeze({
      MAX_POINTS: 24000,   // hard ceiling from the brief (25k), shared budget
      TEX_W: 192,          // baked field resolution (padded, see PAD)
      TEX_H: 136,
      PAD: 0.16,           // field margin so the window can drift and return
      BANDS: 8,            // colour steps between base and highlight
      LEVELS: 8,           // brightness steps
      DRIFT_X: 0.105,
      DRIFT_Y: 0.085,
    });
    const D2_BUCKETS = D2.BANDS * D2.LEVELS;
    const D2_LIGHT = [-0.29399, 0.45081, 0.84279]; // normalize(-0.30, 0.46, 0.86)

    // Small tables: the bake and the per-dot loop must not call Math.sin/exp.
    const D2_SIN = (() => {
      const n = 1024, out = new Float32Array(n);
      for (let i = 0; i < n; i++) out[i] = Math.sin((i / n) * Math.PI * 2);
      return out;
    })();
    const D2_SIN_INDEX = 1024 / (Math.PI * 2);
    const d2sin = (x) => D2_SIN[(((x * D2_SIN_INDEX) | 0) & 1023)];

    const D2_LUT = (() => {
      const N = 128;
      const diff = new Float32Array(N + 1);   // x^1.2 over 0..1
      const crest = new Float32Array(N + 1);  // exp(-((t*2-1)*5.6)^2) over 0..1
      for (let i = 0; i <= N; i++) {
        diff[i] = Math.pow(i / N, 1.2);
        const t = (i / N) * 2 - 1;
        crest[i] = Math.exp(-(t * 5.6) * (t * 5.6));
      }
      return { diff, crest, n: N };
    })();

    function d2fract(x) { return x - Math.floor(x); }
    function d2hash(x, y) {
      const px = d2fract(x * 127.1), py = d2fract(y * 311.7);
      const d = px * (px + 34.5) + py * (py + 34.5);
      return d2fract((px + d) * (py + d));
    }
    function d2smooth(a, b, x) {
      if (x <= a) return 0;
      if (x >= b) return 1;
      const t = (x - a) / (b - a);
      return t * t * (3 - 2 * t);
    }
    function d2noise(x, y) {
      const ix = Math.floor(x), iy = Math.floor(y);
      let fx = x - ix, fy = y - iy;
      fx = fx * fx * (3 - 2 * fx);
      fy = fy * fy * (3 - 2 * fy);
      const a = d2hash(ix, iy), b = d2hash(ix + 1, iy);
      const c = d2hash(ix, iy + 1), d = d2hash(ix + 1, iy + 1);
      const top = a + (b - a) * fx;
      const bot = c + (d - c) * fx;
      return top + (bot - top) * fy;
    }

    // Second fold system at a different angle (ported from the shader).
    function d2fold2(px, py, P) {
      const f = P.freq, seed = P.seed;
      const a = d2sin((px * 0.56 + py * 0.83) * f * 1.55 + 0.55 * d2sin(px * 1.2) + seed * 3.0);
      const b = d2sin((px * -0.83 + py * 0.56) * f * 2.10 - 0.40 * d2sin(py * 1.5) + seed * 1.7);
      return 0.78 * a + 0.40 * b;
    }

    // Irregular pits: a warped low-frequency field decides where the cloth
    // sags, a second field cuts isolated deep hollows (t = 0, so the slow
    // drift terms are folded into the seed instead of animated here).
    function d2pits(px, py, P) {
      const rough = P.rough, seed = P.seed;
      const bx = px * 0.78 + seed * 1.3;
      const by = py * 0.78 + seed * 1.3 + (0.5 + 0.5 * rough);
      const w = d2noise(bx * 0.55 + 3.1, by * 0.55 + 9.7) - 0.5;
      const k = 0.55 + 1.5 * rough;
      const qx = bx + w * k * 0.92;
      const qy = by + w * k * -0.72;
      const broad = d2noise(qx * 0.85 + 1.7, qy * 0.85 + 4.4);
      const pits = d2noise(qx * 1.75 + 21.0, qy * 1.75 + 3.0);
      const depth = (0.35 + 1.45 * broad) * (0.55 + 0.9 * rough);
      let hollow = 1 - d2smooth(0.08, 0.88, pits);
      hollow *= hollow;
      return (broad - 0.5) * 1.2 - hollow * depth;
    }

    // Baked part of the height field: only the cheap-but-expensive noise layers
    // (pit/fold crinkles). The big folds are evaluated live in d2dynamic() so
    // the cloth really folds in depth instead of sliding a baked picture around.
    function d2height(px, py, P) {
      let h = P.pit * d2fold2(px, py, P);
      if (P.dent > 0.001) h += P.dent * d2pits(px, py, P);
      return h;
    }

    // Live folds: the shader's sine layers plus their analytic slopes, which is
    // what gives the motion a real 3D fold instead of a texture drift.
    const D2_DYN = { h: 0, hx: 0, hy: 0 };
    const d2cos = (x) => D2_SIN[((((x * D2_SIN_INDEX) | 0) + 256) & 1023)];
    function d2dynamic(px, py, P, t) {
      const freq = P.freq, seed = P.seed, rough = P.rough, threads = P.threads;
      const w0 = py * freq * 0.30 + t * 0.045 + seed * 2.0;
      const warp = 0.55 * d2sin(w0);
      const dwarp = 0.55 * d2cos(w0) * (freq * 0.30);
      const in0 = py * 0.63 + px * 0.41 + t * 0.017;
      const inner = rough * 0.85 * d2sin(in0);
      const dinner = rough * 0.85 * d2cos(in0);
      const a = px * freq * 0.95 + warp + seed * 2.0 + inner;
      const sa = d2sin(a), ca = d2cos(a);
      const b = py * freq * 0.55 - t * 0.050 + seed * 3.0;
      const sb = d2sin(b), cb = d2cos(b);
      const c = px * threads * 6.0 + py * 0.35 + t * 0.025 + seed;
      const sc = d2sin(c), cc = d2cos(c);
      const dv = (px * 0.3 + py * 0.7) * freq * 0.7 + t * 0.055 + seed * 1.3;
      const sd = d2sin(dv), cd = d2cos(dv);
      D2_DYN.h = 0.95 * sa + 0.24 * sb + 0.022 * sc + 0.22 * sd;
      D2_DYN.hx = 0.95 * ca * (freq * 0.95 + dinner * 0.41)
        + 0.022 * cc * (threads * 6.0)
        + 0.22 * cd * (0.3 * freq * 0.7);
      D2_DYN.hy = 0.95 * ca * (dwarp + dinner * 0.63)
        + 0.24 * cb * (freq * 0.55)
        + 0.022 * cc * 0.35
        + 0.22 * cd * (0.7 * freq * 0.7);
    }

    function d2fieldKey(P, aspect) {
      return [
        P.width.toFixed(3), aspect.toFixed(3), P.freq.toFixed(3),
        P.threads.toFixed(3), P.pit.toFixed(3), P.dent.toFixed(3),
        P.rough.toFixed(3), P.seed.toFixed(2),
      ].join('|');
    }

    // Bake height + slope over the padded cloth domain. The field is
    // world-space (so width/frequency/aspect keep their meaning) and the
    // sampling window drifts inside the padding.
    function d2bakeField(P, aspect) {
      const TW = D2.TEX_W, TH = D2.TEX_H, PAD = D2.PAD;
      const span = 1 + 2 * PAD;
      const h = new Float32Array(TW * TH);
      const gx = new Float32Array(TW * TH);
      const gy = new Float32Array(TW * TH);
      const pitArr = new Float32Array(TW * TH);
      const sx = new Float32Array(TW);
      const sy = new Float32Array(TH);
      for (let i = 0; i < TW; i++) sx[i] = (-PAD + (span * i) / (TW - 1)) * 2 - 1;
      for (let j = 0; j < TH; j++) sy[j] = (-PAD + (span * j) / (TH - 1)) * 2 - 1;
      let k = 0;
      for (let j = 0; j < TH; j++) {
        const py = sy[j] * P.width;
        for (let i = 0; i < TW; i++, k++) {
          const px = sx[i] * P.width * aspect;
          h[k] = d2height(px, py, P);
          pitArr[k] = P.dent > 0.001 ? P.dent * d2pits(px, py, P) : 0;
        }
      }
      const dpx = (2 * span * P.width * aspect) / (TW - 1);
      const dpy = (2 * span * P.width) / (TH - 1);
      for (let j = 0; j < TH; j++) {
        const j0 = j > 0 ? j - 1 : 0;
        const j1 = j < TH - 1 ? j + 1 : TH - 1;
        const idy = 1 / (((j1 - j0) || 1) * dpy);
        for (let i = 0; i < TW; i++) {
          const i0 = i > 0 ? i - 1 : 0;
          const i1 = i < TW - 1 ? i + 1 : TW - 1;
          const idx = j * TW + i;
          gx[idx] = (h[j * TW + i1] - h[j * TW + i0]) / (((i1 - i0) || 1) * dpx);
          gy[idx] = (h[j1 * TW + i] - h[j0 * TW + i]) * idy;
        }
      }
      return { h, gx, gy, pit: pitArr, key: d2fieldKey(P, aspect) };
    }

    // Pure Canvas 2D drape. Same interface as createDrape() so the controller
    // does not care which renderer produced the frame.
    function createDrape2D(canvas) {
      let ctx = null;
      try { ctx = canvas.getContext('2d', { alpha: false }); } catch { /* no 2d */ }
      if (!ctx) return null;

      const state = {
        W: 0, H: 0, aspect: 1, params: normalize(null), time: 0, ripT: 0, flowT: 0,
        wanderAmt: 0, field: null, fieldDirty: true, bakeAt: 0, palKey: '',
        cols: 0, rows: 0,
      };
      const ripples = [];
      const perf = {
        autoQ: 1, fps: 60, slow: 0, warm: performance.now(), lastQ: 0,
        ms: 0, n: 0, samples: new Float32Array(600),
      };

      // per-frame scratch, allocated once (no allocation inside the loop)
      const MAXP = D2.MAX_POINTS;
      const PX = new Float32Array(MAXP);
      const PY = new Float32Array(MAXP);
      const PS = new Float32Array(MAXP);
      const PB = new Uint8Array(MAXP);
      const SRT = new Float32Array(MAXP * 3);
      const CNT = new Uint32Array(D2_BUCKETS);
      const OFF = new Uint32Array(D2_BUCKETS);
      const PAL = new Array(D2_BUCKETS);
      const MAXCOL = 2048;
      const COLX = new Float32Array(MAXCOL);
      const EDGEX = new Float32Array(MAXCOL);
      const CI = new Uint16Array(MAXCOL);
      const CFX = new Float32Array(MAXCOL);
      const ROWY = new Float32Array(MAXCOL);
      const EDGEY = new Float32Array(MAXCOL);
      const RJ = new Uint16Array(MAXCOL);
      const RFY = new Float32Array(MAXCOL);
      const ROWGRAD = new Float32Array(MAXCOL);
      const RIPC = 12;
      const RIPX = new Float32Array(RIPC);
      const RIPY = new Float32Array(RIPC);
      const RIPF = new Float32Array(RIPC);
      const RIPA = new Float32Array(RIPC);

      function palette(baseHex, hiHex) {
        const base = hex2rgb(baseHex), hi = hex2rgb(hiHex);
        for (let cb = 0; cb < D2.BANDS; cb++) {
          const m = (cb + 0.5) / D2.BANDS;
          const r0 = base[0] + (hi[0] - base[0]) * m;
          const g0 = base[1] + (hi[1] - base[1]) * m;
          const b0 = base[2] + (hi[2] - base[2]) * m;
          for (let lb = 0; lb < D2.LEVELS; lb++) {
            // same premultiplied output as the shader: col*b, alpha≈b*1.6
            const raw = ((lb + 0.5) / D2.LEVELS) * 1.6;
            const lv = raw * Math.min(1, raw * 1.6);
            const r = Math.min(255, Math.round(r0 * lv * 255));
            const g = Math.min(255, Math.round(g0 * lv * 255));
            const bl = Math.min(255, Math.round(b0 * lv * 255));
            PAL[cb * D2.LEVELS + lb] = 'rgb(' + r + ',' + g + ',' + bl + ')';
          }
        }
      }
      function resize() {
        // 1x by design: the brief forbids multiplying the fill cost by DPR
        const W = Math.max(1, Math.floor(window.innerWidth));
        const H = Math.max(1, Math.floor(window.innerHeight));
        if (W === state.W && H === state.H) return;
        state.W = W; state.H = H;
        state.aspect = W / H;
        canvas.width = W;
        canvas.height = H;
        state.fieldDirty = true;
      }

      function ensureField() {
        const p = state.params;
        const P = {
          width: p.width, freq: p.frequency, threads: p.threads,
          pit: p.foldB, dent: p.dent, rough: p.rough, seed: p.seed,
        };
        state.P = P;
        const key = d2fieldKey(P, state.aspect);
        if (state.field && state.field.key === key) return;
        // a slider drag may change the look every frame: rebuild at most every
        // ~120ms so a drag cannot blow the per-frame budget
        const now = performance.now();
        if (state.field && now - state.bakeAt < 120) { state.fieldDirty = true; return; }
        state.field = d2bakeField(P, state.aspect);
        state.bakeMs = performance.now() - now;
        state.fieldDirty = false;
        state.bakeAt = now;
      }

      // Same camera the shader uses; flat-sheet inverse for pointer mapping.
      function projectPoint(x, y) {
        const p = state.params;
        const ry = p.yaw * Math.PI / 180, rx = p.pitch * Math.PI / 180, rz = p.roll * Math.PI / 180;
        const cy = Math.cos(ry), sy = Math.sin(ry);
        const cx = Math.cos(rx), sx = Math.sin(rx);
        const cz = Math.cos(rz), sz = Math.sin(rz);
        const vx = cz * x - sz * y;
        const vy = sx * 0 + cx * (sz * x + cz * y);
        const vz = sx * (sz * x + cz * y);
        const rx3 = cy * vx + sy * vz;
        const rz3 = -sy * vx + cy * vz;
        const f = 4.2 * p.zoom;
        const zz = 6 - rz3;
        if (zz < 0.35) return [0, 0];
        return [(rx3 * f / zz) / state.aspect, vy * f / zz];
      }

      function screenToSurface(nx, ny) {
        let x = 0, y = 0;
        for (let i = 0; i < 6; i++) {
          const p0 = projectPoint(x, y);
          const ex = nx - p0[0], ey = ny - p0[1];
          if (Math.abs(ex) < 1e-4 && Math.abs(ey) < 1e-4) break;
          const eps = 0.01;
          const px = projectPoint(x + eps, y);
          const py = projectPoint(x, y + eps);
          const j00 = (px[0] - p0[0]) / eps, j10 = (px[1] - p0[1]) / eps;
          const j01 = (py[0] - p0[0]) / eps, j11 = (py[1] - p0[1]) / eps;
          const det = j00 * j11 - j01 * j10;
          if (Math.abs(det) < 1e-9) break;
          x += (ex * j11 - ey * j01) / det;
          y += (-ex * j10 + ey * j00) / det;
        }
        const p = state.params;
        const lim = p.width * state.aspect * 3;
        return [Math.max(-lim, Math.min(lim, x)), Math.max(-lim, Math.min(lim, y))];
      }

      function rippleAt(nx, ny) {
        const [x, y] = screenToSurface(nx, ny);
        ripples.push({ x, y, t: state.ripT, amp: state.params.rippleStrength });
        if (ripples.length > 10) ripples.shift();
      }
      function setParams(next) { state.params = next; }

      function render(dt) {
        if (!ctx) return false;
        const t0 = performance.now();
        try {
          const p = state.params;
          state.time += dt;
          state.ripT += dt * (0.35 + 0.9 * p.speed);
          state.flowT += dt * (0.35 + 0.9 * p.speed);
          // intro camera: pulls back out of the cloth over ~3s after mount
          state.introT = (state.introT || 0) + dt;
          resize();
          ensureField();
          const W = state.W, H = state.H, aspect = state.aspect;
          ctx.globalCompositeOperation = 'source-over';
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.fillStyle = p.bgColor;
          ctx.fillRect(0, 0, W, H);

          // ---- grid (same density law as the WebGL grid, capped harder)
          const q = Math.max(0.35, Math.min(1.5, p.quality || 1)) * (perf.autoQ || 1);
          const maxPts = Math.min(MAXP, Math.round(Math.min(25000, presetOf(p).points) * q * q));
          const grid = gridForDensity(p.density, aspect, maxPts);
          let cols = grid.cols, rows = grid.rows;
          if (cols > MAXCOL) cols = MAXCOL;
          if (rows > MAXCOL) rows = MAXCOL;
          state.cols = cols; state.rows = rows;

          // ---- slow wander (same idea as the WebGL path; the field-shaping
          // sliders are left out so the bake does not thrash)
          state.wanderAmt = (state.wanderAmt || 0) +
            ((p.wander > 0.5 ? 1 : 0) - (state.wanderAmt || 0)) * Math.min(1, dt * 1.1);
          const wv = state.wanderAmt, wt = state.time;
          let ik = (state.introT || 0) / 3.0;
          if (ik > 1) ik = 1;
          ik = ik * ik * (3 - 2 * ik);
          const iOut = 1 - ik;
          const pitch = p.pitch + wv * 7 * Math.sin(wt * 0.021 + 1.1) - iOut * 38;
          const yaw = p.yaw + wv * 9 * Math.sin(wt * 0.017 + 3.4) + iOut * 52;
          const roll = p.roll + wv * 6 * Math.sin(wt * 0.013 + 5.2) - iOut * 14;
          const zoom = p.zoom * (1 + wv * 0.07 * Math.sin(wt * 0.011 + 0.7)) * (1 + iOut * 1.6);
          const amp = p.amplitude * (1 + wv * 0.16 * Math.sin(wt * 0.019 + 2.2))
            * (1 + 0.05 * Math.sin(state.flowT * 0.20));
          const bright = p.brightness * (0.20 + 0.80 * ik);
          const depth = p.depth;

          // ---- camera folded into one matrix (Ry * Rx * Rz, as the shader)
          const rx = pitch * Math.PI / 180, ry = yaw * Math.PI / 180, rz = roll * Math.PI / 180;
          const cy = Math.cos(ry), sy = Math.sin(ry);
          const cx = Math.cos(rx), sx = Math.sin(rx);
          const cz = Math.cos(rz), sz = Math.sin(rz);
          const r00 = cy * cz + sy * sx * sz, r01 = -cy * sz + sy * sx * cz, r02 = sy * cx;
          const r10 = cx * sz, r11 = cx * cz, r12 = -sx;
          const r20 = -sy * cz + cy * sx * sz, r21 = sy * sz + cy * sx * cz, r22 = cy * cx;
          const f = 4.2 * zoom;
          const halfW = W * 0.5, halfH = H * 0.5;

          // ---- colour palette (only rebuilt when the colours change)
          if (state.palKey !== p.baseColor + p.hiColor) {
            palette(p.baseColor, p.hiColor);
            state.palKey = p.baseColor + p.hiColor;
          }

          // ---- active ripples, resolved once per frame
          while (ripples.length && state.ripT - ripples[0].t > 3) ripples.shift();
          let nRip = 0;
          for (let i = 0; i < ripples.length && nRip < RIPC; i++) {
            const r = ripples[i];
            const age = state.ripT - r.t;
            if (age < 0 || age > 2.6) continue;
            RIPX[nRip] = r.x; RIPY[nRip] = r.y;
            RIPF[nRip] = age * 2.55;
            RIPA[nRip] = Math.exp(-age * 1.35) * r.amp * 1.25;
            nRip++;
          }

          // ---- field sampling window (drift stays inside the baked padding)
          const field = state.field;
          const hT = field.h, gxT = field.gx, gyT = field.gy, pitT = field.pit;
          const TW = D2.TEX_W, TH = D2.TEX_H;
          const span = 1 + 2 * D2.PAD;
          const uScale = (TW - 1) / span, vScale = (TH - 1) / span;
          const offx = D2.DRIFT_X * Math.sin(state.flowT * 0.045 + 1.3)
            + 0.045 * Math.sin(state.flowT * 0.017 + 4.1);
          const offy = D2.DRIFT_Y * Math.cos(state.flowT * 0.033 + 0.7)
            + 0.038 * Math.cos(state.flowT * 0.021 + 2.3);
          const seed = p.seed, colorShift = p.colorShift;
          const gradT = (state.time * p.speed + seed * 7) * 0.25;

          // columns: world x, texture taps, edge fade
          const invCols = 1 / (cols - 1);
          for (let i = 0; i < cols; i++) {
            const g = i * invCols;
            COLX[i] = (g - 0.5) * 2 * p.width * aspect;
            let t = (g + offx + D2.PAD) * uScale;
            if (t < 0) t = 0; else if (t > TW - 1) t = TW - 1;
            const i0 = t | 0;
            CI[i] = i0 < TW - 1 ? i0 : TW - 2;
            CFX[i] = t - CI[i];
            EDGEX[i] = d2smooth(0, 0.06, Math.min(g, 1 - g));
          }
          const invRows = 1 / (rows - 1);
          for (let j = 0; j < rows; j++) {
            const g = j * invRows;
            ROWY[j] = (g - 0.5) * 2 * p.width;
            let t = (g + offy + D2.PAD) * vScale;
            if (t < 0) t = 0; else if (t > TH - 1) t = TH - 1;
            const j0 = t | 0;
            RJ[j] = j0 < TH - 1 ? j0 : TH - 2;
            RFY[j] = t - RJ[j];
            EDGEY[j] = d2smooth(0, 0.06, Math.min(g, 1 - g));
            // the colour gradient is a function of y only: one sin per row
            ROWGRAD[j] = 0.5 + 0.5 * Math.sin(ROWY[j] * 0.9 + seed * 2 + gradT);
          }

          // ---- dots
          let nd = 0;
          const lx = D2_LIGHT[0], ly = D2_LIGHT[1], lz = D2_LIGHT[2];
          const cScale = 0.75 + colorShift * 0.5;
          const sizeBase = (p.pointSize * 7.4 * (H / 1080)) / (4.2 / 6);
          const P = state.P;
          const tDyn = state.time * p.speed + seed * 7.0;
          const depthAmp = depth * amp;

          for (let j = 0; j < rows; j++) {
            const wy = ROWY[j];
            const fy = RFY[j];
            const j0 = RJ[j];
            const rowT = j0 * TW, rowB = rowT + TW;
            const edgeY = EDGEY[j];
            const grad = ROWGRAD[j];
            for (let i = 0; i < cols; i++) {
              const wx = COLX[i];
              const fx = CFX[i];
              const ci = CI[i];
              const c0 = rowT + ci;
              const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy);
              const w01 = (1 - fx) * fy, w11 = fx * fy;
              // baked crinkles (drift slowly) + live folds (really fold)
              const hb = hT[c0] * w00 + hT[c0 + 1] * w10 + hT[rowB + ci] * w01 + hT[rowB + ci + 1] * w11;
              const pitS = pitT[c0] * w00 + pitT[c0 + 1] * w10 + pitT[rowB + ci] * w01 + pitT[rowB + ci + 1] * w11;
              const gxb = gxT[c0] * w00 + gxT[c0 + 1] * w10 + gxT[rowB + ci] * w01 + gxT[rowB + ci + 1] * w11;
              const gyb = gyT[c0] * w00 + gyT[c0 + 1] * w10 + gyT[rowB + ci] * w01 + gyT[rowB + ci + 1] * w11;
              d2dynamic(wx, wy, P, tDyn);
              let h = hb + D2_DYN.h;

              // interaction field: click rings only. Hovering the cloth does
              // nothing on purpose — the pointer used to push a soft bump and
              // it read as a bright ring following the cursor.
              let rip = 0;
              for (let r = 0; r < nRip; r++) {
                const dx = wx - RIPX[r], dy = wy - RIPY[r];
                const d = Math.sqrt(dx * dx + dy * dy) - RIPF[r];
                if (d < -0.85 || d > 0.85) continue;
                const u = (d / 6.4 + 1) * 0.5;
                rip += D2_LUT.crest[(u * 128) | 0] * RIPA[r];
              }

              const z = (h + rip * 0.32) * depthAmp;
              const rpx = r00 * wx + r01 * wy + r02 * z;
              const rpy = r10 * wx + r11 * wy + r12 * z;
              const rpz = r20 * wx + r21 * wy + r22 * z;
              const zz = 6 - rpz;
              if (zz < 0.35) continue;
              const fz = f / zz;
              const scrX = (rpx * fz / aspect) * halfW + halfW;
              const scrY = halfH - (rpy * fz) * halfH;
              if (scrX < -6 || scrX > W + 6 || scrY < -6 || scrY > H + 6) continue;

              // normal from the baked slopes, then the shader's lighting
              const ax = -(gxb + D2_DYN.hx) * depthAmp;
              const ay = -(gyb + D2_DYN.hy) * depthAmp;
              const inv = 1 / Math.sqrt(ax * ax + ay * ay + 1);
              const nx = ax * inv, ny = ay * inv, nz = inv;
              let diff = lx * nx + ly * ny + lz * nz;
              if (diff < 0) diff = 0;
              const d12 = D2_LUT.diff[(diff * 128) | 0];
              const t1 = 1 - nz;
              const fres = t1 * t1 * t1;
              let facing = (r20 * nx + r21 * ny + r22 * nz) * 0.9 + 0.42;
              if (facing < 0) facing = 0; else if (facing > 1) facing = 1;
              let lit = (facing - 0.30) * 3.125;
              if (lit < 0) lit = 0; else if (lit > 1) lit = 1;
              lit = lit * lit * (3 - 2 * lit);
              let b = 0.15 + (0.16 + 0.62 * d12 + 0.45 * fres) * (0.28 + 0.72 * lit);
              let sink = -pitS * 1.3;
              if (sink > 1) sink = 1; else if (sink < 0) sink = 0;
              b *= 1 - 0.55 * (sink * sink * (3 - 2 * sink));
              if (rip > 0) b += (rip > 1.0 ? 1.0 : rip) * 1.15;
              // depth cue: the far side of the cloth sinks into the dark
              let fog = (zz - 5.0) * 0.50;
              if (fog > 0) b *= 1 - 0.28 * (fog > 1 ? 1 : fog);
              b *= 1.12 * bright * edgeY * EDGEX[i];

              // colour: only dim folds take the base tint, ridges go silver
              const mixT = d2smooth(0.10, 0.55, b * cScale + colorShift * grad * 0.25);
              let cb = (mixT * D2.BANDS) | 0;
              if (cb >= D2.BANDS) cb = D2.BANDS - 1;
              let lev = (b <= 0 ? 0 : b >= 1.6 ? 1.6 : b) * (D2.LEVELS / 1.6);
              let lb = lev | 0;
              if (lb >= D2.LEVELS) lb = D2.LEVELS - 1;

              const steep = 1 - Math.abs(nz);
              let size = sizeBase * (0.42 + 1.15 * (b > 1.5 ? 1.5 : b)) * (0.9 + 0.55 * steep) * fz;
              if (size < 0.65) size = 0.65; else if (size > 9) size = 9;

              PX[nd] = scrX; PY[nd] = scrY; PS[nd] = size;
              PB[nd] = cb * D2.LEVELS + lb;
              nd++;
              if (nd >= MAXP) { j = rows; break; }
            }
          }


          // ---- counting sort into brightness buckets, then one style run
          // per bucket (the dots are plain fillRect on the low-res layer)
          CNT.fill(0);
          for (let k = 0; k < nd; k++) CNT[PB[k]]++;
          let acc = 0;
          for (let k = 0; k < D2_BUCKETS; k++) { OFF[k] = acc; acc += CNT[k]; }
          for (let k = 0; k < nd; k++) {
            const bk = PB[k], at = OFF[bk] * 3;
            SRT[at] = PX[k]; SRT[at + 1] = PY[k]; SRT[at + 2] = PS[k];
            OFF[bk]++;
          }
          // One additive sprite per dot, one style run per brightness bucket.
          ctx.globalCompositeOperation = 'lighter';
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          const TAU = 6.2832;
          let at = 0;
          for (let bk = 0; bk < D2_BUCKETS; bk++) {
            const c = CNT[bk];
            if (!c) { continue; }
            ctx.fillStyle = PAL[bk];
            ctx.beginPath();
            for (let k = 0; k < c; k++, at++) {
              const o = at * 3;
              const r = SRT[o + 2] > 0.55 ? SRT[o + 2] * 0.5 : 0.275;
              ctx.moveTo(SRT[o] + r, SRT[o + 1]);
              ctx.arc(SRT[o], SRT[o + 1], r, 0, TAU);
            }
            ctx.fill();
          }
          ctx.globalCompositeOperation = 'source-over';

          perf.ms = performance.now() - t0;
          const sn = perf.n % perf.samples.length;
          perf.samples[sn] = perf.ms;
          perf.n++;
          return true;
        } catch (err) {
          console.warn('[dshxiaxue] 2d render error', err);
          return false;
        }
      }

      function dispose() { ctx = null; }

      function perf95() {
        const n = Math.min(perf.n, perf.samples.length);
        if (!n) return 0;
        const arr = Array.prototype.slice.call(perf.samples, 0, n).sort((a, b) => a - b);
        return arr[Math.min(n - 1, Math.floor(n * 0.95))];
      }

      return {
        mode: '2d',
        render, resize, setParams,
        rippleAt,
        dispose,
        getFps: () => perf.fps,
        getPerf: () => perf,
        getStats: () => ({
          mode: '2d', points: state.cols * state.rows, cols: state.cols, rows: state.rows,
          ms: perf.ms, p95: perf95(), frames: perf.n, autoQ: perf.autoQ,
          canvas: [state.W, state.H], bakeMs: state.bakeMs || 0,
        }),
      };
    }

    // Try every WebGL context variant on its own fresh canvas and hand back the
    // winner. Cheap machines can be refused on 'high-performance' or on a large
    // canvas, so a smaller canvas is one of the things this ladder buys.
    function createDrapeLadder() {
      glFail = '';
      for (const [name, opts] of GL_VARIANTS) {
        glFail = glFail || 'context';
        if (!probeGL(opts)) continue;
        const cv = document.createElement('canvas');
        cv.id = NS + '-canvas';
        cv.setAttribute('aria-hidden', 'true');
        const d = createDrape(cv, opts);
        if (d) {
          if (glFail === 'context') glFail = '';
          return { canvas: cv, drape: d, variant: name };
        }
        cv.remove();
      }
      return null;
    }
    // ----------------------------------------------------------------- styles
    function shellCss() {
      return `
html body { background: #08090c !important; }
body[data-ds-dark-theme] {
  --dsw-alias-bg-base: rgba(9, 10, 14, .62) !important;
  --dsw-alias-bg-layer-1: rgba(13, 14, 19, .70) !important;
  --dsw-alias-bg-layer-2: rgba(17, 18, 25, .76) !important;
  --dsw-alias-bg-layer-3: rgba(21, 22, 31, .82) !important;
  --dsw-alias-bg-module-platform: rgba(13, 14, 19, .72) !important;
  --dsw-alias-bg-multi-select: rgba(13, 14, 19, .72) !important;
  --dsw-alias-bg-overlay: rgba(20, 22, 30, .96) !important;
  --dsw-specific-sidebar-fill: rgba(7, 8, 12, .56) !important;
  --dsw-specific-selector: rgba(15, 16, 23, .72) !important;
}
html:is([data-platform="darwin"], [data-windows-titlebar]) body #root div:has(> [data-shell-overlay]) {
  background: var(--dsw-alias-bg-base) !important;
}
html:is([data-platform="darwin"], [data-windows-titlebar]) body #root div:has(> [data-shell-overlay]) > :first-child [data-slot="sidebar"] {
  --dsw-specific-sidebar-fill: transparent !important;
}
html:is([data-platform="darwin"], [data-windows-titlebar]) body #root div:has(> [data-shell-overlay]) > :is(:first-child, :nth-child(2), [data-rightbar-col], [data-shell-bottom]),
html:is([data-platform="darwin"], [data-windows-titlebar]) body #root div:has(> [data-shell-overlay]) > :nth-child(2) [data-phase],
html:is([data-platform="darwin"], [data-windows-titlebar]) body #root [data-rightbar-col] [data-dockkit-host="dock"] > [data-dockkit-content] {
  background: transparent !important;
}
html[data-windows-titlebar] body #root div:has(> [data-shell-overlay])::before {
  background: transparent !important;
}
body[data-ds-dark-theme] :is([role="dialog"], [role="alertdialog"], [data-shortcut-modal="settings"]):not(#${NS}-panel) {
  background: rgba(20, 22, 30, .97) !important;
}
body[data-ds-dark-theme] [role="menu"], body[data-ds-dark-theme] [role="listbox"] {
  background: rgba(18, 20, 28, .97) !important;
}
`;
    }

    function uiCss() {
      return `
#${NS}-canvas {
  position: fixed; inset: 0; width: 100%; height: 100%;
  display: block; z-index: 0; pointer-events: none;
  opacity: 0; transition: opacity .24s ease;
}
#${NS}-canvas.ready { opacity: 1; }
body:not([data-ds-dark-theme]) #${NS}-canvas { display: none; }
#${NS}-btn {
  position: fixed !important; right: 0 !important; left: auto !important;
  top: 42% !important; bottom: auto !important; z-index: 6500;
  width: 26px; height: 52px; display: flex; align-items: center; justify-content: center;
  border-radius: 10px 0 0 10px; border: 1px solid rgba(160,140,255,.38); border-right: 0;
  background: rgba(16,15,26,.82);
  box-shadow: -6px 0 18px rgba(0,0,0,.35), inset 0 0 12px rgba(124,92,255,.18);
  color: #c3b5ff; cursor: pointer; padding: 0;
  transition: color .18s ease, border-color .18s ease, background .18s ease, box-shadow .18s ease, width .15s ease;
}
#${NS}-btn:hover { color: #e2dbff; border-color: rgba(170,150,255,.7); background: rgba(24,22,38,.9); width: 30px; }
#${NS}-btn.active { color: #efeaff; border-color: rgba(157,132,255,.6); box-shadow: 0 0 16px rgba(124,92,255,.25); }
#${NS}-panel {
  position: fixed !important; right: 40px !important; left: auto !important;
  top: 16vh !important; bottom: auto !important; z-index: 6501;
  width: 300px !important; max-width: 300px !important; min-width: 0 !important;
  box-sizing: border-box !important;
  transform: none !important; margin: 0 !important;
  max-height: min(86vh, 720px); overflow: auto;
  padding: 12px 14px 12px; border-radius: 16px;
  border: 1px solid rgba(255,255,255,.12);
  background: rgba(11,12,18,.86); backdrop-filter: blur(24px) saturate(140%);
  box-shadow: 0 18px 50px rgba(0,0,0,.5), inset 0 1px 0 rgba(255,255,255,.07);
  color: #e6e6ef;
  font: 11px/1.5 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  display: none;
}
#${NS}-panel.open { display: block !important; }
#${NS}-panel .sdp-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
#${NS}-panel .sdp-title { font-size: 12px; font-weight: 600; letter-spacing: .06em; color: #fff; }
#${NS}-panel .sdp-fps { margin-left: auto; margin-right: 8px; font-size: 9.5px; color: #6d6d82; font-variant-numeric: tabular-nums; }
#${NS}-panel .sdp-close { background: none; border: 0; color: rgba(255,255,255,.55); font-size: 17px; line-height: 1; cursor: pointer; padding: 2px 6px; border-radius: 6px; }
#${NS}-panel .sdp-close:hover { color: #fff; background: rgba(255,255,255,.08); }
#${NS}-panel .sdp-sec { margin: 9px 0 3px; font-size: 9.5px; letter-spacing: .14em; color: #7d7d95; }
#${NS}-panel .sdp-row { display: grid; grid-template-columns: 66px 1fr 32px 38px; gap: 5px; align-items: center; margin: 2px 0; }
#${NS}-panel .sdp-row label { color: #a5a5ba; font-size: 10.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#${NS}-panel .sdp-row output { text-align: right; color: #c9c9dc; font-variant-numeric: tabular-nums; font-size: 10px; }
#${NS}-panel .sdp-fine { display: flex; gap: 3px; }
#${NS}-panel .sdp-fine button {
  width: 17px; height: 18px; padding: 0; display: flex; align-items: center; justify-content: center;
  border-radius: 5px; border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.05);
  color: #c9c9dc; font-size: 12px; line-height: 1; cursor: pointer;
  transition: background .15s ease, border-color .15s ease, color .15s ease;
  user-select: none; -webkit-user-select: none; touch-action: manipulation;
}
#${NS}-panel .sdp-fine button:hover { background: rgba(124,92,255,.24); border-color: rgba(124,92,255,.5); color: #fff; }
#${NS}-panel .sdp-fine button:active { transform: scale(.93); }
#${NS}-panel input[type=range] { -webkit-appearance: none; appearance: none; height: 3px; border-radius: 2px; background: #2a2a38; outline: none; width: 100%; }
#${NS}-panel input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 11px; height: 11px; border-radius: 50%; background: #7c5cff; box-shadow: 0 0 0 3px rgba(124,92,255,.20); cursor: pointer; }
#${NS}-panel .sdp-switch { display: flex; align-items: center; gap: 6px; margin: 2px 0 4px; color: #a5a5ba; font-size: 10.5px; cursor: pointer; }
#${NS}-panel .sdp-switch input { width: 14px; height: 14px; accent-color: #7c5cff; cursor: pointer; }
#${NS}-panel .sdp-status { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin: 0 0 8px; font-size: 10px; color: #8c8ca6; }
#${NS}-panel .sdp-status.err { color: #f2a6a6; }
#${NS}-panel .sdp-presets { display: flex; gap: 5px; margin: 2px 0 8px; }
#${NS}-panel .sdp-presets button {
  flex: 1; padding: 4px 0; border-radius: 7px; border: 1px solid rgba(255,255,255,.14);
  background: rgba(255,255,255,.05); color: #c9c9dc; font-size: 10px; cursor: pointer;
}
#${NS}-panel .sdp-presets button:hover { background: rgba(124,92,255,.18); border-color: rgba(124,92,255,.45); }
#${NS}-panel .sdp-presets button.on { background: rgba(124,92,255,.30); border-color: rgba(157,132,255,.75); color: #fff; }
#${NS}-panel .sdp-retry { padding: 2px 8px; border-radius: 6px; border: 1px solid rgba(160,140,255,.35); background: rgba(124,92,255,.14); color: #dcd4ff; font-size: 10px; cursor: pointer; }
#${NS}-panel .sdp-retry:hover { background: rgba(124,92,255,.28); border-color: rgba(160,140,255,.6); }
#${NS}-panel .sdp-colors { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 7px; margin: 6px 0 2px; }
#${NS}-panel .sdp-colors label { display: block; font-size: 9px; color: #7d7d95; margin-bottom: 3px; }
#${NS}-panel input[type=color] { width: 100%; height: 18px; border: none; background: none; padding: 0; cursor: pointer; }
#${NS}-panel .sdp-foot { display: flex; gap: 7px; margin-top: 12px; }
#${NS}-panel .sdp-foot button { flex: 1; padding: 6px 0; border-radius: 8px; border: 1px solid rgba(255,255,255,.12); background: rgba(255,255,255,.06); color: #ddd; font-size: 10.5px; cursor: pointer; }
#${NS}-panel .sdp-foot button:hover { background: rgba(124,92,255,.16); border-color: rgba(124,92,255,.4); }
#${NS}-panel .sdp-note { margin-top: 10px; font-size: 9.5px; line-height: 1.7; color: #6d6d82; }
@media (prefers-reduced-motion: reduce) {
  #${NS}-btn, #${NS}-panel * { transition: none !important; }
}
#${NS}-splash {
  position: fixed; inset: 0; z-index: 9000; pointer-events: none;
  background: radial-gradient(120% 90% at 50% 42%, #0a0b11 0%, #06070b 60%, #04050a 100%);
  opacity: 1; transition: opacity .65s ease;
}
#${NS}-splash.sdp-out { opacity: 0; }
#${NS}-exit { position: fixed; inset: 0; z-index: 9100; pointer-events: none; }
#${NS}-exit canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
body:not([data-ds-dark-theme]) #${NS}-exit { display: none; }
body:not([data-ds-dark-theme]) #${NS}-splash { display: none; }
#${NS}-splash-ink { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
#${NS}-splash .sdp-splash-word {
  position: absolute; left: 0; right: 0; top: 62%;
  display: flex; flex-direction: column; align-items: center; gap: 8px;
  font-family: system-ui, "Segoe UI", sans-serif;
  color: rgba(226, 220, 255, .86);
  opacity: 0; transform: translateY(10px);
  transition: opacity .55s ease, transform .65s cubic-bezier(.2, .9, .25, 1);
}
#${NS}-splash .sdp-splash-word .l1 {
  font-size: clamp(15px, 1.25vw, 21px); font-weight: 300; letter-spacing: .40em; padding-left: .40em;
}
#${NS}-splash .sdp-splash-word .l2 {
  font-size: clamp(10px, .82vw, 13px); font-weight: 300; letter-spacing: .62em; padding-left: .62em;
  color: rgba(196, 206, 245, .68);
}
#${NS}-splash .sdp-splash-word.in { opacity: 1; transform: none; }
@media (prefers-reduced-motion: reduce) {
  #${NS}-splash, #${NS}-splash * { animation: none !important; }
}`;
    }

    // -------------------------------------------------------------- controller
    function createController() {
      let params = normalize(null);
      let enabled = true;
      let canvas = null;
      let drape = null;
      let raf = 0;
      let last = 0;
      let panelOpen = false;
      let splashActive = false;
      let splashWarm = false;
      let surfaceReady = false;
      let surfaceError = '';
      let renderMode = '';
      let glVariant = '';
      let forced2D = false;
      let fallbacks = 0;
      let lastFrameAt = 0;
      let watchdogTimer = 0;
      const cleanup = [];
      const surfaceCleanup = [];

      const on = (target, event, fn, opts) => {
        target.addEventListener(event, fn, opts);
        cleanup.push(() => target.removeEventListener(event, fn, opts));
      };

      const onSurface = (target, event, fn, opts) => {
        target.addEventListener(event, fn, opts);
        surfaceCleanup.push(() => target.removeEventListener(event, fn, opts));
      };

      function updateStatusUi() {
        const el = document.getElementById(NS + '-status');
        if (!el) return;
        const row = el.parentElement;
        if (!enabled) {
          el.textContent = '状态：已停用';
          if (row) row.classList.remove('err');
        } else if (surfaceReady) {
          const pr = presetOf(params);
          const st = drape && drape.getStats ? drape.getStats() : null;
          const buf = st && st.canvas ? ' ' + st.canvas[0] + '×' + st.canvas[1] : '';
          el.textContent = renderMode === '2d'
            ? '状态：' + pr.label + ' · Canvas' + buf + ' · webgl 失败: ' + (glFail || 'unknown')
            : '状态：' + pr.label + ' · WebGL' + buf;
          if (row) row.classList.remove('err');
        } else if (surfaceError) {
          el.textContent = '状态：已安全回滚 (' + surfaceError + ')';
          if (row) row.classList.add('err');
        } else {
          el.textContent = '状态：初始化中…';
          if (row) row.classList.remove('err');
        }
      }

      // Settings always survive plugin updates: stored values are merged over
      // the defaults, so existing sliders keep the user's numbers and only
      // newly added parameters start from their default. The one exception is
      // a one-time schema upgrade (schema 2 repairs an accidentally dragged
      // density); after that the stored schema matches and nothing resets.
      function load() {
        try {
          const raw = localStorage.getItem(LS_KEY);
          if (raw) {
            const parsed = JSON.parse(raw);
            params = parsed && parsed.schema === DEFAULTS.schema ? normalize(parsed) : normalize(null);
            // one-time retune toward the reference clip's slower flow; keeps
            // every other value the user set.
            if (parsed && parsed.schema === 4 && Math.abs(params.speed - 0.35) < 1e-6) {
              params.speed = 0.25;
              params.schema = 5;
            }
            // this round: cloth flutters faster, click waves cross and settle fast
            if (parsed && parsed.schema === 5 && Math.abs(params.speed - 0.25) < 1e-6) {
              params.speed = 0.7;
              params.schema = 6;
            }
            // this round: the shallow round pits become deep dune hollows
            if (parsed && parsed.schema === 6) {
              params.dent = 0.5;
              params.schema = 7;
            }
          }
          enabled = localStorage.getItem(LS_ON) !== 'false';
        } catch { /* storage may be blocked */ }
      }

      function save() {
        try {
          localStorage.setItem(LS_KEY, JSON.stringify(params));
          localStorage.setItem(LS_ON, String(enabled));
        } catch { /* keep live value */ }
      }

      // Which renderer to try. WebGL itself is attempted by the ladder (fresh
      // canvas + one context variant per step), so this only decides whether
      // WebGL is even on the table.
      function chooseMode() {
        if (params.renderer === '2d') return '2d';
        if (forced2D) return '2d';
        return 'webgl';
      }

      function newCanvas() {
        const cv = document.createElement('canvas');
        cv.id = NS + '-canvas';
        cv.setAttribute('aria-hidden', 'true');
        return cv;
      }

      function rollbackSurface(reason) {
        const wasMode = renderMode;
        unmountSurface();
        surfaceReady = false;
        // A dead WebGL context must not cost the visual: on 'auto' the 2D
        // renderer gets one shot before we give up and stay invisible.
        if (wasMode === 'webgl' && !forced2D && fallbacks < 1 && params.renderer !== 'webgl') {
          forced2D = true;
          fallbacks++;
          renderMode = '';
          console.warn('[dshxiaxue] webgl fail (' + reason + ') -> canvas 2d fallback');
          if (mountSurface()) return;
        }
        renderMode = '';
        surfaceError = reason || 'render-failed';
        console.warn('[dshxiaxue] surface fail (' + surfaceError + ', fps=0)');
        updateStatusUi();
      }

      function mountSurface() {
        if (document.getElementById(NS + '-canvas')) return true;
        surfaceReady = false;
        surfaceError = '';
        updateStatusUi();

        const mode = chooseMode();
        canvas = null;
        drape = null;
        glVariant = '';
        if (mode === 'webgl') {
          // low-spec first steps included: some drivers refuse 'high-performance'
          // or refuse the real canvas size, and either way we want the 3D look
          const picked = createDrapeLadder();
          if (picked) {
            canvas = picked.canvas;
            drape = picked.drape;
            glVariant = picked.variant;
          }
        }
        if (!drape) {
          // no WebGL variant came up (or 2D was pinned): one clean canvas for
          // the Canvas renderer — a canvas that failed WebGL cannot host 2D
          canvas?.remove();
          canvas = newCanvas();
          drape = createDrape2D(canvas);
          if (drape) {
            forced2D = true;
            fallbacks++;
            if (mode === 'webgl') console.warn('[dshxiaxue] webgl init fail (' + glFail + ') -> canvas 2d fallback');
          }
        }
        const perf = drape && drape.getPerf ? drape.getPerf() : { autoQ: 1, fps: 60, slow: 0, warm: 0 };
        if (!drape) {
          canvas.remove();
          canvas = null;
          renderMode = '';
          rollbackSurface('init-failed');
          return false;
        }
        renderMode = drape.mode || 'webgl';
        // record a real degradation: 'auto' promised WebGL where it could be had
        if (renderMode === '2d' && params.renderer === 'auto') forced2D = true;
        drape.setParams(params);
        drape.resize();
        window.__sdrapeSignOff = () => playSignOff();
        const root = document.getElementById('root');
        const host = document.body || document.documentElement;
        if (root && root.parentNode === host) host.insertBefore(canvas, root);
        else host.insertBefore(canvas, host.firstChild);

        onSurface(window, 'pointerdown', (e) => {
          if (!drape) return;
          const t = e.target;
          if (t instanceof Element && t.closest(`#${NS}-panel, #${NS}-btn`)) return;
          drape.rippleAt((e.clientX / window.innerWidth) * 2 - 1, -((e.clientY / window.innerHeight) * 2 - 1));
        }, { passive: true, capture: true });
        onSurface(window, 'resize', () => { if (drape) drape.resize(); }, { passive: true });
        onSurface(document, 'visibilitychange', () => {
          if (!document.hidden) lastFrameAt = performance.now();
        }, { passive: true });
        onSurface(canvas, 'webglcontextlost', (e) => {
          e.preventDefault();
          rollbackSurface('context-lost');
        }, false);

        lastFrameAt = performance.now();
        watchdogTimer = window.setInterval(() => {
          if (!drape) return;
          if (document.hidden || splashActive) {
            lastFrameAt = performance.now();
            return;
          }
          if (performance.now() - lastFrameAt > 3000) {
            rollbackSurface('no-frame-3s');
          }
        }, 500);

        const tick = (now) => {
          raf = requestAnimationFrame(tick);
          if (!drape) return;
          if (splashActive && !document.getElementById(NS + '-splash')) splashActive = false;
          if (document.hidden) {
            last = now;
            lastFrameAt = now;
            return;
          }
          const p = params;
          const target = 1000 / Math.max(24, p.fpsCap || 30);
          const dtMs = now - last;
          if (dtMs < target - 1.5) return;
          last = now;
          if (splashActive) {
            lastFrameAt = now;
            if (!splashWarm) {
              const ok = drape.render(0.016, !surfaceReady);
              splashWarm = true;
              if (!ok) {
                rollbackSurface('render-error');
                return;
              }
            }
            return;
          }
          const ok = drape.render(Math.min(dtMs / 1000, 0.1), !surfaceReady);
          if (!ok) {
            rollbackSurface('render-error');
            return;
          }
          lastFrameAt = now;
          if (!surfaceReady) {
            surfaceReady = true;
            surfaceError = '';
            mountShellCss();
            canvas?.classList.add('ready');
            console.info('[dshxiaxue] ' + renderMode + ' ok (fps=' + Math.round(perf.fps || 60) + ', gl=' + (glVariant || '-') + ', glFail=' + (glFail || '-') + ')');
            try {
              localStorage.setItem('sdrape:diag', JSON.stringify({
                mode: renderMode, glVariant, glFail,
                canvas: [canvas ? canvas.width : 0, canvas ? canvas.height : 0], at: new Date().toISOString(),
                ua: navigator.userAgent.slice(-60),
              }));
            } catch { /* storage blocked */ }
            updateStatusUi();
          }
          if (now - perf.warm > 2500) {
            if (dtMs > target * 1.7) perf.slow = Math.min(120, perf.slow + 2);
            else perf.slow = Math.max(0, perf.slow - 1);
            const lastQ = perf.lastQ || 0;
            if (perf.slow > 40 && perf.autoQ > 0.6 && now - lastQ > 4000) {
              perf.autoQ = Math.max(0.6, perf.autoQ * 0.85);
              perf.slow = 0;
              perf.lastQ = now;
            } else if (perf.slow === 0 && perf.autoQ < 1 && now - lastQ > 15000) {
              perf.autoQ = Math.min(1, perf.autoQ + 0.15);
              perf.lastQ = now;
            }
          }
          perf.fps = perf.fps * 0.9 + (1000 / Math.max(1, dtMs)) * 0.1;
        };
        last = performance.now();
        raf = requestAnimationFrame(tick);
        return true;
      }

      function unmountSurface() {
        cancelAnimationFrame(raf);
        raf = 0;
        if (watchdogTimer) {
          window.clearInterval(watchdogTimer);
          watchdogTimer = 0;
        }
        while (surfaceCleanup.length) {
          try { surfaceCleanup.pop()(); } catch { /* ignore */ }
        }
        drape?.dispose();
        drape = null;
        canvas?.remove();
        canvas = null;
        surfaceReady = false;
        unmountShellCss();
      }

      function applyEnabled() {
        if (enabled) {
          forced2D = false;
          fallbacks = 0;
          mountSurface();
        } else {
          surfaceError = '';
          renderMode = '';
          unmountSurface();
          updateStatusUi();
        }
      }

      function mountUi() {
        if (document.getElementById(NS + '-btn')) return;
        const style = document.createElement('style');
        style.id = NS + '-ui-style';
        style.textContent = uiCss();
        (document.head || document.documentElement).appendChild(style);

        const btn = document.createElement('button');
        btn.id = NS + '-btn';
        btn.type = 'button';
        btn.title = 'dshxiaxue · Spectral Drape';
        btn.setAttribute('aria-label', 'dshxiaxue · Spectral Drape 设置');
        btn.setAttribute('aria-expanded', 'false');
        btn.innerHTML = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
          '<g fill="currentColor" opacity=".92">' +
          '<circle cx="5" cy="6" r="1.5"/><circle cx="12" cy="6" r="1.5"/><circle cx="19" cy="6" r="1.5"/>' +
          '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>' +
          '<circle cx="5" cy="18" r="1.5"/><circle cx="12" cy="18" r="1.5"/><circle cx="19" cy="18" r="1.5"/>' +
          '</g></svg>';

        const panel = document.createElement('div');
        panel.id = NS + '-panel';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-label', 'dshxiaxue · Spectral Drape 设置');

        const rowsFor = (section) => SLIDERS.filter((s) => s[6] === section).map((s) =>
          `<div class="sdp-row"><label for="${NS}-${s[0]}">${s[1]}</label>` +
          `<input type="range" id="${NS}-${s[0]}" data-key="${s[0]}" min="${s[2]}" max="${s[3]}" step="${s[4]}">` +
          `<output></output>` +
          `<div class="sdp-fine">` +
          `<button type="button" data-fine="${s[0]}" data-dir="-1" aria-label="${s[1]} 减少" title="精细减小">−</button>` +
          `<button type="button" data-fine="${s[0]}" data-dir="1" aria-label="${s[1]} 增加" title="精细增大">+</button>` +
          `</div></div>`).join('');

        panel.innerHTML =
          `<div class="sdp-head"><span class="sdp-title">dshxiaxue</span>` +
          `<span class="sdp-fps" id="${NS}-fps">-- fps</span>` +
          `<button class="sdp-close" type="button" aria-label="关闭">×</button></div>` +
          `<label class="sdp-switch"><input type="checkbox" id="${NS}-enabled"> 启用帷幕</label>` +
          `<div class="sdp-status"><span id="${NS}-status">状态：初始化中…</span><button type="button" class="sdp-retry" id="${NS}-retry">重试挂载</button></div>` +
          `<div class="sdp-presets" id="${NS}-presets">` +
          Object.keys(PRESETS).map((k) => `<button type="button" data-preset="${k}">${PRESETS[k].label}</button>`).join('') +
          `</div>` +
          `<div class="sdp-sec">${SECTIONS.dots}</div>` +
          `<div class="sdp-colors">` +
          `<div><label for="${NS}-baseColor">主体颜色</label><input type="color" id="${NS}-baseColor" data-color="baseColor"></div>` +
          `<div><label for="${NS}-hiColor">高光颜色</label><input type="color" id="${NS}-hiColor" data-color="hiColor"></div>` +
          `<div><label for="${NS}-bgColor">背景颜色</label><input type="color" id="${NS}-bgColor" data-color="bgColor"></div>` +
          `</div>` + rowsFor('dots') +
          `<div class="sdp-sec">${SECTIONS.fold}</div>` + rowsFor('fold') +
          `<div class="sdp-sec">${SECTIONS.motion}</div>` + rowsFor('motion') +
          `<div class="sdp-sec">${SECTIONS.perf}</div>` + rowsFor('perf') +
          `<div class="sdp-foot"><button type="button" class="sdp-reset">恢复默认</button>` +
          `<button type="button" class="sdp-save">保存参数</button>` +
          `<button type="button" class="sdp-rand" title="让所有数值慢慢漂移">随机</button>` +
          `<button type="button" class="sdp-exit" title="播放离场动画">离开</button></div>` +
          `<p class="sdp-note">参数即时生效并自动保存；「随机」开着时数值会自己慢慢漂移。</p>`;

        (document.body || document.documentElement).append(btn, panel);

        const syncInputs = () => {
          panel.querySelectorAll('input[type=range]').forEach((el) => {
            el.value = String(params[el.dataset.key]);
            el.nextElementSibling.textContent = fmt(el.dataset.key, params[el.dataset.key]);
          });
          panel.querySelectorAll('input[type=color]').forEach((el) => {
            el.value = params[el.dataset.color];
          });
          const eb = panel.querySelector(`#${NS}-enabled`);
          if (eb) eb.checked = enabled;
          syncPreset();
        };
        syncInputs();

        function syncPreset() {
          panel.querySelectorAll('[data-preset]').forEach((b) => {
            b.classList.toggle('on', b.dataset.preset === params.preset);
          });
        }
        panel.querySelectorAll('[data-preset]').forEach((b) => {
          on(b, 'click', () => {
            params.preset = b.dataset.preset;
            syncPreset();
            if (drape) { drape.setParams(params); drape.resize(); }
            save();
            updateStatusUi();
          });
        });

        const enabledBox = panel.querySelector(`#${NS}-enabled`);
        if (enabledBox) {
          on(enabledBox, 'change', () => {
            enabled = enabledBox.checked;
            save();
            applyEnabled();
          });
        }
        const retryBtn = panel.querySelector(`#${NS}-retry`);
        if (retryBtn) {
          on(retryBtn, 'click', () => {
            enabled = true;
            if (enabledBox) enabledBox.checked = true;
            save();
            unmountSurface();
            forced2D = false;
            fallbacks = 0;
            mountSurface();
          });
        }
        updateStatusUi();

        const setValue = (key, value) => {
          const meta = metaOf(key);
          const v = Math.round(clamp(value, meta[2], meta[3], params[key]) * 10000) / 10000;
          params[key] = v;
          const range = panel.querySelector(`input[data-key="${key}"]`);
          if (range) { range.value = String(v); range.nextElementSibling.textContent = fmt(key, v); }
          if (drape) { drape.setParams(params); drape.resize(); }
          save();
        };

        // Fine buttons: one click nudges by the fine step; hold to repeat.
        panel.querySelectorAll('button[data-fine]').forEach((b) => {
          const key = b.dataset.fine;
          const dir = Number(b.dataset.dir);
          const meta = metaOf(key);
          let delay = 0, timer = 0;
          const stop = () => { clearTimeout(delay); clearInterval(timer); delay = 0; timer = 0; };
          on(b, 'pointerdown', (e) => {
            e.preventDefault();
            setValue(key, params[key] + dir * meta[5]);
            delay = window.setTimeout(() => { timer = window.setInterval(() => setValue(key, params[key] + dir * meta[5]), 55); }, 340);
          });
          ['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach((ev) => on(b, ev, stop));
        });

        panel.querySelectorAll('input[type=range]').forEach((el) => {
          on(el, 'input', () => {
            const key = el.dataset.key;
            const meta = metaOf(key);
            params[key] = clamp(el.value, meta[2], meta[3], DEFAULTS[key]);
            el.nextElementSibling.textContent = fmt(key, params[key]);
            if (drape) { drape.setParams(params); drape.resize(); }
            save();
          });
        });
        panel.querySelectorAll('input[type=color]').forEach((el) => {
          on(el, 'input', () => {
            params[el.dataset.color] = el.value;
            if (drape) drape.setParams(params);
            save();
          });
        });

        const fpsTimer = window.setInterval(() => {
          const el = document.getElementById(NS + '-fps');
          if (!el) return;
          el.textContent = drape && surfaceReady ? (Math.round(drape.getFps ? drape.getFps() : 0) + ' fps') : '-- fps';
        }, 800);
        cleanup.push(() => window.clearInterval(fpsTimer));

        const setOpen = (open) => {
          panelOpen = open;
          panel.classList.toggle('open', open);
          btn.classList.toggle('active', open);
          btn.setAttribute('aria-expanded', String(open));
          if (open) panel.querySelector('input')?.focus();
        };
        on(btn, 'click', () => setOpen(!panelOpen));
        on(document, 'keydown', (e) => {
          if (e.ctrlKey && e.altKey && e.code === 'KeyD') {
            e.preventDefault();
            setOpen(!panelOpen);
          }
        });
        on(panel.querySelector('.sdp-close'), 'click', () => setOpen(false));
        on(document, 'keydown', (e) => {
          if (!panelOpen) return;
          if (e.key === 'Escape') { e.preventDefault(); setOpen(false); }
        });
        on(document, 'click', (e) => {
          if (!panelOpen) return;
          const t = e.target;
          if (t instanceof Node && !panel.contains(t) && !btn.contains(t)) setOpen(false);
        });
        on(panel.querySelector('.sdp-reset'), 'click', () => {
          params = normalize(DEFAULTS);
          syncInputs();
          if (drape) { drape.setParams(params); drape.resize(); }
          save();
        });
        const exitBtn = panel.querySelector('.sdp-exit');
        if (exitBtn) on(exitBtn, 'click', () => playSignOff());

        const randBtn = panel.querySelector('.sdp-rand');
        if (randBtn) {
          const syncRand = () => randBtn.classList.toggle('on', params.wander > 0.5);
          syncRand();
          on(randBtn, 'click', () => {
            params.wander = params.wander > 0.5 ? 0 : 1;
            syncRand();
            save();
          });
        }

        on(panel.querySelector('.sdp-save'), 'click', (e) => {
          save();
          const b = e.currentTarget;
          const old = b.textContent;
          b.textContent = '已保存';
          setTimeout(() => { b.textContent = old; }, 1200);
        });
      }

      const WHALE_PATH = 'M48.8354 10.0479C48.3232 9.79199 48.1025 10.2798 47.8032 10.5278C47.7007 10.6079 47.6143 10.7119 47.5273 10.8076C46.7793 11.624 45.9048 12.1597 44.7622 12.0957C43.0923 12 41.666 12.5356 40.4058 13.8398C40.1377 12.2319 39.2476 11.272 37.8926 10.6558C37.1836 10.3359 36.4668 10.0156 35.9702 9.31982C35.6235 8.82373 35.5293 8.27197 35.356 7.72754C35.2456 7.3999 35.1353 7.06396 34.7651 7.00781C34.3633 6.94385 34.2056 7.2876 34.0479 7.57568C33.418 8.75195 33.1733 10.0479 33.1973 11.3599C33.2524 14.312 34.4736 16.6641 36.8999 18.3359C37.1758 18.5278 37.2466 18.7197 37.1597 19C36.9946 19.5757 36.7974 20.1357 36.624 20.7119C36.5137 21.0801 36.3486 21.1597 35.9624 21C34.6309 20.4321 33.481 19.5918 32.4644 18.5757C30.7393 16.8721 29.1792 14.9917 27.2334 13.52C26.7764 13.1758 26.3193 12.856 25.8467 12.5518C23.8618 10.584 26.1069 8.96777 26.627 8.77588C27.1704 8.57568 26.8159 7.8877 25.0591 7.896C23.3022 7.90381 21.6953 8.50391 19.647 9.30371C19.3477 9.42383 19.0322 9.51172 18.7095 9.58398C16.8501 9.22363 14.9199 9.14355 12.9033 9.37598C9.10596 9.80762 6.07275 11.6396 3.84326 14.7681C1.16455 18.5278 0.53418 22.7998 1.30664 27.2559C2.11768 31.9521 4.46582 35.8398 8.07373 38.8799C11.8159 42.0322 16.1255 43.5762 21.041 43.2803C24.0269 43.104 27.3516 42.6963 31.1016 39.4561C32.0469 39.936 33.0396 40.1279 34.686 40.272C35.9546 40.3921 37.1758 40.208 38.1211 40.0078C39.6021 39.688 39.4995 38.2881 38.9639 38.0322C34.623 35.9678 35.5762 36.8081 34.71 36.1279C36.9155 33.4639 40.2402 30.6958 41.54 21.728C41.6426 21.0161 41.5557 20.5679 41.54 19.9917C41.5322 19.6396 41.6108 19.5039 42.0049 19.4639C43.0923 19.3359 44.1479 19.0317 45.1167 18.4878C47.9292 16.9199 49.064 14.3438 49.3315 11.2559C49.3711 10.7837 49.3237 10.2959 48.8354 10.0479ZM24.3262 37.8398C20.1196 34.4639 18.0791 33.3521 17.2358 33.3999C16.4482 33.4482 16.5898 34.3682 16.7632 34.9678C16.9443 35.5601 17.1812 35.9683 17.5117 36.4878C17.7402 36.832 17.8979 37.3442 17.2832 37.728C15.9282 38.584 13.5728 37.4399 13.4624 37.3838C10.7207 35.7358 8.42822 33.5601 6.81348 30.584C5.25342 27.7197 4.34766 24.6479 4.19775 21.3677C4.1582 20.5757 4.38672 20.2959 5.15869 20.1519C6.17529 19.96 7.22314 19.9199 8.23926 20.0718C12.5327 20.7119 16.1885 22.6719 19.2529 25.7759C21.002 27.5439 22.3252 29.6558 23.6885 31.7202C25.1377 33.9121 26.6978 36 28.6831 37.7119C29.3843 38.312 29.9434 38.7681 30.479 39.104C28.8643 39.2881 26.1699 39.3281 24.3262 37.8398ZM26.3433 24.6001C26.3433 24.248 26.6191 23.9678 26.9658 23.9678C27.0444 23.9678 27.1152 23.9839 27.1782 24.0078C27.2651 24.04 27.3438 24.0879 27.4067 24.1602C27.5171 24.272 27.5801 24.4321 27.5801 24.6001C27.5801 24.9521 27.3042 25.2319 26.9575 25.2319C26.6108 25.2319 26.3433 24.9521 26.3433 24.6001ZM32.6064 27.8799C32.2046 28.0479 31.8027 28.1919 31.4165 28.208C30.8179 28.2397 30.1641 27.9922 29.8096 27.688C29.2583 27.2158 28.8643 26.9521 28.6987 26.1279C28.6279 25.7759 28.6675 25.2319 28.7305 24.9199C28.8721 24.248 28.7144 23.8159 28.2495 23.4238C27.8716 23.104 27.3911 23.0161 26.8633 23.0161C26.666 23.0161 26.4849 22.9277 26.3511 22.856C26.1304 22.7441 25.9492 22.4639 26.1226 22.1201C26.1777 22.0078 26.4458 21.7358 26.5088 21.688C27.2256 21.272 28.0527 21.4077 28.8169 21.7197C29.5259 22.0161 30.0615 22.5601 30.834 23.3281C31.6216 24.2559 31.7632 24.5117 32.2124 25.208C32.5669 25.752 32.8901 26.312 33.1104 26.9521C33.2446 27.3521 33.0713 27.6802 32.6064 27.8799Z';;

      // sample the whale silhouette (favicon path, 50x50 viewBox) into targets
      function whaleTargets() {
        try {
          const px = Math.max(140, Math.round(
            Math.min(window.innerWidth * 0.30, window.innerHeight * 0.26, 330)));
          const off = document.createElement('canvas');
          off.width = px; off.height = px;
          const oc = off.getContext('2d');
          const s = px / 50;
          oc.setTransform(s, 0, 0, s, 0, 0);
          oc.fillStyle = '#fff';
          oc.fill(new Path2D(WHALE_PATH));
          const img = oc.getImageData(0, 0, px, px).data;
          const pts = [];
          const step = Math.max(2, Math.round(Math.sqrt((px * px) / 850 / 2.4)));
          for (let y = 0; y < px; y += step) {
            for (let x = 0; x < px; x += step) {
              if (img[(y * px + x) * 4 + 3] > 120) pts.push([x - px / 2, y - px / 2]);
            }
          }
          if (pts.length) return pts;
        } catch (e) { /* no Path2D / canvas readback: fall through */ }
        // fallback: a ring, so the intro and the farewell still play
        const ring = [];
        const r = Math.min(window.innerWidth, window.innerHeight) * 0.16;
        for (let i = 0; i < 120; i++) {
          const a = (i / 120) * Math.PI * 2;
          ring.push([Math.cos(a) * r, Math.sin(a) * r * 0.8]);
        }
        return ring;
      }

      // Farewell: the whale breaks apart and the screen goes dark (~1.7s).
      let exiting = false;
      function playSignOff(done) {
        if (exiting || !document.body) return;
        exiting = true;
        splashActive = true;
        splashWarm = true;
        const cl = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
        const el = document.createElement('div');
        el.id = NS + '-exit';
        const cv = document.createElement('canvas');
        el.appendChild(cv);
        document.body.appendChild(el);
        const ctx = cv.getContext('2d');
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const W = Math.max(1, window.innerWidth), H = Math.max(1, window.innerHeight);
        cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
        cv.style.width = W + 'px'; cv.style.height = H + 'px';
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const cx = W / 2, cy = H * 0.46;
        const parts = whaleTargets().map(([tx, ty]) => {
          const a = Math.random() * Math.PI * 2;
          const sp = 40 + Math.random() * 190;
          return { x: cx + tx, y: cy + ty, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30,
                   d: Math.random() * 0.35, s: 0.8 + Math.random() * 0.8 };
        });
        let acc = 0, last = 0;
        const step = (now) => {
          if (!last) { last = now; requestAnimationFrame(step); return; }
          acc += Math.min(0.05, (now - last) / 1000);
          last = now;
          const tt = acc;
          ctx.clearRect(0, 0, W, H);
          ctx.fillStyle = 'rgba(4,5,9,' + (0.08 + 0.92 * cl(tt / 1.85)).toFixed(3) + ')';
          ctx.fillRect(0, 0, W, H);
          for (const p of parts) {
            const k = cl((tt - p.d) / 1.45);
            ctx.globalAlpha = (1 - k) * 0.85;
            ctx.fillStyle = 'rgba(158,172,255,1)';
            ctx.beginPath();
            ctx.arc(p.x + p.vx * k, p.y + p.vy * k, 1.7 * p.s * (1 - 0.55 * k), 0, 6.2832);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
          if (tt >= 2.0) { el.remove(); exiting = false; splashActive = false; if (done) done(); return; }
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }

      // Launch screen: the dot field gathers into the DeepSeek whale, a
      // wordmark rises under it, then everything fades into the shell.
      function mountSplash() {
        if (window.__sdrapeSplashShown) return;
        try { if (sessionStorage.getItem(NS + ':splashed') === '1') return; } catch { /* storage blocked */ }
        try { sessionStorage.setItem(NS + ':splashed', '1'); } catch { /* storage blocked */ }
        window.__sdrapeSplashShown = true;
        splashActive = true;



        const el = document.createElement('div');
        el.id = NS + '-splash';
        el.setAttribute('aria-hidden', 'true');
        const cv = document.createElement('canvas');
        cv.id = NS + '-splash-ink';
        const word = document.createElement('div');
        word.className = 'sdp-splash-word';
        word.innerHTML = '<span class="l1">DeepSeek</span><span class="l2">Harness</span>';
        el.appendChild(cv);
        el.appendChild(word);
        (document.body || document.documentElement).appendChild(el);

        const ctx = cv.getContext('2d');
        const dpr = 1;
        const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
        const ease = (v) => 1 - Math.pow(1 - v, 3);
        let W = 0, H = 0, parts = [], stars = [], lastNow = 0, acc = 0, raf = 0, done = false;
        const mountedAt = performance.now();
        let started = false, waited = 0, calm = 0;
        const appReady = () => {
          const elapsed = performance.now() - mountedAt;
          // short leash: a boot that never settles must not hold a black screen
          if (elapsed > 1800) return true;
          const root = document.getElementById('root');
          return !!(root && root.childElementCount > 0) && waited > 3 &&
            elapsed > 650 && calm >= 2;
        };

        function layout() {
          W = Math.max(1, window.innerWidth);
          H = Math.max(1, window.innerHeight);
          cv.width = Math.round(W * dpr);
          cv.height = Math.round(H * dpr);
          cv.style.width = W + 'px';
          cv.style.height = H + 'px';
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

          // the sky: a wide, deep field of stars, not a lamp
          const count = Math.max(420, Math.min(1200, Math.round((W * H) / 2400)));
          stars = [];
          for (let i = 0; i < count; i++) {
            stars.push({
              x: Math.random() * W,
              y: Math.random() * H,
              r: 0.5 + Math.random() * 1.0,
              a: 0.14 + Math.random() * 0.5,
              ph: Math.random() * 6.2832,
              sp: 0.35 + Math.random() * 1.1,
            });
          }

          const targets = whaleTargets();
          const cx = W / 2, cy = H * 0.45;
          // the gathering particles start out as stars, then fly in
          parts = targets.map((pt, i) => {
            const s = stars[i % stars.length];
            return {
              x0: s.x,
              y0: s.y,
              tx: cx + pt[0],
              ty: cy + pt[1],
              d: Math.random() * 0.5,
              s: 0.75 + Math.random() * 0.9,
              h: Math.random(),
            };
          });
        }

        function close() {
          if (done) return;
          done = true;
          splashActive = false;
          if (raf) cancelAnimationFrame(raf);
          el.classList.add('sdp-out');
          window.removeEventListener('pointerdown', close, true);
          window.removeEventListener('keydown', close, true);
          window.removeEventListener('resize', layout);
          window.setTimeout(() => el.remove(), 700);
        }

        function frame(now) {
          if (!lastNow) { lastNow = now; raf = requestAnimationFrame(frame); return; }
          if (!started) {
            const gap = now - lastNow;
            lastNow = now;
            waited++;
            calm = gap < 32 ? calm + 1 : 0;
            if (appReady()) started = true;
            else { raf = requestAnimationFrame(frame); return; }
          }
          // clamped clock: a boot hitch must not fast-forward the whole intro
          acc += Math.min(0.05, (now - lastNow) / 1000);
          lastNow = now;
          const t = acc;
          ctx.clearRect(0, 0, W, H);

          // 1) the star field keeps twinkling the whole time
          const skyFade = 1 - 0.45 * clamp01((t - 1.4) / 3.2);
          for (const s of stars) {
            const tw = 0.62 + 0.38 * Math.sin(t * s.sp + s.ph);
            ctx.globalAlpha = s.a * tw * skyFade;
            ctx.fillStyle = s.h > 0.88 ? '#dfe6ff' : '#ffffff';
            ctx.fillRect(s.x, s.y, s.r, s.r);
          }
          ctx.globalAlpha = 1;

          // 2) only a faint cold haze in the middle, no spotlight
          const haze = 0.14 * clamp01(t / 2.0) * (1 - 0.4 * clamp01((t - 4.0) / 1.2));
          if (haze > 0.004) {
            const g0 = ctx.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, Math.min(W, H) * 0.6);
            g0.addColorStop(0, 'rgba(96,118,210,' + haze.toFixed(3) + ')');
            g0.addColorStop(0.55, 'rgba(70,88,180,' + (haze * 0.5).toFixed(3) + ')');
            g0.addColorStop(1, 'rgba(40,50,120,0)');
            ctx.fillStyle = g0;
            ctx.fillRect(0, 0, W, H);
          }

          // 3) stars drift in and turn from white into DeepSeek blue
          const buckets = [[], [], []];
          const fadeIn = clamp01(t / 0.6);
          for (const p of parts) {
            const k = ease(clamp01((t - 1.2 - p.d) / 2.6));
            const dx = p.tx - p.x0, dy = p.ty - p.y0;
            const sw = Math.sin(k * Math.PI) * 0.18 * (1 - k);
            buckets[k < 0.34 ? 0 : (k < 0.70 ? 1 : 2)].push(
              p.x0 + dx * k - dy * sw,
              p.y0 + dy * k + dx * sw,
              (0.8 + 1.4 * k) * p.s);
          }
          const bucketCol = ['#ffffff', '#cdd6ff', '#93a4ff'];
          ctx.globalAlpha = 0.95 * fadeIn;
          for (let bi = 0; bi < 3; bi++) {
            const list = buckets[bi];
            if (!list.length) continue;
            ctx.fillStyle = bucketCol[bi];
            ctx.beginPath();
            for (let q = 0; q < list.length; q += 3) {
              ctx.moveTo(list[q] + list[q + 2], list[q + 1]);
              ctx.arc(list[q], list[q + 1], list[q + 2], 0, 6.2832);
            }
            ctx.fill();
          }
          ctx.globalAlpha = 1;

          // 4) it lights up once whole, then the light comes down as the words rise
          const rise = clamp01((t - 3.7) / 0.7);
          const fall = clamp01((t - 4.4) / 0.7);
          const glow = 0.42 * rise * (1 - 0.38 * fall);
          if (glow > 0.002) {
            const g = ctx.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, Math.min(W, H) * 0.42);
            g.addColorStop(0, 'rgba(178,192,255,' + glow.toFixed(3) + ')');
            g.addColorStop(0.45, 'rgba(126,146,255,' + (glow * 0.45).toFixed(3) + ')');
            g.addColorStop(1, 'rgba(90,110,255,0)');
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, W, H);
          }
          if (t > 3.85) word.classList.add('in');
          if (t > 5.30) close();
          else raf = requestAnimationFrame(frame);
        }

        layout();
        // absolute failsafe: whatever happens, the curtain lifts within 7.5s
        window.setTimeout(() => { if (!done) close(); }, 7500);
        window.addEventListener('resize', layout);
        window.addEventListener('pointerdown', close, true);
        window.addEventListener('keydown', close, true);
        raf = requestAnimationFrame(frame);
      }

      function mountShellCss() {
        if (document.getElementById(NS + '-shell-style')) return;
        const style = document.createElement('style');
        style.id = NS + '-shell-style';
        style.textContent = shellCss();
        (document.head || document.documentElement).appendChild(style);
      }

      function unmountShellCss() {
        document.getElementById(NS + '-shell-style')?.remove();
      }

      async function start() {
        load();
        save();
        if (!document.body) {
          await new Promise((resolve) => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
        }
        mountUi();
        applyEnabled();
        if (params.intro > 0.5) mountSplash();
      }

      function stop() {
        try { unmountSurface(); } catch { /* keep tearing down */ }
        while (cleanup.length) {
          try { cleanup.pop()(); } catch { /* one bad listener must not abort teardown */ }
        }
        for (const suffix of ['-canvas', '-ui-style', '-shell-style', '-btn', '-panel', '-splash', '-exit']) {
          document.getElementById(NS + suffix)?.remove();
        }
      }

      return Object.freeze({
        start, stop,
        getParams: () => ({ ...params }),
        // inspection hooks (tests, the standalone 2D demo page)
        getRenderMode: () => renderMode,
        isReady: () => surfaceReady,
        getError: () => surfaceError,
        getStats: () => {
          const s = drape && drape.getStats ? drape.getStats() : { mode: renderMode || null };
          return { ...s, renderMode, glVariant, ready: surfaceReady, error: surfaceError, forced2D };
        },
        setRenderer: (mode) => {
          if (mode !== 'auto' && mode !== 'webgl' && mode !== '2d') return false;
          params.renderer = mode;
          save();
          unmountSurface();
          forced2D = false;
          fallbacks = 0;
          mountSurface();
          return true;
        },
      });
    }

    exports.name = 'dsh-spectral-drape';
    exports.inject = [];
    // Both renderers are exported so app/index2d.html (and the test harness)
    // can drive the Canvas 2D drape directly, without the DSH shell.
    exports.__internals = { createDrape, createDrapeLadder, createDrape2D, probeGL, GL_VARIANTS, normalize, DEFAULTS, SLIDERS, SECTIONS, PRESETS };
    exports.apply = function apply(ctx) {
      // A page can re-apply the bundle without unloading the previous instance
      // (HMR, edits, reinstalls). Stop the old one first: stacked rAF loops
      // and WebGL contexts are what makes the effect progressively heavier.
      try { window.__spectralDrape?.stop(); } catch { /* stale instance */ }
      const controller = createController();
      window.__spectralDrape = controller;
      void controller.start();
      ctx.effect(() => () => {
        if (window.__spectralDrape === controller) window.__spectralDrape = null;
        controller.stop();
      }, 'spectral-drape: background surface');
    };

    return module.exports;
  },
});
