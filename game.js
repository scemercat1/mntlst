/*
  Rădăuți — a 3D walk-and-ride game in the real streets of Rădăuți, Bucovina.
  Map data © OpenStreetMap contributors (ODbL), converted by tools/osm_to_json.py.
  Three.js, no build step. Same look, menus and My Day account as The Lemon Garden.
*/
import * as THREE from './vendor/three.module.min.js';

const boot = Object.assign({ stage() {}, progress() {}, fail(e) { console.error(e); } }, window.__boot || {});
const MyDay = await import('./myday.js' + new URL(import.meta.url).search);

/* ====================================================================
   Small helpers
   ==================================================================== */
const $ = (id) => document.getElementById(id);
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const angleLerp = (a, b, t) => {
  let d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI;
  return a + d * t;
};
function pointInPoly(x, z, p) {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const xi = p[i][0], zi = p[i][1], xj = p[j][0], zj = p[j][1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi || 1e-9) + xi) inside = !inside;
  }
  return inside;
}
function closestOnSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return [ax + dx * t, az + dz * t];
}
function polyArea(p) {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, z1] = p[i];
    const [x2, z2] = p[(i + 1) % p.length];
    a += x1 * z2 - x2 * z1;
  }
  return a / 2;
}
function centroid(p) {
  let x = 0, z = 0;
  for (const q of p) {
    x += q[0];
    z += q[1];
  }
  return [x / p.length, z / p.length];
}
function loadPref(k, def) {
  try { return localStorage.getItem('radauti.' + k) ?? def; } catch (_) { return def; }
}
function savePref(k, v) {
  try { localStorage.setItem('radauti.' + k, v); } catch (_) { /* storage unavailable */ }
}
function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
function noiseFill(g, w, h, base, spread, n, size = 2) {
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  const r = mulberry32(n);
  for (let i = 0; i < n; i++) {
    const v = Math.floor((r() - 0.5) * spread);
    g.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${Math.abs(v) / 255})`;
    g.fillRect(r() * w, r() * h, size * (0.5 + r()), size * (0.5 + r()));
  }
}
function labelTexture(text, bg, fg, w = 512, h = 128, font = 64) {
  return canvasTex(w, h, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.fillStyle = fg;
    g.font = `800 ${font}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 4, w - 24);
  }, false);
}
function iconTexture(emoji, ring) {
  return canvasTex(128, 128, (g) => {
    g.beginPath();
    g.arc(64, 64, 58, 0, TAU);
    g.fillStyle = 'rgba(16,20,26,0.88)';
    g.fill();
    g.lineWidth = 7;
    g.strokeStyle = ring;
    g.stroke();
    g.font = '64px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(emoji, 64, 70);
  }, false);
}

/* ====================================================================
   Renderer, scene, sky and light
   ==================================================================== */
const canvas = $('scene');
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
if (isTouch) document.body.classList.add('touch');
let gfx = loadPref('gfx', isTouch ? 'low' : 'high');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
function applyGfx() {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, gfx === 'high' ? 2 : 1.25));
  renderer.shadowMap.enabled = gfx === 'high';
  if (sun) sun.castShadow = gfx === 'high';
  $('setGfx').textContent = gfx === 'high' ? 'High' : 'Low';
  $('gfxNote').textContent = gfx === 'high' ? 'High: shadows and a sharper image' : 'Low: faster, for phones and older PCs';
}
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.3, 3000);
scene.fog = new THREE.Fog(0xbfd4e6, 140, 1300);
let sun = null;
const hemi = new THREE.HemisphereLight(0xdfeeff, 0x4a5a3a, 1.1);
scene.add(hemi);
sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 400 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
applyGfx();

const skyUniforms = { top: { value: new THREE.Color(0x3f7fd0) }, horizon: { value: new THREE.Color(0xcfe3f2) }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color(0xfff2d0) } };
const sky = new THREE.Mesh(new THREE.SphereGeometry(2600, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyUniforms,
  vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 sunDir; uniform vec3 sunCol; varying vec3 vP;
    void main(){ float h = clamp(vP.y, 0.0, 1.0); vec3 c = mix(horizon, top, pow(h, 0.55));
    float s = max(dot(vP, normalize(sunDir)), 0.0); c += sunCol * (pow(s, 600.0) * 2.5 + pow(s, 12.0) * 0.25);
    gl_FragColor = vec4(c, 1.0); }`,
}));
scene.add(sky);

window.addEventListener('resize', resize);
function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
resize();

/* ====================================================================
   Materials and textures
   ==================================================================== */
const mats = {};
const tex = {};
function std(color, o = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...o });
}
function buildMaterials() {
  tex.grass = canvasTex(256, 256, (g, w, h) => {
    noiseFill(g, w, h, '#62b23c', 80, 5000, 2);
    for (let i = 0; i < 900; i++) {
      g.strokeStyle = `rgba(${40 + Math.random() * 40},${90 + Math.random() * 60},30,0.5)`;
      const x = Math.random() * w, y = Math.random() * h;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + rnd(-2, 2), y - rnd(3, 7));
      g.stroke();
    }
  });
  tex.grass.repeat.set(900, 900);
  tex.asphalt = canvasTex(256, 256, (g, w, h) => noiseFill(g, w, h, '#4b4e52', 70, 9000, 1.6));
  tex.pave = canvasTex(256, 256, (g, w, h) => {
    noiseFill(g, w, h, '#b9b4aa', 40, 3000, 1.5);
    g.strokeStyle = 'rgba(80,75,70,0.45)';
    g.lineWidth = 2;
    for (let i = 0; i <= 8; i++) {
      g.beginPath(); g.moveTo(i * 32, 0); g.lineTo(i * 32, h); g.stroke();
      g.beginPath(); g.moveTo(0, i * 32); g.lineTo(w, i * 32); g.stroke();
    }
  });
  tex.dirt = canvasTex(256, 256, (g, w, h) => noiseFill(g, w, h, '#8a7553', 80, 6000, 2.5));
  // facade: 4 x 4 bays (each bay 3.2 m wide, one 3 m floor), plaster with windows
  const bays = mulberry32(77);
  const litMap = [];
  for (let i = 0; i < 16; i++) litMap.push(bays() < 0.42);
  tex.facade = canvasTex(512, 512, (g, w, h) => {
    noiseFill(g, w, h, '#f4f1ea', 26, 6000, 2);
    for (let by = 0; by < 4; by++) {
      for (let bx = 0; bx < 4; bx++) {
        const x0 = bx * 128, y0 = by * 128;
        g.fillStyle = 'rgba(0,0,0,0.06)';
        g.fillRect(x0, y0 + 120, 128, 8);
        g.fillStyle = '#e9e4da';
        g.fillRect(x0 + 30, y0 + 22, 68, 78);
        g.fillStyle = '#3c4a57';
        g.fillRect(x0 + 36, y0 + 28, 56, 66);
        g.fillStyle = 'rgba(180,210,230,0.35)';
        g.fillRect(x0 + 38, y0 + 30, 24, 30);
        g.fillStyle = '#e9e4da';
        g.fillRect(x0 + 62, y0 + 28, 4, 66);
        g.fillRect(x0 + 26, y0 + 98, 76, 6);
      }
    }
  });
  tex.facadeLit = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    for (let by = 0; by < 4; by++) {
      for (let bx = 0; bx < 4; bx++) {
        if (!litMap[by * 4 + bx]) continue;
        g.fillStyle = bx % 2 ? '#ffcf8a' : '#ffe3b0';
        g.fillRect(bx * 128 + 36, by * 128 + 28, 56, 66);
      }
    }
  });
  tex.roof = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) {
      g.fillStyle = 'rgba(0,0,0,0.22)';
      g.fillRect(0, y + 12, w, 4);
      for (let x = (y / 16) % 2 ? 0 : 10; x < w; x += 20) {
        g.fillStyle = 'rgba(0,0,0,0.12)';
        g.fillRect(x, y, 2, 16);
      }
    }
  });
  tex.flatRoof = canvasTex(256, 256, (g, w, h) => noiseFill(g, w, h, '#77787a', 60, 7000, 1.6));
  const strip = (color, map, o = {}) => std(color, { map, side: THREE.DoubleSide, polygonOffset: true, ...o });
  mats.ground = std(0xffffff, { map: tex.grass, roughness: 1 });
  mats.asphalt = strip(0xffffff, tex.asphalt, { roughness: 0.92, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
  mats.minorRoad = strip(0xe6e6e6, tex.asphalt, { roughness: 0.92, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
  mats.service = strip(0xd8d8d8, tex.asphalt, { roughness: 0.95, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  mats.sidewalk = strip(0xffffff, tex.pave, { roughness: 0.9, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  mats.foot = strip(0xe8e0d0, tex.pave, { roughness: 0.9, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  mats.track = strip(0xffffff, tex.dirt, { roughness: 1, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  mats.line = strip(0xf2f2ee, null, { roughness: 0.6, polygonOffsetFactor: -8, polygonOffsetUnits: -8 });
  mats.walls = std(0xffffff, { map: tex.facade, vertexColors: true, emissive: 0xffffff, emissiveMap: tex.facadeLit, emissiveIntensity: 0, roughness: 0.92 });
  mats.roof = std(0xffffff, { map: tex.roof, vertexColors: true, roughness: 0.8 });
  mats.flatRoof = std(0xffffff, { map: tex.flatRoof, roughness: 0.95 });
  const area = (c, map, f) => strip(c, map, { roughness: 1, polygonOffsetFactor: f, polygonOffsetUnits: f });
  mats.area = {
    park: area(0x6aa04a, tex.grass, -1), grass: area(0x7aa651, tex.grass, -1), pitch: area(0x4f9a3e, tex.grass, -1),
    farm: area(0xb9a96a, tex.dirt, -1), forest: area(0x3f6b33, tex.grass, -1), cemetery: area(0x6f8c58, tex.grass, -1),
    water: strip(0x3d7fae, null, { roughness: 0.12, metalness: 0.2, transparent: true, opacity: 0.92, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    parking: area(0x8a8c8f, tex.asphalt, -2), plaza: area(0xffffff, tex.pave, -2), industrial: area(0xa7a49d, tex.pave, -1),
  };
  mats.white = std(0xf5f2ea);
  mats.cream = std(0xf1e4c8, { roughness: 0.8 });
  mats.stone = std(0xb7b0a3, { roughness: 0.95 });
  mats.darkStone = std(0x7d766c, { roughness: 0.95 });
  mats.gold = std(0xd8b04a, { roughness: 0.3, metalness: 0.9 });
  mats.greenRoof = std(0x3f6a58, { roughness: 0.55, metalness: 0.4 });
  mats.bronze = std(0x4f5d45, { roughness: 0.45, metalness: 0.75 });
  mats.metal = std(0x9aa2aa, { roughness: 0.4, metalness: 0.7 });
  mats.darkMetal = std(0x2b2f34, { roughness: 0.5, metalness: 0.6 });
  mats.rubber = std(0x161616, { roughness: 0.95 });
  mats.wood = std(0x8b6a43, { roughness: 0.9 });
  mats.waterJet = new THREE.MeshBasicMaterial({ color: 0xd9f1ff, transparent: true, opacity: 0.55 });
  mats.lampOn = new THREE.MeshStandardMaterial({ color: 0xfff1c8, emissive: 0xffd27a, emissiveIntensity: 0 });
  mats.beacon = new THREE.MeshBasicMaterial({ color: 0xffc83d, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide });
  mats.gloves = std(0xff7a1a, { roughness: 0.6 });
}

/* ====================================================================
   Geometry builder
   ==================================================================== */
class GeoBuf {
  constructor(colors = false) {
    this.pos = [];
    this.nor = [];
    this.uv = [];
    this.col = colors ? [] : null;
  }
  // Adds a triangle; flips it if needed so that it faces along n.
  tri(a, b, c, n, ua, ub, uc, col) {
    const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
    const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
    const cx = aby * acz - abz * acy, cy = abz * acx - abx * acz, cz = abx * acy - aby * acx;
    if (cx * n[0] + cy * n[1] + cz * n[2] < 0) {
      [b, c] = [c, b];
      [ub, uc] = [uc, ub];
    }
    this.pos.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) this.nor.push(n[0], n[1], n[2]);
    this.uv.push(...ua, ...ub, ...uc);
    if (this.col) for (let i = 0; i < 3; i++) this.col.push(col[0], col[1], col[2]);
  }
  quad(a, b, c, d, n, ua, ub, uc, ud, col) {
    this.tri(a, b, c, n, ua, ub, uc, col);
    this.tri(a, c, d, n, ua, uc, ud, col);
  }
  get empty() {
    return this.pos.length === 0;
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.col) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}
const UP = [0, 1, 0];
// flat ribbon along a polyline (roads, sidewalks, rivers)
function ribbon(buf, pts, width, y, uvLen = 4) {
  const hw = width / 2;
  let along = 0;
  let prevL = null;
  let prevR = null;
  let prevV = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1];
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl;
    tz /= tl;
    let nx = -tz, nz = tx;
    let m = 1;
    if (i > 0 && i < pts.length - 1) {
      const sx = p[0] - a[0], sz = p[1] - a[1];
      const sl = Math.hypot(sx, sz) || 1;
      m = 1 / Math.max(0.45, Math.abs(nx * (-sz / sl) + nz * (sx / sl)));
    }
    if (i > 0) along += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
    const L = [p[0] + nx * hw * m, y, p[1] + nz * hw * m];
    const R = [p[0] - nx * hw * m, y, p[1] - nz * hw * m];
    const v = along / uvLen;
    if (prevL) buf.quad(prevL, prevR, R, L, UP, [0, prevV], [1, prevV], [1, v], [0, v]);
    prevL = L;
    prevR = R;
    prevV = v;
  }
}
function disc(buf, x, z, r, y, seg = 12) {
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * TAU, a1 = ((i + 1) / seg) * TAU;
    buf.tri([x, y, z], [x + Math.cos(a0) * r, y, z + Math.sin(a0) * r], [x + Math.cos(a1) * r, y, z + Math.sin(a1) * r], UP,
      [0.5, 0.5], [0.5 + Math.cos(a0) * 0.5, 0.5 + Math.sin(a0) * 0.5], [0.5 + Math.cos(a1) * 0.5, 0.5 + Math.sin(a1) * 0.5]);
  }
}
function flatPoly(buf, ring, y, uvScale = 8, col) {
  const contour = ring.map((p) => new THREE.Vector2(p[0], p[1]));
  let tris;
  try {
    tris = THREE.ShapeUtils.triangulateShape(contour, []);
  } catch (_) {
    return;
  }
  for (const [i, j, k] of tris) {
    const a = ring[i], b = ring[j], c = ring[k];
    buf.tri([a[0], y, a[1]], [b[0], y, b[1]], [c[0], y, c[1]], UP,
      [a[0] / uvScale, a[1] / uvScale], [b[0] / uvScale, b[1] / uvScale], [c[0] / uvScale, c[1] / uvScale], col);
  }
}

/* ====================================================================
   The town, built from the OpenStreetMap data
   ==================================================================== */
const world = {
  data: null, bounds: null, buildings: [], grid: new Map(), roads: [], graph: null, pois: [],
  shops: [], places: [], landmarks: {}, lamps: [], camp: null, roadGrid: null,
};
const CELL = 24;
const cellKey = (cx, cz) => cx * 100000 + cz;
function gridAdd(i, b) {
  for (let cx = Math.floor(b.minx / CELL); cx <= Math.floor(b.maxx / CELL); cx++) {
    for (let cz = Math.floor(b.minz / CELL); cz <= Math.floor(b.maxz / CELL); cz++) {
      const k = cellKey(cx, cz);
      let l = world.grid.get(k);
      if (!l) world.grid.set(k, (l = []));
      l.push(i);
    }
  }
}
function buildingsNear(x, z) {
  return world.grid.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL))) || [];
}
function insideBuilding(x, z, pad = 0) {
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const l = world.grid.get(cellKey(Math.floor(x / CELL) + dx, Math.floor(z / CELL) + dz));
      if (!l) continue;
      for (const i of l) {
        const b = world.buildings[i];
        if (x < b.minx - pad || x > b.maxx + pad || z < b.minz - pad || z > b.maxz + pad) continue;
        if (pointInPoly(x, z, b.p)) return b;
        if (pad > 0) {
          for (let k = 0; k < b.p.length; k++) {
            const a = b.p[k], c = b.p[(k + 1) % b.p.length];
            const q = closestOnSeg(x, z, a[0], a[1], c[0], c[1]);
            if (Math.hypot(x - q[0], z - q[1]) < pad) return b;
          }
        }
      }
    }
  }
  return null;
}
// pushes a circle at (o.x, o.z) out of every building it overlaps
function collideBuildings(o, r) {
  const l = buildingsNear(o.x, o.z);
  for (const i of l) {
    const b = world.buildings[i];
    if (o.x < b.minx - r || o.x > b.maxx + r || o.z < b.minz - r || o.z > b.maxz + r) continue;
    const inside = pointInPoly(o.x, o.z, b.p);
    let best = Infinity, bx = 0, bz = 0;
    for (let k = 0; k < b.p.length; k++) {
      const a = b.p[k], c = b.p[(k + 1) % b.p.length];
      const q = closestOnSeg(o.x, o.z, a[0], a[1], c[0], c[1]);
      const d = Math.hypot(o.x - q[0], o.z - q[1]);
      if (d < best) {
        best = d;
        bx = q[0];
        bz = q[1];
      }
    }
    if (inside) {
      const dx = bx - o.x, dz = bz - o.z, d = Math.hypot(dx, dz) || 1;
      o.x = bx + (dx / d) * r;
      o.z = bz + (dz / d) * r;
    } else if (best < r) {
      const dx = o.x - bx, dz = o.z - bz, d = best || 1;
      o.x = bx + (dx / d) * r;
      o.z = bz + (dz / d) * r;
    }
  }
}
// rough occupancy of the roads, used to keep trees and lamps off the asphalt
const RG = 2;
function roadMark(x, z, r) {
  const g = world.roadGrid;
  for (let gx = Math.floor((x - r - g.x0) / RG); gx <= Math.floor((x + r - g.x0) / RG); gx++) {
    for (let gz = Math.floor((z - r - g.z0) / RG); gz <= Math.floor((z + r - g.z0) / RG); gz++) {
      if (gx >= 0 && gz >= 0 && gx < g.w && gz < g.h) g.a[gz * g.w + gx] = 1;
    }
  }
}
function onRoad(x, z) {
  const g = world.roadGrid;
  const gx = Math.floor((x - g.x0) / RG), gz = Math.floor((z - g.z0) / RG);
  return gx < 0 || gz < 0 || gx >= g.w || gz >= g.h ? false : g.a[gz * g.w + gx] === 1;
}

const PLASTER = [[0.96, 0.94, 0.88], [0.95, 0.9, 0.78], [0.93, 0.86, 0.72], [0.86, 0.9, 0.82], [0.95, 0.85, 0.82], [0.84, 0.88, 0.93], [0.9, 0.87, 0.8], [0.98, 0.97, 0.95]];
const BLOCK = [[0.9, 0.9, 0.88], [0.86, 0.86, 0.84], [0.93, 0.9, 0.82], [0.82, 0.86, 0.88]];
const ROOFS = [[0.66, 0.27, 0.18], [0.55, 0.22, 0.16], [0.42, 0.24, 0.2], [0.36, 0.38, 0.4], [0.6, 0.34, 0.22], [0.3, 0.33, 0.36]];

function buildingHeight(b, area, r) {
  if (b.h) return b.h;
  if (b.l) return b.l * 3 + 0.5;
  const k = b.k;
  if (k === 'apartments' || /^Bloc/i.test(b.n || '')) return 12.5;
  if (k === 'garages' || k === 'garage' || k === 'shed' || k === 'roof') return 2.6;
  if (k === 'church' || b.a === 'place_of_worship') return 11;
  if (k === 'industrial' || k === 'warehouse' || k === 'commercial' || k === 'retail' || b.s === 'supermarket') return 7;
  if (k === 'school' || k === 'hotel' || k === 'hospital' || k === 'public') return 10;
  if (area < 40) return 2.8;
  if (area < 220) return r() < 0.62 ? 3.3 : 6.2;
  if (area < 600) return 6.4;
  if (area < 1600) return r() < 0.5 ? 9.5 : 12.5;
  return 8;
}

function buildWorld(data) {
  world.data = data;
  const [x0, z0, x1, z1] = data.bounds;
  world.bounds = { x0, z0, x1, z1 };
  const pad = 200;
  world.roadGrid = { x0: x0 - pad, z0: z0 - pad, w: Math.ceil((x1 - x0 + 2 * pad) / RG), h: Math.ceil((z1 - z0 + 2 * pad) / RG) };
  world.roadGrid.a = new Uint8Array(world.roadGrid.w * world.roadGrid.h);

  // ground
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(7200, 7200), mats.ground);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  world.ground = ground;

  // areas: parks, fields, water, parking, squares
  const areaBufs = {};
  for (const a of data.areas) {
    const buf = areaBufs[a.t] || (areaBufs[a.t] = new GeoBuf());
    flatPoly(buf, a.p, a.t === 'water' ? 0.03 : 0.015, a.t === 'farm' ? 20 : 8);
  }
  for (const [t, buf] of Object.entries(areaBufs)) {
    if (buf.empty) continue;
    const m = new THREE.Mesh(buf.geometry(), mats.area[t] || mats.area.grass);
    m.receiveShadow = true;
    scene.add(m);
  }

  // roads, sidewalks, centre lines
  const bufs = { major: new GeoBuf(), minor: new GeoBuf(), service: new GeoBuf(), foot: new GeoBuf(), track: new GeoBuf(), side: new GeoBuf(), line: new GeoBuf(), water: new GeoBuf() };
  const Y = { major: 0.06, minor: 0.055, service: 0.05, foot: 0.045, track: 0.04 };
  const degree = new Map();
  const maxW = new Map();
  for (const r of data.roads) {
    const buf = bufs[r.t];
    ribbon(buf, r.p, r.w, Y[r.t], r.t === 'track' ? 6 : 4);
    if (r.t === 'major' || r.t === 'minor') ribbon(bufs.side, r.p, r.w + 3.6, 0.035, 3);
    for (let i = 0; i < r.g.length; i++) {
      const v = r.g[i];
      degree.set(v, (degree.get(v) || 0) + (i === 0 || i === r.g.length - 1 ? 1 : 2));
      if ((maxW.get(v) || [0])[0] < r.w) maxW.set(v, [r.w, r.t]);
    }
    for (let i = 0; i < r.p.length - 1; i++) {
      const [ax, az] = r.p[i];
      const [bx, bz] = r.p[i + 1];
      const L = Math.hypot(bx - ax, bz - az);
      for (let s = 0; s <= L; s += 1.5) roadMark(ax + ((bx - ax) * s) / (L || 1), az + ((bz - az) * s) / (L || 1), r.w / 2 + (r.t === 'major' || r.t === 'minor' ? 1.8 : 0.4));
      // dashed centre line on the main roads
      if (r.t === 'major') {
        const dx = (bx - ax) / (L || 1), dz = (bz - az) / (L || 1);
        for (let s = 1; s + 3 < L; s += 7) {
          ribbon(bufs.line, [[ax + dx * s, az + dz * s], [ax + dx * (s + 3), az + dz * (s + 3)]], 0.14, 0.066, 4);
        }
      }
    }
  }
  // fill the corners where streets meet
  for (const [v, d] of degree) {
    if (d === 2) continue;
    const [w, t] = maxW.get(v);
    const [x, z] = data.verts[v];
    disc(bufs[t], x, z, w / 2, Y[t] - 0.002, 14);
    if (t === 'major' || t === 'minor') disc(bufs.side, x, z, w / 2 + 1.8, 0.034, 14);
  }
  for (const w of data.water) ribbon(bufs.water, w.p, w.w, 0.03, 6);
  const roadMat = { major: mats.asphalt, minor: mats.minorRoad, service: mats.service, foot: mats.foot, track: mats.track, side: mats.sidewalk, line: mats.line, water: mats.area.water };
  for (const [k, buf] of Object.entries(bufs)) {
    if (buf.empty) continue;
    const m = new THREE.Mesh(buf.geometry(), roadMat[k]);
    m.receiveShadow = true;
    scene.add(m);
  }
  // railway: two rails and sleepers
  const railBuf = new GeoBuf();
  const sleeperBuf = new GeoBuf();
  for (const pts of data.rails) {
    ribbon(sleeperBuf, pts, 2.6, 0.045, 0.7);
    for (const off of [-0.72, 0.72]) {
      const shifted = pts.map((p, i) => {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
        const tx = b[0] - a[0], tz = b[1] - a[1], tl = Math.hypot(tx, tz) || 1;
        return [p[0] - (tz / tl) * off, p[1] + (tx / tl) * off];
      });
      ribbon(railBuf, shifted, 0.1, 0.16, 4);
    }
  }
  if (!railBuf.empty) {
    scene.add(new THREE.Mesh(railBuf.geometry(), mats.metal));
    const sl = new THREE.Mesh(sleeperBuf.geometry(), std(0x6d5a44, { side: THREE.DoubleSide }));
    scene.add(sl);
  }

  // walking network (for the townsfolk and the deliveries)
  const adj = data.verts.map(() => []);
  const walkable = new Set(['major', 'minor', 'service', 'foot', 'track']);
  for (const r of data.roads) {
    if (!walkable.has(r.t)) continue;
    const off = r.t === 'major' || r.t === 'minor' ? r.w / 2 + 1.2 : 0;
    for (let i = 0; i < r.g.length - 1; i++) {
      const a = r.g[i], b = r.g[i + 1];
      if (a === b) continue;
      adj[a].push({ to: b, off, name: r.n });
      adj[b].push({ to: a, off, name: r.n });
    }
  }
  world.graph = { verts: data.verts, adj, vgrid: new Map() };
  data.verts.forEach((v, i) => {
    if (!adj[i].length) return;
    const k = cellKey(Math.floor(v[0] / 60), Math.floor(v[1] / 60));
    let l = world.graph.vgrid.get(k);
    if (!l) world.graph.vgrid.set(k, (l = []));
    l.push(i);
  });
  world.roads = data.roads;

  buildBuildings(data);
  buildLandmarks(data);
  buildTrees(data);
  buildLamps(data);
  buildParkedCars(data);
  buildHippodrome();
  world.pois = data.pois;
}

function nearestVertex(x, z, maxCells = 3) {
  let best = -1, bd = Infinity;
  const g = world.graph;
  const cx = Math.floor(x / 60), cz = Math.floor(z / 60);
  for (let r = 0; r <= maxCells; r++) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const l = g.vgrid.get(cellKey(cx + dx, cz + dz));
        if (!l) continue;
        for (const i of l) {
          const v = g.verts[i];
          const d = Math.hypot(v[0] - x, v[1] - z);
          if (d < bd) {
            bd = d;
            best = i;
          }
        }
      }
    }
    if (best >= 0 && r >= 1) break;
  }
  return best;
}
function streetNear(x, z) {
  const v = nearestVertex(x, z);
  if (v < 0) return 'Rădăuți';
  const e = world.graph.adj[v].find((a) => a.name);
  return e ? e.name : 'Rădăuți';
}

/* ---------- facades: six styles so the streets look different ---------- */
// Each texture holds 4 × 4 bays: a bay is 3.2 m wide and one floor (3 m) high.
// The bottom row of the texture is the ground floor.
const FACADE_STYLES = ['house', 'old', 'block', 'shop', 'industrial', 'hospital'];
function facadeAtlas(style) {
  const r = mulberry32(style.length * 977 + 13);
  const wins = [];
  const glass = (g, x, y, w, h) => {
    g.fillStyle = '#34495e';
    g.fillRect(x, y, w, h);
    g.fillStyle = 'rgba(190,220,240,0.35)';
    g.fillRect(x + 2, y + 2, w * 0.45, h * 0.45);
    wins.push([x, y, w, h]);
  };
  const map = canvasTex(512, 512, (g) => {
    const base = { house: '#f7f3ea', old: '#f6eedc', block: '#efefec', shop: '#f4f2ee', industrial: '#cfd3d8', hospital: '#fdfdfd' }[style];
    noiseFill(g, 512, 512, base, 20, 4000, 2);
    for (let by = 0; by < 4; by++) {
      for (let bx = 0; bx < 4; bx++) {
        const x0 = bx * 128, y0 = by * 128, ground = by === 3;
        if (style === 'industrial') {
          g.fillStyle = 'rgba(0,0,0,0.09)';
          for (let x = 0; x < 128; x += 10) g.fillRect(x0 + x, y0, 3, 128);
          if (by === 2 && bx % 2 === 0) glass(g, x0 + 16, y0 + 30, 96, 26);
          continue;
        }
        if (style === 'hospital') {
          g.fillStyle = '#e8eef4';
          g.fillRect(x0, y0 + 96, 128, 32);
          glass(g, x0 + 4, y0 + 34, 120, 50);
          g.fillStyle = '#ffffff';
          g.fillRect(x0 + 62, y0 + 34, 4, 50);
          continue;
        }
        if ((style === 'shop' || style === 'old') && ground) {
          g.fillStyle = '#3b3f45';
          g.fillRect(x0 + 4, y0 + 22, 120, 106);
          glass(g, x0 + 10, y0 + 30, 108, 92);
          g.fillStyle = '#3b3f45';
          g.fillRect(x0 + 62, y0 + 30, 4, 92);
          continue;
        }
        if (style === 'block') {
          g.fillStyle = 'rgba(0,0,0,0.12)';
          g.fillRect(x0, y0, 2, 128);
          g.fillRect(x0, y0, 128, 2);
          g.fillStyle = '#ffffff';
          g.fillRect(x0 + 22, y0 + 14, 84, 70);
          glass(g, x0 + 27, y0 + 19, 74, 60);
          g.fillStyle = '#ffffff';
          g.fillRect(x0 + 62, y0 + 19, 4, 60);
          if (!ground && bx % 2 === 1) {
            g.fillStyle = '#d9d4ca';
            g.fillRect(x0 + 10, y0 + 86, 108, 34);
            g.fillStyle = 'rgba(0,0,0,0.25)';
            for (let x = 14; x < 116; x += 8) g.fillRect(x0 + x, y0 + 88, 2, 30);
          }
          continue;
        }
        if (style === 'old') {
          g.fillStyle = 'rgba(120,100,70,0.28)';
          g.fillRect(x0, y0, 128, 7);
          g.fillRect(x0, y0 + 104, 128, 5);
          g.fillStyle = 'rgba(255,255,255,0.7)';
          g.fillRect(x0 + 30, y0 + 14, 68, 86);
          glass(g, x0 + 38, y0 + 26, 52, 70);
          g.fillStyle = 'rgba(255,255,255,0.9)';
          g.beginPath();
          g.arc(x0 + 64, y0 + 26, 26, Math.PI, 0);
          g.fill();
          g.fillStyle = '#34495e';
          g.beginPath();
          g.arc(x0 + 64, y0 + 28, 20, Math.PI, 0);
          g.fill();
          continue;
        }
        // house: a window with green wooden shutters
        if (ground && bx === 1) continue;   // the door goes here
        g.fillStyle = '#ffffff';
        g.fillRect(x0 + 34, y0 + 30, 60, 62);
        glass(g, x0 + 39, y0 + 35, 50, 52);
        g.fillStyle = '#ffffff';
        g.fillRect(x0 + 62, y0 + 35, 4, 52);
        const sh = ['#3f6e48', '#7a4a2a', '#2f5d8a'][(bx + by) % 3];
        g.fillStyle = sh;
        g.fillRect(x0 + 18, y0 + 30, 15, 62);
        g.fillRect(x0 + 95, y0 + 30, 15, 62);
        g.fillStyle = 'rgba(0,0,0,0.18)';
        for (let y = 34; y < 90; y += 6) {
          g.fillRect(x0 + 18, y0 + y, 15, 2);
          g.fillRect(x0 + 95, y0 + y, 15, 2);
        }
        g.fillStyle = '#d8d2c4';
        g.fillRect(x0 + 30, y0 + 92, 68, 6);
      }
    }
  });
  const lit = canvasTex(512, 512, (g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, 512, 512);
    for (const [x, y, w, h] of wins) {
      if (r() > 0.45) continue;
      g.fillStyle = r() < 0.5 ? '#ffcf8a' : '#ffe6b8';
      g.fillRect(x, y, w, h);
    }
  });
  return { map, lit };
}
// bright wall colours, like the painted houses of Bucovina
const WALLS = {
  house: [[1, 0.88, 0.6], [0.7, 0.86, 1], [0.78, 0.94, 0.72], [1, 0.76, 0.66], [1, 1, 1], [0.96, 0.82, 0.95], [0.9, 0.84, 0.72], [1, 0.95, 0.75]],
  old: [[1, 0.9, 0.7], [0.98, 0.84, 0.74], [0.86, 0.92, 0.8], [1, 0.98, 0.9], [0.9, 0.86, 0.96]],
  block: [[0.95, 0.95, 0.93], [0.88, 0.9, 0.95], [0.98, 0.92, 0.8], [0.86, 0.94, 0.88]],
  shop: [[1, 1, 1], [0.96, 0.94, 0.9], [0.9, 0.93, 0.96]],
  industrial: [[0.8, 0.82, 0.85], [0.72, 0.76, 0.8], [0.85, 0.8, 0.72]],
  hospital: [[1, 1, 1]],
};
const ROOF_COLORS = [[0.78, 0.22, 0.14], [0.62, 0.18, 0.12], [0.4, 0.26, 0.2], [0.32, 0.34, 0.38], [0.85, 0.36, 0.18], [0.24, 0.42, 0.3]];

/* ---------- signs with the real names, in the shops' own colours ---------- */
const BRANDS = [
  [/Kaufland/i, '#e10915', '#ffffff'], [/Lidl/i, '#0050aa', '#fff000'], [/Profi/i, '#f39200', '#ffffff'],
  [/Penny/i, '#cd1719', '#ffef00'], [/Mesopotamia/i, '#5a1414', '#f2c14e'], [/Național|National/i, '#6b1d2a', '#f3d58a'],
  [/Orso Bruno/i, '#3b2414', '#f5deb3'], [/Spital/i, '#ffffff', '#c62828'], [/Farmac|Catena/i, '#2e7d32', '#ffffff'],
  [/BCR/, '#005baa', '#ffffff'], [/Banca Transilvania/i, '#00337f', '#ffd200'], [/CEC/, '#00843d', '#ffffff'],
  [/Raiffeisen/i, '#fff200', '#1a1a1a'], [/Alpha Bank/i, '#0b3d91', '#ffffff'], [/UniCredit/i, '#e2001a', '#ffffff'],
  [/Petrom/i, '#003c71', '#ffffff'], [/Lukoil/i, '#d0021b', '#ffffff'], [/Pepco/i, '#0071ce', '#ffffff'],
  [/Orange/i, '#000000', '#ff7900'], [/Superbet/i, '#e30613', '#ffffff'], [/Fancourier|Fan Courier/i, '#0057a8', '#ffffff'],
  [/Konditorei|Cofet/i, '#f8bbd0', '#6a1b4d'], [/Zireto|Caf/i, '#4e342e', '#ffe0b2'], [/Gerald/i, '#1d2b3a', '#d4af37'],
  [/Primăria|Primaria/i, '#1d3557', '#ffffff'], [/Gara/i, '#0d47a1', '#ffffff'], [/Politia|Poliția/i, '#0d47a1', '#ffffff'],
  [/Kebab|Shaorma|Flora/i, '#bf360c', '#ffffff'], [/Hong Kong/i, '#c62828', '#ffd54f'], [/Unicarm/i, '#b71c1c', '#ffffff'],
  [/Berlin/i, '#212121', '#ffcc00'], [/Gamma|Epsilon/i, '#1565c0', '#ffffff'], [/Casa de Cultur/i, '#4a148c', '#ffffff'],
];
const KIND_COLORS = {
  restaurant: ['#2b2b2b', '#f3d58a'], fast_food: ['#bf360c', '#ffffff'], cafe: ['#4e342e', '#ffe0b2'], bar: ['#311b92', '#ffffff'],
  pub: ['#3e2723', '#ffcc80'], bakery: ['#8d6e63', '#ffffff'], pastry: ['#f8bbd0', '#6a1b4d'], supermarket: ['#1e88e5', '#ffffff'],
  convenience: ['#43a047', '#ffffff'], greengrocer: ['#2e7d32', '#ffffff'], bank: ['#0d47a1', '#ffffff'], pharmacy: ['#2e7d32', '#ffffff'],
  school: ['#1565c0', '#ffffff'], hospital: ['#ffffff', '#c62828'], townhall: ['#1d3557', '#ffffff'], post_office: ['#ffd600', '#1a237e'],
  fuel: ['#d32f2f', '#ffffff'], hotel: ['#263238', '#ffd54f'], museum: ['#5d4037', '#ffffff'], station: ['#0d47a1', '#ffffff'],
};
const NO_SIGN = new Set(['place_of_worship', 'parking', 'park', 'playground', 'pitch', 'waste_disposal', 'memorial', 'fountain',
  'social_facility', 'industrial', 'farmland', 'charging_station', 'atm', 'aquaculture', 'yes', 'house', 'detached', 'apartments',
  'stadium', 'zoo', 'horse_riding', 'place', 'vending_machine', 'bench', 'kindergarten', 'funeral_directors', 'stable']);
const signTexCache = new Map();
function signTexture(text, bg, fg) {
  const k = text + bg + fg;
  if (signTexCache.has(k)) return signTexCache.get(k);
  const w = 1024, h = 192;
  const t = canvasTex(w, h, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(0,0,0,0.25)';
    g.lineWidth = 10;
    g.strokeRect(5, 5, w - 10, h - 10);
    g.fillStyle = fg;
    let size = 110;
    g.font = `900 ${size}px system-ui, "Segoe UI", sans-serif`;
    while (g.measureText(text).width > w - 60 && size > 40) {
      size -= 6;
      g.font = `900 ${size}px system-ui, "Segoe UI", sans-serif`;
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 6);
  }, false);
  signTexCache.set(k, t);
  return t;
}
function signColors(p) {
  for (const [re, bg, fg] of BRANDS) if (re.test(p.n)) return [bg, fg];
  return KIND_COLORS[p.k] || ['#263238', '#ffffff'];
}
// a sign on a wall (x, z = point on the wall, n = outward direction)
function wallSign(text, colors, x, z, nx, nz, y, maxW, big) {
  const w = clamp(text.length * (big ? 0.55 : 0.36), 2.2, Math.max(2.2, maxW));
  const h = big ? 1.5 : 0.75;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: signTexture(text, colors[0], colors[1]), roughness: 0.5, emissive: 0xffffff, emissiveMap: signTexture(text, colors[0], colors[1]), emissiveIntensity: 0.15 }));
  m.position.set(x + nx * 0.08, y, z + nz * 0.08);
  m.rotation.y = Math.atan2(nx, nz);
  scene.add(m);
  signs.push(m);
  return m;
}
const signs = [];
// the wall that faces the street (for doors and signs)
function streetEdge(ring, sign) {
  let best = null;
  let longest = null;
  for (let k = 0; k < ring.length; k++) {
    const a = ring[k], c = ring[(k + 1) % ring.length];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (len < 2.2) continue;
    const nx = ((c[1] - a[1]) / len) * sign, nz = (-(c[0] - a[0]) / len) * sign;
    const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2;
    const e = { a, c, len, nx, nz, mx, mz };
    if (!longest || len > longest.len) longest = e;
    for (const d of [2, 4, 6, 8, 11, 14]) {
      if (onRoad(mx + nx * d, mz + nz * d)) {
        if (!best || d < best.d || (d === best.d && len > best.e.len)) best = { d, e };
        break;
      }
    }
  }
  return best ? best.e : longest;
}
function placeOnEdge(e, t) {
  return { x: e.a[0] + (e.c[0] - e.a[0]) * t, z: e.a[1] + (e.c[1] - e.a[1]) * t };
}

function buildBuildings(data) {
  const r = mulberry32(2024);
  // pass 1: footprints, heights and the collision grid
  data.buildings.forEach((b) => {
    const ring = b.p;
    if (ring.length < 3) return;
    const area = Math.abs(polyArea(ring));
    if (area < 5) return;
    const h = buildingHeight(b, area, r);
    const [cx, cz] = centroid(ring);
    const rec = { p: ring, h, n: b.n || '', k: b.k, a: b.a, s: b.s, cx, cz, area, pois: [], minx: Infinity, maxx: -Infinity, minz: Infinity, maxz: -Infinity };
    for (const q of ring) {
      rec.minx = Math.min(rec.minx, q[0]);
      rec.maxx = Math.max(rec.maxx, q[0]);
      rec.minz = Math.min(rec.minz, q[1]);
      rec.maxz = Math.max(rec.maxz, q[1]);
    }
    rec.outSign = polyArea(ring) > 0 ? 1 : -1;
    const i = world.buildings.length;
    world.buildings.push(rec);
    gridAdd(i, rec);
  });
  // which shops and offices are in which building
  for (const p of data.pois) {
    const b = insideBuilding(p.x, p.z, 0);
    if (b) b.pois.push(p);
  }
  // the hospital: the biggest building in the hospital grounds
  const hosp = data.pois.find((p) => /Spitalul Municipal/.test(p.n));
  if (hosp) {
    let big = null;
    for (const b of world.buildings) if (Math.hypot(b.cx - hosp.x, b.cz - hosp.z) < 130 && (!big || b.area > big.area)) big = b;
    if (big) {
      big.hospital = true;
      big.h = Math.max(big.h, 13);
      world.landmarks.hospital = { x: big.cx, z: big.cz, b: big };
    }
  }
  const mat = {};
  for (const st of FACADE_STYLES) {
    const { map, lit } = facadeAtlas(st);
    mat[st] = std(0xffffff, { map, vertexColors: true, emissive: 0xffffff, emissiveMap: lit, emissiveIntensity: 0, roughness: 0.75 });
  }
  world.wallMats = Object.values(mat);
  const tiles = new Map();
  const tile = (x, z) => {
    const k = `${Math.floor(x / 420)},${Math.floor(z / 420)}`;
    let t = tiles.get(k);
    if (!t) {
      t = { roofs: new GeoBuf(true), flat: new GeoBuf(), doors: new GeoBuf(true) };
      for (const st of FACADE_STYLES) t[st] = new GeoBuf(true);
      tiles.set(k, t);
    }
    return t;
  };
  const SHOPPY = new Set(['supermarket', 'convenience', 'restaurant', 'fast_food', 'cafe', 'bar', 'pub', 'bakery', 'pastry', 'bank', 'pharmacy', 'clothes', 'mobile_phone', 'department_store', 'greengrocer', 'butcher', 'florist', 'bookmaker', 'lottery', 'hairdresser', 'beauty', 'computer', 'doityourself', 'car_parts', 'wine', 'post_office']);
  // pass 2: walls, roofs and doors
  for (const rec of world.buildings) {
    const { p: ring, h, area, cx, cz } = rec;
    const dc = Math.hypot(cx, cz);
    const shopHere = rec.pois.some((p) => SHOPPY.has(p.k)) || ['commercial', 'retail', 'supermarket'].includes(rec.k);
    let style = 'house';
    if (rec.hospital) style = 'hospital';
    else if (['garages', 'garage', 'industrial', 'warehouse', 'shed', 'roof', 'stable'].includes(rec.k) || /Punct termic|Centrala/.test(rec.n)) style = 'industrial';
    else if (shopHere) style = h >= 6 && dc < 500 ? 'old' : 'shop';
    else if (rec.k === 'apartments' || /^Bloc/i.test(rec.n) || (h >= 9 && area > 250)) style = 'block';
    else if (dc < 380 && h >= 6) style = 'old';
    rec.style = style;
    const palette = WALLS[style];
    const col = palette[Math.floor(r() * palette.length)];
    rec.col = col;
    const t = tile(cx, cz);
    const buf = t[style];
    const sign = rec.outSign;
    let along = 0;
    for (let k = 0; k < ring.length; k++) {
      const a = ring[k], c = ring[(k + 1) % ring.length];
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      if (len < 0.05) continue;
      const nx = ((c[1] - a[1]) / len) * sign, nz = (-(c[0] - a[0]) / len) * sign;
      const u0 = along / 12.8, u1 = (along + len) / 12.8, v1 = h / 12;
      buf.quad([a[0], 0, a[1]], [c[0], 0, c[1]], [c[0], h, c[1]], [a[0], h, a[1]], [nx, 0, nz], [u0, 0], [u1, 0], [u1, v1], [u0, v1], col);
      along += len;
    }
    // a door on the side that faces the street
    const e = rec.a === 'place_of_worship' ? null : streetEdge(ring, sign);
    rec.front = e;
    if (e && area > 12 && h > 2.5) {
      const glassDoor = style === 'shop' || style === 'old' || style === 'hospital';
      const dw = glassDoor ? 1.8 : 1.05, dh = glassDoor ? 2.4 : 2.1;
      const ux = (e.c[0] - e.a[0]) / e.len, uz = (e.c[1] - e.a[1]) / e.len;
      const ox = e.mx + e.nx * 0.05, oz = e.mz + e.nz * 0.05;
      const dcol = glassDoor ? [0.2, 0.26, 0.32] : [0.42, 0.26, 0.15];
      t.doors.quad([ox - ux * dw / 2, 0, oz - uz * dw / 2], [ox + ux * dw / 2, 0, oz + uz * dw / 2], [ox + ux * dw / 2, dh, oz + uz * dw / 2], [ox - ux * dw / 2, dh, oz - uz * dw / 2], [e.nx, 0, e.nz], [0, 0], [1, 0], [1, 1], [0, 1], dcol);
      // a small step in front of the door
      t.doors.quad([ox - ux * (dw / 2 + 0.2) + e.nx * 0.6, 0.12, oz - uz * (dw / 2 + 0.2) + e.nz * 0.6], [ox + ux * (dw / 2 + 0.2) + e.nx * 0.6, 0.12, oz + uz * (dw / 2 + 0.2) + e.nz * 0.6], [ox + ux * (dw / 2 + 0.2), 0.12, oz + uz * (dw / 2 + 0.2)], [ox - ux * (dw / 2 + 0.2), 0.12, oz - uz * (dw / 2 + 0.2)], UP, [0, 0], [1, 0], [1, 1], [0, 1], [0.72, 0.7, 0.66]);
    }
    const pitched = style === 'house' && h <= 7 && area < 320 && rec.a !== 'place_of_worship';
    if (pitched) hipRoof(t.roofs, ring, h, ROOF_COLORS[Math.floor(r() * ROOF_COLORS.length)]);
    else flatPoly(t.flat, ring, h, 6);
  }
  const doorMat = std(0xffffff, { vertexColors: true, roughness: 0.6 });
  for (const t of tiles.values()) {
    const parts = [[t.roofs, mats.roof], [t.flat, mats.flatRoof], [t.doors, doorMat]];
    for (const st of FACADE_STYLES) parts.push([t[st], mat[st]]);
    for (const [buf, m] of parts) {
      if (buf.empty) continue;
      const mesh = new THREE.Mesh(buf.geometry(), m);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);
    }
  }
  buildSigns(data);
}
// a sign for every named shop, restaurant, bank, school… on the wall that faces the street
const poiPlace = new Map();
function placeOfPoi(p) {
  if (poiPlace.has(p)) return poiPlace.get(p);
  const b = insideBuilding(p.x, p.z, 0);
  let res;
  if (b && b.front) {
    const list = b.pois.filter((q) => !NO_SIGN.has(q.k));
    const i = Math.max(0, list.indexOf(p));
    const tt = list.length > 1 ? (i + 1) / (list.length + 1) : 0.5;
    const w = placeOnEdge(b.front, tt);
    res = { wall: w, n: { x: b.front.nx, z: b.front.nz }, door: { x: w.x + b.front.nx * 1.6, z: w.z + b.front.nz * 1.6 }, b, maxW: b.front.len / Math.max(1, list.length) - 0.4 };
  } else {
    res = { wall: null, n: null, door: { x: p.x, z: p.z }, b: null, maxW: 4 };
  }
  poiPlace.set(p, res);
  return res;
}
function buildSigns(data) {
  for (const p of data.pois) {
    if (NO_SIGN.has(p.k) || !p.n) continue;
    const pl = placeOfPoi(p);
    const colors = signColors(p);
    const big = /Kaufland|Lidl|Penny|Profi|Spital|Primăria|Primaria|Gara/i.test(p.n);
    const text = p.n.length > 34 ? p.n.slice(0, 32) + '…' : p.n;
    if (pl.wall) {
      const y = Math.min(pl.b.h - (big ? 1 : 0.5), big ? 5 : 3.2);
      wallSign(text, colors, pl.wall.x, pl.wall.z, pl.n.x, pl.n.z, Math.max(2.6, y), pl.maxW, big);
    } else {
      // a sign on a post when the place is not inside a building
      const g = new THREE.Group();
      g.position.set(p.x, 0, p.z);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3, 8), mats.darkMetal);
      post.position.y = 1.5;
      g.add(post);
      const v = nearestVertex(p.x, p.z);
      const face = v >= 0 ? Math.atan2(world.graph.verts[v][0] - p.x, world.graph.verts[v][1] - p.z) : 0;
      const board = new THREE.Mesh(new THREE.PlaneGeometry(clamp(text.length * 0.3, 2, 5), 0.7), new THREE.MeshStandardMaterial({ map: signTexture(text, colors[0], colors[1]), side: THREE.DoubleSide, roughness: 0.5 }));
      board.position.y = 3.2;
      g.add(board);
      g.rotation.y = face;
      scene.add(g);
    }
  }
  // the hospital: a big lit sign and a red cross on the roof
  const H = world.landmarks.hospital;
  if (H && H.b.front) {
    const e = H.b.front;
    wallSign('SPITALUL MUNICIPAL RĂDĂUȚI', ['#ffffff', '#c62828'], e.mx, e.mz, e.nx, e.nz, H.b.h - 1.2, Math.min(16, e.len - 1), true);
    const cross = new THREE.Group();
    const red = new THREE.MeshStandardMaterial({ color: 0xd32f2f, emissive: 0xff2a2a, emissiveIntensity: 0.4 });
    const a = new THREE.Mesh(new THREE.BoxGeometry(1, 4, 0.4), red);
    const b2 = new THREE.Mesh(new THREE.BoxGeometry(4, 1, 0.4), red);
    cross.add(a, b2);
    cross.position.set(e.mx - e.nx * 2, H.b.h + 2.4, e.mz - e.nz * 2);
    cross.rotation.y = Math.atan2(e.nx, e.nz);
    scene.add(cross);
  }
}

// a hip roof over the smallest box around the footprint
function hipRoof(buf, ring, h, col) {
  let best = null;
  for (let k = 0; k < ring.length; k++) {
    const a = ring[k], c = ring[(k + 1) % ring.length];
    const ang = Math.atan2(c[1] - a[1], c[0] - a[0]);
    const ca = Math.cos(-ang), sa = Math.sin(-ang);
    let mnx = Infinity, mxx = -Infinity, mnz = Infinity, mxz = -Infinity;
    for (const q of ring) {
      const x = q[0] * ca - q[1] * sa, z = q[0] * sa + q[1] * ca;
      mnx = Math.min(mnx, x); mxx = Math.max(mxx, x); mnz = Math.min(mnz, z); mxz = Math.max(mxz, z);
    }
    const ar = (mxx - mnx) * (mxz - mnz);
    if (!best || ar < best.ar) best = { ar, ang, mnx, mxx, mnz, mxz };
  }
  const o = 0.35;
  let { mnx, mxx, mnz, mxz } = best;
  mnx -= o; mxx += o; mnz -= o; mxz += o;
  let along = 'x';
  let L = mxx - mnx, W = mxz - mnz;
  if (W > L) {
    along = 'z';
    [L, W] = [W, L];
  }
  const rh = Math.min(W * 0.42, 3.6);
  const ca = Math.cos(best.ang), sa = Math.sin(best.ang);
  const toW = (x, z, y) => [x * ca - z * sa, y, x * sa + z * ca];
  const midA = (mnx + mxx) / 2, midB = (mnz + mxz) / 2;
  const inset = Math.min(W / 2, L / 2 - 0.1);
  let corners, ridge;
  if (along === 'x') {
    corners = [[mnx, mnz], [mxx, mnz], [mxx, mxz], [mnx, mxz]];
    ridge = [[mnx + inset, midB], [mxx - inset, midB]];
  } else {
    corners = [[mnx, mnz], [mxx, mnz], [mxx, mxz], [mnx, mxz]];
    ridge = [[midA, mnz + inset], [midA, mxz - inset]];
  }
  const C = corners.map(([x, z]) => toW(x, z, h - 0.05));
  const R0 = toW(ridge[0][0], ridge[0][1], h + rh);
  const R1 = toW(ridge[1][0], ridge[1][1], h + rh);
  const face = (pts) => {
    const [a, b, c] = pts;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    if (n[1] < 0) n = n.map((v) => -v);
    const l = Math.hypot(...n) || 1;
    return n.map((v) => v / l);
  };
  const uv = (p) => [p[0] / 3, p[2] / 3 + p[1] / 3];
  const addTri = (a, b, c) => buf.tri(a, b, c, face([a, b, c]), uv(a), uv(b), uv(c), col);
  // the two long sides
  if (along === 'x') {
    addTri(C[0], C[1], R1); addTri(C[0], R1, R0);
    addTri(C[2], C[3], R0); addTri(C[2], R0, R1);
    addTri(C[1], C[2], R1);
    addTri(C[3], C[0], R0);
  } else {
    addTri(C[1], C[2], R1); addTri(C[1], R1, R0);
    addTri(C[3], C[0], R0); addTri(C[3], R0, R1);
    addTri(C[0], C[1], R0);
    addTri(C[2], C[3], R1);
  }
}

/* ---------- landmarks: churches, the cathedral, Bogdana, the statue, fountains ---------- */
function onion(r, h) {
  const pts = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const rr = r * Math.sin(Math.PI * Math.pow(t, 0.8)) * (1 + 0.25 * Math.sin(Math.PI * t * 1.4));
    pts.push(new THREE.Vector2(Math.max(0.01, rr), t * h));
  }
  return new THREE.LatheGeometry(pts, 20);
}
function cross(parent, x, y, z, s = 1) {
  const m = mats.gold;
  const v = new THREE.Mesh(new THREE.BoxGeometry(0.08 * s, 1.2 * s, 0.08 * s), m);
  v.position.set(x, y + 0.6 * s, z);
  const hbar = new THREE.Mesh(new THREE.BoxGeometry(0.6 * s, 0.08 * s, 0.08 * s), m);
  hbar.position.set(x, y + 0.85 * s, z);
  parent.add(v, hbar);
}
function obb(ring) {
  let best = null;
  for (let k = 0; k < ring.length; k++) {
    const a = ring[k], c = ring[(k + 1) % ring.length];
    const ang = Math.atan2(c[1] - a[1], c[0] - a[0]);
    const ca = Math.cos(-ang), sa = Math.sin(-ang);
    let mnx = Infinity, mxx = -Infinity, mnz = Infinity, mxz = -Infinity;
    for (const q of ring) {
      const x = q[0] * ca - q[1] * sa, z = q[0] * sa + q[1] * ca;
      mnx = Math.min(mnx, x); mxx = Math.max(mxx, x); mnz = Math.min(mnz, z); mxz = Math.max(mxz, z);
    }
    const ar = (mxx - mnx) * (mxz - mnz);
    if (!best || ar < best.ar) best = { ar, ang, mnx, mxx, mnz, mxz };
  }
  const ca = Math.cos(best.ang), sa = Math.sin(best.ang);
  const toW = (x, z) => [x * ca - z * sa, x * sa + z * ca];
  const L = best.mxx - best.mnx, W = best.mxz - best.mnz;
  const long = L >= W;
  const c = toW((best.mnx + best.mxx) / 2, (best.mnz + best.mxz) / 2);
  const axis = long ? [ca, sa] : [-sa, ca];
  return { c, axis, len: Math.max(L, W), wid: Math.min(L, W) };
}
function churchTower(b, big) {
  const o = obb(b.p);
  // the bell tower stands at the west end of the church
  const dir = o.axis[0] > 0 ? -1 : 1;
  const tx = o.c[0] + o.axis[0] * dir * (o.len / 2 - Math.min(3, o.wid * 0.3));
  const tz = o.c[1] + o.axis[1] * dir * (o.len / 2 - Math.min(3, o.wid * 0.3));
  const g = new THREE.Group();
  const tw = Math.min(o.wid * 0.45, big ? 6 : 4.2);
  const th = b.h + (big ? 14 : 9);
  const tower = new THREE.Mesh(new THREE.BoxGeometry(tw, th, tw), big ? mats.cream : mats.white);
  tower.position.set(tx, th / 2, tz);
  g.add(tower);
  const dome = new THREE.Mesh(onion(tw * 0.62, tw * 1.5), big ? mats.greenRoof : mats.darkMetal);
  dome.position.set(tx, th, tz);
  g.add(dome);
  cross(g, tx, th + tw * 1.45, tz, big ? 1.4 : 1);
  if (big) {
    // the cathedral: a large central drum and dome, and four small domes
    const dr = Math.min(o.wid * 0.3, 7);
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(dr, dr, 6, 24), mats.cream);
    drum.position.set(o.c[0], b.h + 3, o.c[1]);
    const cup = new THREE.Mesh(onion(dr * 1.1, dr * 1.9), mats.greenRoof);
    cup.position.set(o.c[0], b.h + 6, o.c[1]);
    g.add(drum, cup);
    cross(g, o.c[0], b.h + 6 + dr * 1.85, o.c[1], 1.6);
    const ax = o.axis, nx = -ax[1], nz = ax[0];
    for (const [s, t] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const x = o.c[0] + ax[0] * s * o.len * 0.22 + nx * t * o.wid * 0.28;
      const z = o.c[1] + ax[1] * s * o.len * 0.22 + nz * t * o.wid * 0.28;
      const d = new THREE.Mesh(onion(2, 3.6), mats.greenRoof);
      d.position.set(x, b.h, z);
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, 2.4, 16), mats.cream);
      cyl.position.set(x, b.h - 0.6, z);
      g.add(cyl, d);
      cross(g, x, b.h + 3.5, z, 0.8);
    }
  }
  g.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  scene.add(g);
  return { x: tx, z: tz };
}
function buildLandmarks(data) {
  for (const b of world.buildings) {
    const name = b.n;
    if (/Pogorârea Sfântului Duh/.test(name)) {
      b.h = 14;
      world.landmarks.cathedral = { x: b.cx, z: b.cz, b, door: churchTower(b, true) };
    } else if (/Bogdana/.test(name)) {
      world.landmarks.bogdana = { x: b.cx, z: b.cz, b, door: churchTower(b, false) };
    } else if (b.a === 'place_of_worship' || b.k === 'church') {
      churchTower(b, false);
    }
  }
  for (const p of data.pois) {
    if (/Bogdan I/.test(p.n)) {
      world.landmarks.statue = { x: p.x, z: p.z };
      buildStatue(p.x, p.z);
    } else if (p.k === 'fountain') {
      buildFountain(p.x, p.z);
    }
  }
}
function buildStatue(x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const ped = new THREE.Mesh(new THREE.BoxGeometry(2.6, 3.2, 4.4), mats.stone);
  ped.position.y = 1.6;
  const base = new THREE.Mesh(new THREE.BoxGeometry(4, 0.5, 5.8), mats.darkStone);
  base.position.y = 0.25;
  g.add(base, ped);
  const horse = new THREE.Group();
  horse.position.y = 3.2;
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), mats.bronze);
  body.scale.set(0.55, 0.6, 1.3);
  body.position.y = 1.55;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.4, 1.3, 12), mats.bronze);
  neck.position.set(0, 2.3, 1.05);
  neck.rotation.x = 0.7;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.4, 0.9), mats.bronze);
  head.position.set(0, 2.75, 1.65);
  head.rotation.x = 0.5;
  horse.add(body, neck, head);
  for (const [lx, lz, a] of [[-0.3, 0.8, -0.5], [0.3, 0.8, 0.2], [-0.3, -0.85, 0], [0.3, -0.85, 0.1]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 1.4, 8), mats.bronze);
    leg.position.set(lx, 0.7 + (a < 0 ? 0.3 : 0), lz);
    leg.rotation.x = a;
    horse.add(leg);
  }
  const rider = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.35, 1.2, 12), mats.bronze);
  rider.position.set(0, 2.55, 0.05);
  const rh = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), mats.bronze);
  rh.position.set(0, 3.35, 0.1);
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.16, 10), mats.gold);
  crown.position.set(0, 3.55, 0.1);
  const sword = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.4, 0.06), mats.metal);
  sword.position.set(0.45, 3.1, 0.3);
  sword.rotation.z = -0.4;
  horse.add(rider, rh, crown, sword);
  g.add(horse);
  g.rotation.y = 0.6;
  g.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  scene.add(g);
  world.buildings.push({ p: [[x - 2.2, z - 3], [x + 2.2, z - 3], [x + 2.2, z + 3], [x - 2.2, z + 3]], h: 3, minx: x - 2.2, maxx: x + 2.2, minz: z - 3, maxz: z + 3, n: 'statue', cx: x, cz: z });
  gridAdd(world.buildings.length - 1, world.buildings[world.buildings.length - 1]);
}
const fountains = [];
function buildFountain(x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const basin = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.4, 0.6, 32), mats.stone);
  basin.position.y = 0.3;
  const water = new THREE.Mesh(new THREE.CylinderGeometry(3.9, 3.9, 0.05, 32), mats.area.water);
  water.position.y = 0.55;
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.45, 1.6, 12), mats.stone);
  col.position.y = 1.1;
  const jet = new THREE.Mesh(new THREE.ConeGeometry(0.6, 3, 12, 1, true), mats.waterJet);
  jet.position.y = 3.2;
  g.add(basin, water, col, jet);
  scene.add(g);
  fountains.push(jet);
  world.buildings.push({ p: [[x - 4.3, z - 4.3], [x + 4.3, z - 4.3], [x + 4.3, z + 4.3], [x - 4.3, z + 4.3]], h: 0.6, minx: x - 4.3, maxx: x + 4.3, minz: z - 4.3, maxz: z + 4.3, n: 'fountain', cx: x, cz: z });
  gridAdd(world.buildings.length - 1, world.buildings[world.buildings.length - 1]);
}

/* ---------- trees ---------- */
function buildTrees(data) {
  const r = mulberry32(99);
  const spots = [];
  const ok = (x, z) => !onRoad(x, z) && !insideBuilding(x, z, 1.4);
  for (const rd of data.roads) {
    if (rd.t !== 'major' && rd.t !== 'minor') continue;
    for (let i = 0; i < rd.p.length - 1; i++) {
      const [ax, az] = rd.p[i], [bx, bz] = rd.p[i + 1];
      const L = Math.hypot(bx - ax, bz - az);
      const dx = (bx - ax) / (L || 1), dz = (bz - az) / (L || 1);
      for (let s = 5; s < L; s += 11 + r() * 8) {
        for (const side of [-1, 1]) {
          if (r() < 0.45) continue;
          const off = rd.w / 2 + 2.6 + r() * 1.5;
          const x = ax + dx * s - dz * off * side, z = az + dz * s + dx * off * side;
          if (!onRoad(x, z) && !insideBuilding(x, z, 1.2)) spots.push([x, z, r() < 0.15 ? 1 : 0, 0.85 + r() * 0.5]);
        }
      }
    }
  }
  for (const a of data.areas) {
    const dens = { park: 140, forest: 45, cemetery: 90, grass: 260 }[a.t];
    if (!dens) continue;
    const area = Math.abs(polyArea(a.p));
    let mnx = Infinity, mxx = -Infinity, mnz = Infinity, mxz = -Infinity;
    for (const q of a.p) { mnx = Math.min(mnx, q[0]); mxx = Math.max(mxx, q[0]); mnz = Math.min(mnz, q[1]); mxz = Math.max(mxz, q[1]); }
    const n = Math.min(900, Math.floor(area / dens));
    for (let i = 0, tries = 0; i < n && tries < n * 4; tries++) {
      const x = mnx + r() * (mxx - mnx), z = mnz + r() * (mxz - mnz);
      if (!pointInPoly(x, z, a.p) || !ok(x, z)) continue;
      spots.push([x, z, a.t === 'forest' || a.t === 'cemetery' ? (r() < 0.6 ? 1 : 0) : (r() < 0.2 ? 1 : 0), 0.8 + r() * 0.7]);
      i++;
    }
  }
  // garden trees next to the houses
  for (const b of world.buildings) {
    if (!b.area || b.area > 300 || b.h > 7 || r() < 0.55) continue;
    const a = r() * TAU, d = Math.sqrt(b.area) * 0.7 + 3 + r() * 3;
    const x = b.cx + Math.cos(a) * d, z = b.cz + Math.sin(a) * d;
    if (ok(x, z)) spots.push([x, z, r() < 0.25 ? 1 : 0, 0.75 + r() * 0.6]);
  }
  for (const t of data.trees) if (ok(t[0], t[1])) spots.push([t[0], t[1], 0, 1]);
  const count = spots.length;
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.24, 1, 7), mats.wood, count);
  const leafGeo = new THREE.IcosahedronGeometry(1, 1);
  const leafMat = std(0xffffff, { roughness: 0.9, flatShading: true });
  const crowns = new THREE.InstancedMesh(leafGeo, leafMat, count * 2);
  const pineGeo = new THREE.ConeGeometry(1, 1, 8);
  const pines = new THREE.InstancedMesh(pineGeo, leafMat, count);
  const d = new THREE.Object3D();
  const col = new THREE.Color();
  let ci = 0, pi = 0;
  spots.forEach(([x, z, kind, s], i) => {
    const th = (kind ? 2.2 : 2.8) * s;
    d.position.set(x, th / 2, z);
    d.scale.set(s, th, s);
    d.rotation.set(0, r() * TAU, 0);
    d.updateMatrix();
    trunk.setMatrixAt(i, d.matrix);
    if (kind) {
      d.position.set(x, th + 3.6 * s, z);
      d.scale.set(2.2 * s, 8 * s, 2.2 * s);
      d.updateMatrix();
      pines.setMatrixAt(pi, d.matrix);
      pines.setColorAt(pi, col.setHSL(0.36 + r() * 0.04, 0.45, 0.2 + r() * 0.06));
      pi++;
    } else {
      for (let k = 0; k < 2; k++) {
        d.position.set(x + rnd(-0.8, 0.8) * s, th + (2.2 + k * 1.3) * s, z + rnd(-0.8, 0.8) * s);
        d.scale.set((2.6 - k * 0.6) * s, (2.2 - k * 0.4) * s, (2.6 - k * 0.6) * s);
        d.rotation.set(r(), r(), r());
        d.updateMatrix();
        crowns.setMatrixAt(ci, d.matrix);
        crowns.setColorAt(ci, col.setHSL(0.24 + r() * 0.08, 0.45 + r() * 0.2, 0.26 + r() * 0.1));
        ci++;
      }
    }
  });
  crowns.count = ci;
  pines.count = pi;
  for (const m of [trunk, crowns, pines]) {
    m.castShadow = gfx === 'high';
    m.receiveShadow = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    scene.add(m);
  }
  world.treeMeshes = [trunk, crowns, pines];
}

/* ---------- street lamps ---------- */
function buildLamps(data) {
  const spots = [];
  for (const rd of data.roads) {
    if (rd.t !== 'major' && rd.t !== 'minor') continue;
    const step = rd.t === 'major' ? 32 : 46;
    let carry = 0;
    for (let i = 0; i < rd.p.length - 1; i++) {
      const [ax, az] = rd.p[i], [bx, bz] = rd.p[i + 1];
      const L = Math.hypot(bx - ax, bz - az);
      const dx = (bx - ax) / (L || 1), dz = (bz - az) / (L || 1);
      for (let s = step - carry; s < L; s += step) {
        const off = rd.w / 2 + 0.9;
        const x = ax + dx * s - dz * off, z = az + dz * s + dx * off;
        if (!insideBuilding(x, z, 0.6)) spots.push([x, z, Math.atan2(dx, dz)]);
      }
      carry = (carry + L) % step;
    }
  }
  const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.1, 7, 6), mats.darkMetal, spots.length);
  const arm = new THREE.InstancedMesh(new THREE.BoxGeometry(1.4, 0.08, 0.08), mats.darkMetal, spots.length);
  const head = new THREE.InstancedMesh(new THREE.BoxGeometry(0.6, 0.14, 0.3), mats.lampOn, spots.length);
  const d = new THREE.Object3D();
  spots.forEach(([x, z, a], i) => {
    d.rotation.set(0, a, 0);
    d.scale.set(1, 1, 1);
    d.position.set(x, 3.5, z);
    d.updateMatrix();
    pole.setMatrixAt(i, d.matrix);
    // the arm reaches out over the road
    d.position.set(x, 6.95, z);
    d.translateX(0.6);
    d.updateMatrix();
    arm.setMatrixAt(i, d.matrix);
    d.translateX(0.6);
    d.position.y = 6.85;
    d.updateMatrix();
    head.setMatrixAt(i, d.matrix);
    world.lamps.push({ x: d.position.x, z: d.position.z });
  });
  for (const m of [pole, arm, head]) scene.add(m);
}

/* ---------- parked cars ---------- */
function buildParkedCars(data) {
  const r = mulberry32(5);
  const spots = [];
  for (const a of data.areas) {
    if (a.t !== 'parking') continue;
    const area = Math.abs(polyArea(a.p));
    let mnx = Infinity, mxx = -Infinity, mnz = Infinity, mxz = -Infinity;
    for (const q of a.p) { mnx = Math.min(mnx, q[0]); mxx = Math.max(mxx, q[0]); mnz = Math.min(mnz, q[1]); mxz = Math.max(mxz, q[1]); }
    const n = Math.min(40, Math.floor(area / 60));
    const ang = r() < 0.5 ? 0 : Math.PI / 2;
    for (let i = 0, tries = 0; i < n && tries < n * 5; tries++) {
      const x = mnx + r() * (mxx - mnx), z = mnz + r() * (mxz - mnz);
      if (!pointInPoly(x, z, a.p) || insideBuilding(x, z, 1.5) || spots.some((s) => Math.hypot(s[0] - x, s[1] - z) < 3.4)) continue;
      spots.push([x, z, ang + (r() < 0.5 ? 0 : Math.PI)]);
      i++;
    }
  }
  const body = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, 0.7, 4.3), std(0xffffff, { roughness: 0.35, metalness: 0.5 }), spots.length);
  const cabin = new THREE.InstancedMesh(new THREE.BoxGeometry(1.6, 0.6, 2.2), std(0x22303a, { roughness: 0.15, metalness: 0.6 }), spots.length);
  const d = new THREE.Object3D();
  const col = new THREE.Color();
  const palette = [0xf2f2f2, 0x1d1f22, 0x8a9096, 0xb3262b, 0x26508c, 0x3d6b45, 0xd8d0c0, 0x5c5f63];
  spots.forEach(([x, z, a], i) => {
    d.rotation.set(0, a, 0);
    d.position.set(x, 0.65, z);
    d.updateMatrix();
    body.setMatrixAt(i, d.matrix);
    body.setColorAt(i, col.set(pick(palette)));
    d.position.set(x, 1.25, z);
    d.translateZ(-0.2);
    d.updateMatrix();
    cabin.setMatrixAt(i, d.matrix);
    world.buildings.push({ p: [[x - 1.2, z - 1.2], [x + 1.2, z - 1.2], [x + 1.2, z + 1.2], [x - 1.2, z + 1.2]], h: 1.5, minx: x - 1.2, maxx: x + 1.2, minz: z - 1.2, maxz: z + 1.2, n: 'car', cx: x, cz: z });
    gridAdd(world.buildings.length - 1, world.buildings[world.buildings.length - 1]);
  });
  if (body.instanceColor) body.instanceColor.needsUpdate = true;
  for (const m of [body, cabin]) {
    m.castShadow = gfx === 'high';
    scene.add(m);
  }
}

/* ---------- the hippodrome, with the player's camp in the middle ---------- */
const HIPPO = { x: 950, z: 1500, rx: 120, rz: 62 };
function buildHippodrome() {
  const ring = [];
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * TAU;
    ring.push([HIPPO.x + Math.cos(a) * HIPPO.rx, HIPPO.z + Math.sin(a) * HIPPO.rz]);
  }
  const track = new GeoBuf();
  ribbon(track, ring, 12, 0.045, 8);
  scene.add(new THREE.Mesh(track.geometry(), mats.track));
  const field = new GeoBuf();
  flatPoly(field, ring.slice(0, -1).map(([x, z]) => [HIPPO.x + (x - HIPPO.x) * 0.9, HIPPO.z + (z - HIPPO.z) * 0.86]), 0.02, 8);
  scene.add(new THREE.Mesh(field.geometry(), mats.area.park));
  // white rails inside and outside the track
  const posts = [];
  for (const k of [0.95, 1.05]) {
    for (let i = 0; i < 160; i++) {
      const a = (i / 160) * TAU;
      posts.push([HIPPO.x + Math.cos(a) * (HIPPO.rx - 6 * (k < 1 ? 1 : -1)) , HIPPO.z + Math.sin(a) * (HIPPO.rz - 6 * (k < 1 ? 1 : -1))]);
    }
  }
  const pm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 1.1, 0.12), mats.white, posts.length);
  const d = new THREE.Object3D();
  posts.forEach(([x, z], i) => {
    d.position.set(x, 0.55, z);
    d.updateMatrix();
    pm.setMatrixAt(i, d.matrix);
  });
  scene.add(pm);
  for (const off of [6.2, -6.2]) {
    const rr = [];
    for (let i = 0; i <= 96; i++) {
      const a = (i / 96) * TAU;
      rr.push([HIPPO.x + Math.cos(a) * (HIPPO.rx - off), HIPPO.z + Math.sin(a) * (HIPPO.rz - off)]);
    }
    const rb = new GeoBuf();
    ribbon(rb, rr, 0.12, 1.05, 4);
    scene.add(new THREE.Mesh(rb.geometry(), mats.white));
  }
  // a small grandstand on the north side
  const gs = new THREE.Group();
  gs.position.set(HIPPO.x, 0, HIPPO.z - HIPPO.rz - 14);
  for (let s = 0; s < 5; s++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(40, 0.5, 1.4), s % 2 ? mats.white : mats.stone);
    step.position.set(0, 0.25 + s * 0.5, -s * 1.2);
    gs.add(step);
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(42, 0.25, 8), std(0x2a5d8a));
  roof.position.set(0, 5.8, -2.4);
  gs.add(roof);
  for (const x of [-20, 0, 20]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 5.6, 8), mats.metal);
    col.position.set(x, 2.8, -5.8);
    gs.add(col);
  }
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(14, 1.6), new THREE.MeshStandardMaterial({ map: labelTexture('HIPODROM RĂDĂUȚI', '#ffffff', '#2a5d8a'), roughness: 0.7 }));
  sign.position.set(0, 6.9, 1.55);
  sign.rotation.y = Math.PI;
  gs.add(sign);
  gs.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  scene.add(gs);
  world.buildings.push({ p: [[gs.position.x - 21, gs.position.z - 6.5], [gs.position.x + 21, gs.position.z - 6.5], [gs.position.x + 21, gs.position.z + 1], [gs.position.x - 21, gs.position.z + 1]], h: 3, minx: gs.position.x - 21, maxx: gs.position.x + 21, minz: gs.position.z - 6.5, maxz: gs.position.z + 1, n: 'grandstand', cx: gs.position.x, cz: gs.position.z });
  gridAdd(world.buildings.length - 1, world.buildings[world.buildings.length - 1]);
  world.camp = { x: HIPPO.x - 30, z: HIPPO.z - 10 };
}

/* ====================================================================
   People: blocky avatars (head, torso, two-part arms and legs), bright colours
   ==================================================================== */
const SKIN = [0xf5cd30, 0xf3d2b8, 0xe8bc98, 0xd9a47c, 0xc58c62, 0xa8724f, 0xf5cd30, 0x8d5a3b];
const HAIR = [0x2b1d14, 0x3d2a1c, 0x5a3b22, 0x8a5a2b, 0xd9b45a, 0x1a1a1a, 0x9c9c9c, 0xe4e0d8, 0xb3442a];
const TOPS = [0x1e6fd9, 0xd92b2b, 0x2e9e4f, 0xf2b705, 0x7b3fd1, 0xffffff, 0x222428, 0xff7a1a, 0x18a8c9, 0xe94f9b, 0x3c4b5c, 0x6bbf3a];
const BOTTOMS = [0x1f3b73, 0x222428, 0x4a4f57, 0x6b5a45, 0x2d4a3b, 0x3b3f6b, 0x7a7f87, 0x1565c0];
const matCache = new Map();
function cmat(color, rough = 0.55) {
  const k = color + ':' + rough;
  if (!matCache.has(k)) matCache.set(k, std(color, { roughness: rough }));
  return matCache.get(k);
}
const faceCache = new Map();
function faceMat(kind) {
  if (faceCache.has(kind)) return faceCache.get(kind);
  const t = canvasTex(128, 128, (g) => {
    g.clearRect(0, 0, 128, 128);
    g.fillStyle = '#111';
    if (kind === 1) {
      g.fillRect(36, 44, 14, 20);
      g.fillRect(78, 44, 14, 20);
    } else {
      g.beginPath(); g.ellipse(43, 54, 7, 11, 0, 0, TAU); g.fill();
      g.beginPath(); g.ellipse(85, 54, 7, 11, 0, 0, TAU); g.fill();
    }
    if (kind === 2) {
      g.fillRect(34, 36, 18, 4);
      g.fillRect(76, 36, 18, 4);
    }
    g.lineWidth = 7;
    g.lineCap = 'round';
    g.strokeStyle = '#111';
    g.beginPath();
    if (kind === 3) g.arc(64, 96, 16, Math.PI * 1.15, Math.PI * 1.85);
    else g.arc(64, 74, 22, Math.PI * 0.2, Math.PI * 0.8);
    g.stroke();
  }, false);
  const m = new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  faceCache.set(kind, m);
  return m;
}
function block(parent, w, h, d, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}
const hitMat = new THREE.MeshBasicMaterial({ visible: false });
function makeHuman(o = {}) {
  const s = (o.height ? o.height / 1.75 : 1) * 0.88;
  const skin = cmat(o.skin ?? pick(SKIN), 0.6);
  const top = cmat(o.top ?? pick(TOPS));
  const bottom = cmat(o.bottom ?? pick(BOTTOMS));
  const hairM = cmat(o.hair ?? pick(HAIR), 0.8);
  const shoe = cmat(o.shoes ?? (Math.random() < 0.5 ? 0x1b1b1b : 0xf0f0f0), 0.6);
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.scale.setScalar(s);
  root.add(body);
  const hipY = 0.92;
  const hip = new THREE.Group();
  hip.position.y = hipY;
  body.add(hip);
  block(hip, 0.58, 0.2, 0.3, bottom, 0, 0.06, 0);   // lower torso
  const legs = [];
  for (const sx of [-1, 1]) {
    const thigh = new THREE.Group();
    thigh.position.x = sx * 0.15;
    hip.add(thigh);
    block(thigh, 0.27, 0.44, 0.28, bottom, 0, -0.22, 0);
    const knee = new THREE.Group();
    knee.position.y = -0.44;
    thigh.add(knee);
    block(knee, 0.25, 0.38, 0.26, bottom, 0, -0.19, 0);
    block(knee, 0.27, 0.11, 0.36, shoe, 0, -0.42, 0.04);
    legs.push({ thigh, knee });
  }
  const torso = new THREE.Group();
  torso.position.y = 0.16;
  hip.add(torso);
  block(torso, 0.64, 0.56, 0.32, top, 0, 0.28, 0);   // upper torso
  const arms = [];
  for (const sx of [-1, 1]) {
    const sh = new THREE.Group();
    sh.position.set(sx * 0.45, 0.52, 0);
    torso.add(sh);
    block(sh, 0.25, 0.34, 0.26, top, 0, -0.15, 0);
    const el = new THREE.Group();
    el.position.y = -0.32;
    sh.add(el);
    block(el, 0.23, 0.28, 0.24, o.short ? skin : top, 0, -0.13, 0);
    block(el, 0.22, 0.14, 0.22, skin, 0, -0.32, 0);
    arms.push({ sh, el });
  }
  block(torso, 0.22, 0.08, 0.22, skin, 0, 0.6, 0);   // neck
  const head = new THREE.Group();
  head.position.y = 0.84;
  torso.add(head);
  block(head, 0.42, 0.42, 0.42, skin, 0, 0, 0);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.36), faceMat(o.face ?? Math.floor(Math.random() * 4)));
  face.position.z = 0.212;
  head.add(face);
  // hair, or a cap
  const style = o.hairStyle ?? Math.floor(Math.random() * 4);
  if (style === 3) {
    const capM = cmat(pick(TOPS));
    block(head, 0.46, 0.16, 0.46, capM, 0, 0.24, 0);
    block(head, 0.42, 0.05, 0.22, capM, 0, 0.18, 0.3);
  } else {
    block(head, 0.46, 0.14, 0.46, hairM, 0, 0.25, -0.01);
    block(head, 0.46, 0.3, 0.1, hairM, 0, 0.07, -0.2);
    if (style === 1 || o.long) block(head, 0.46, 0.55, 0.12, hairM, 0, -0.12, -0.22);
    if (style === 2) block(head, 0.1, 0.24, 0.4, hairM, 0.22, 0.08, -0.02);
  }
  const hit = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2, 0.9), hitMat);
  hit.position.y = 1;
  root.add(hit);
  return { root, body, hip, hipY, torso, head, legs, arms, hit, phase: Math.random() * TAU, s };
}
// mode: 'walk' (speed in m/s), 'idle', 'ride'
function animateHuman(h, dt, mode, speed = 0) {
  if (mode === 'walk' && speed > 0.05) {
    h.phase += dt * speed * 5.2 / h.s;
    const sw = Math.min(0.75, 0.38 + speed * 0.1);
    const p = h.phase;
    h.legs[0].thigh.rotation.x = Math.sin(p) * sw;
    h.legs[1].thigh.rotation.x = -Math.sin(p) * sw;
    h.legs[0].knee.rotation.x = Math.max(0, -Math.cos(p)) * sw * 1.3;
    h.legs[1].knee.rotation.x = Math.max(0, Math.cos(p)) * sw * 1.3;
    h.arms[0].sh.rotation.x = -Math.sin(p) * sw * 0.8;
    h.arms[1].sh.rotation.x = Math.sin(p) * sw * 0.8;
    h.arms[0].el.rotation.x = -0.25 - speed * 0.08;
    h.arms[1].el.rotation.x = -0.25 - speed * 0.08;
    h.arms[0].sh.rotation.z = -0.06;
    h.arms[1].sh.rotation.z = 0.06;
    h.hip.position.y = h.hipY - Math.abs(Math.cos(p)) * 0.025;
    h.torso.rotation.x = speed > 3 ? 0.18 : 0.03;
  } else if (mode === 'ride') {
    h.legs[0].thigh.rotation.x = 0.18;
    h.legs[0].knee.rotation.x = 0.22;
    h.legs[1].thigh.rotation.x = -0.12;
    h.legs[1].knee.rotation.x = 0.12;
    for (const a of h.arms) {
      a.sh.rotation.x = -0.95;
      a.el.rotation.x = -0.35;
    }
    h.arms[0].sh.rotation.z = 0.12;
    h.arms[1].sh.rotation.z = -0.12;
    h.torso.rotation.x = 0.12;
    h.hip.position.y = h.hipY;
  } else {
    h.phase += dt;
    const k = Math.min(1, dt * 6);
    for (const l of h.legs) {
      l.thigh.rotation.x *= 1 - k;
      l.knee.rotation.x *= 1 - k;
    }
    for (const a of h.arms) {
      a.sh.rotation.x = lerp(a.sh.rotation.x, 0, k);
      a.el.rotation.x = lerp(a.el.rotation.x, -0.12, k);
    }
    h.arms[0].sh.rotation.z = -0.08;
    h.arms[1].sh.rotation.z = 0.08;
    h.torso.rotation.x = Math.sin(h.phase * 1.3) * 0.015;
    h.hip.position.y = h.hipY + Math.sin(h.phase * 2) * 0.004;
  }
}

/* ====================================================================
   The player and the Kukirin electric scooter
   ==================================================================== */
const SCOOTER_MAX = 45 / 3.6;  // the Kukirin tops out at 45 km/h
const player = {
  x: 0, z: 0, yaw: 0, vx: 0, vz: 0, speed: 0, riding: false, h: null, scooter: null, bag: null,
};
function buildScooter() {
  const g = new THREE.Group();
  const orange = std(0xff6a13, { roughness: 0.45, metalness: 0.3 });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, 1.02), mats.darkMetal);
  deck.position.y = 0.16;
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.01, 0.9), mats.rubber);
  grip.position.y = 0.2;
  g.add(deck, grip);
  for (const [z, name] of [[-0.55, 'rear'], [0.58, 'front']]) {
    const w = new THREE.Group();
    w.position.set(0, 0.14, z);
    const tire = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.04, 8, 18), mats.rubber);
    tire.rotation.y = Math.PI / 2;
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.05, 14), mats.metal);
    rim.rotation.z = Math.PI / 2;
    w.add(tire, rim);
    g.add(w);
    g.userData[name] = w;
  }
  const fender = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, 0.34), orange);
  fender.position.set(0, 0.3, -0.58);
  fender.rotation.x = 0.15;
  g.add(fender);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 0.03), new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff1010, emissiveIntensity: 1.2 }));
  tail.position.set(0, 0.32, -0.76);
  g.add(tail);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 1.05, 10), mats.darkMetal);
  stem.position.set(0, 0.68, 0.52);
  stem.rotation.x = -0.18;
  g.add(stem);
  const fork = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.25, 0.05), orange);
  fork.position.set(0, 0.22, 0.6);
  g.add(fork);
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.58, 8), mats.darkMetal);
  bar.rotation.z = Math.PI / 2;
  bar.position.set(0, 1.18, 0.42);
  g.add(bar);
  for (const sx of [-1, 1]) {
    const gr = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.12, 8), mats.rubber);
    gr.rotation.z = Math.PI / 2;
    gr.position.set(sx * 0.27, 1.18, 0.42);
    g.add(gr);
  }
  const lcd = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 0.07), new THREE.MeshStandardMaterial({ color: 0x0a1a2a, emissive: 0x2aa8ff, emissiveIntensity: 0.6 }));
  lcd.position.set(0, 1.2, 0.42);
  g.add(lcd);
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.04, 10), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6d0, emissiveIntensity: 1.5 }));
  lamp.rotation.x = Math.PI / 2;
  lamp.position.set(0, 0.95, 0.6);
  g.add(lamp);
  const badge = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.065), new THREE.MeshBasicMaterial({ map: labelTexture('KUKIRIN', '#111111', '#ff6a13', 256, 64, 40), transparent: true }));
  badge.position.set(0.04, 0.5, 0.55);
  badge.rotation.y = Math.PI / 2;
  const badge2 = badge.clone();
  badge2.position.x = -0.04;
  badge2.rotation.y = -Math.PI / 2;
  g.add(badge, badge2);
  g.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  const headlight = new THREE.SpotLight(0xfff4d6, 0, 40, 0.5, 0.5, 1.2);
  headlight.position.set(0, 0.95, 0.62);
  headlight.target.position.set(0, 0, 8);
  g.add(headlight, headlight.target);
  g.userData.headlight = headlight;
  return g;
}
function buildPlayer() {
  const h = makeHuman({ skin: 0xe9c3a3, top: 0x39424e, bottom: 0x2c3e5c, hair: 0x3d2a1c, shoes: 0xf0f0f0, long: false, height: 1.78 });
  player.h = h;
  scene.add(h.root);
  player.scooter = buildScooter();
  scene.add(player.scooter);
  // the Gloves bag on the back
  const bag = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.44, 0.3), mats.gloves);
  box.castShadow = true;
  const logo = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.12), new THREE.MeshBasicMaterial({ map: labelTexture('Gloves', '#ff7a1a', '#ffffff', 256, 80, 52) }));
  logo.position.set(0, 0.06, -0.152);
  logo.rotation.y = Math.PI;
  bag.add(box, logo);
  bag.position.set(0, 0.32, -0.27);
  h.torso.add(bag);
  bag.visible = false;
  player.bag = bag;
}
function updatePlayerModel(dt) {
  const h = player.h;
  if (player.riding) {
    const sc = player.scooter;
    sc.visible = true;
    sc.position.set(player.x, 0, player.z);
    sc.rotation.y = player.yaw;
    const lean = clamp(-player.turn * player.speed * 0.025, -0.35, 0.35);
    sc.rotation.z = lean;
    const spin = (player.speed * dt) / 0.15;
    sc.userData.front.rotation.x += spin;
    sc.userData.rear.rotation.x += spin;
    h.root.position.set(player.x, 0.2, player.z);
    h.root.rotation.set(0, player.yaw, lean);
    animateHuman(h, dt, 'ride');
    sc.userData.headlight.intensity = state.night > 0.3 ? 14 : 0;
  } else {
    player.scooter.visible = false;
    h.root.position.set(player.x, 0, player.z);
    h.root.rotation.set(0, player.yaw, 0);
    animateHuman(h, dt, player.speed > 0.1 ? 'walk' : 'idle', player.speed);
  }
}

/* ====================================================================
   June and Capi at the camp (photo-textured, like in The Lemon Garden)
   ==================================================================== */
const pets = [];
function loadImage(src) {
  return new Promise((res) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => res(null);
    im.src = src;
  });
}
async function buildPets() {
  const [dogCoat, dogFace, catCoat, catFace] = await Promise.all(['dog-coat', 'dog-face', 'cat-coat', 'cat-face'].map((n) => loadImage(`./assets/${n}.jpg`)));
  const texOf = (im) => {
    if (!im) return null;
    const t = new THREE.Texture(im);
    t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  const make = (kind, coat, face) => {
    const dog = kind === 'dog';
    const s = dog ? 1 : 0.7;
    const g = new THREE.Group();
    const coatM = std(coat ? 0xffffff : (dog ? 0x8a6a4a : 0x9a7a5a), { map: texOf(coat), roughness: 0.95 });
    const faceM = std(0xffffff, { map: texOf(face), roughness: 0.9 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.18 * s, 0.42 * s, 4, 12), coatM);
    body.rotation.x = Math.PI / 2;
    body.position.y = 0.42 * s;
    g.add(body);
    const head = new THREE.Group();
    head.position.set(0, 0.66 * s, 0.4 * s);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.16 * s, 16, 12), coatM);
    const facePlate = new THREE.Mesh(new THREE.CircleGeometry(0.13 * s, 20), faceM);
    facePlate.position.z = 0.15 * s;
    head.add(skull, facePlate);
    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.05 * s, 0.13 * s, 6), coatM);
      ear.position.set(sx * 0.09 * s, 0.15 * s, 0);
      ear.rotation.z = sx * (dog ? 0.9 : -0.2);
      head.add(ear);
    }
    g.add(head);
    const legs = [];
    for (const [lx, lz] of [[-0.09, 0.22], [0.09, 0.22], [-0.09, -0.22], [0.09, -0.22]]) {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.04 * s, 0.22 * s, 3, 6), coatM);
      leg.position.set(lx * s, 0.16 * s, lz * s);
      g.add(leg);
      legs.push(leg);
    }
    const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.03 * s, 0.32 * s, 3, 6), coatM);
    tail.position.set(0, 0.6 * s, -0.42 * s);
    tail.rotation.x = dog ? -0.6 : -1.1;
    g.add(tail);
    g.traverse((m) => { if (m.isMesh) m.castShadow = true; });
    const hit = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1, 1.2), hitMat);
    hit.position.y = 0.5;
    g.add(hit);
    scene.add(g);
    const pet = { kind, name: dog ? 'Capi' : 'June', g, head, legs, tail, x: 0, z: 0, yaw: 0, tx: 0, tz: 0, t: 0, petT: 0, s };
    setPick(hit, 'pet', pet);
    return pet;
  };
  pets.push(make('dog', dogCoat, dogFace), make('cat', catCoat, catFace));
  pets.forEach((p, i) => {
    p.x = world.camp.x + (i ? 4 : -3);
    p.z = world.camp.z + 6;
  });
}
function updatePets(dt) {
  for (const p of pets) {
    p.t -= dt;
    p.petT = Math.max(0, p.petT - dt);
    const c = world.camp;
    if (p.t <= 0) {
      p.t = rnd(3, 8);
      const a = rnd(0, TAU), d = rnd(2, 12);
      p.tx = c.x + Math.cos(a) * d;
      p.tz = c.z + 6 + Math.sin(a) * d;
    }
    const dx = p.tx - p.x, dz = p.tz - p.z, d = Math.hypot(dx, dz);
    let moving = false;
    if (d > 0.3 && p.petT <= 0) {
      const sp = p.kind === 'dog' ? 1.3 : 0.9;
      p.x += (dx / d) * sp * dt;
      p.z += (dz / d) * sp * dt;
      p.yaw = angleLerp(p.yaw, Math.atan2(dx, dz), Math.min(1, dt * 5));
      moving = true;
    } else if (p.petT > 0) {
      p.yaw = angleLerp(p.yaw, Math.atan2(player.x - p.x, player.z - p.z), Math.min(1, dt * 5));
    }
    p.g.position.set(p.x, moving ? Math.abs(Math.sin(T * 10)) * 0.03 : 0, p.z);
    p.g.rotation.y = p.yaw;
    p.legs.forEach((l, i) => { l.rotation.x = moving ? Math.sin(T * 10 + (i % 2) * Math.PI) * 0.5 : 0; });
    p.tail.rotation.z = Math.sin(T * (p.petT > 0 ? 14 : 3)) * (p.kind === 'dog' ? 0.6 : 0.25);
  }
}

/* ====================================================================
   Townsfolk walking the streets, and talking with them (AI)
   ==================================================================== */
const AI_URL = 'https://cbi-llama-proxy.junethecat07.workers.dev/';
const FIRST = { f: ['Maria', 'Ioana', 'Elena', 'Ana', 'Daniela', 'Cristina', 'Larisa', 'Raluca', 'Silvia', 'Oana', 'Irina', 'Mirela', 'Viorica', 'Livia', 'Adina', 'Georgiana', 'Paula', 'Bianca', 'Roxana', 'Aurelia'],
  m: ['Andrei', 'Mihai', 'Vasile', 'Ion', 'Gheorghe', 'Alexandru', 'Bogdan', 'Florin', 'Petru', 'Dorin', 'Tudor', 'Lucian', 'Radu', 'Costel', 'Sorin', 'Ciprian', 'Marius', 'Dumitru', 'Ștefan', 'Vlad'] };
const JOBS = ['teacher at the Eudoxiu Hurmuzachi college', 'baker', 'student', 'retired railway worker', 'nurse at the municipal hospital', 'shop assistant at Kaufland', 'taxi driver', 'IT worker who works from home', 'farmer who sells vegetables at Piața Centrală', 'barber', 'player in the local football club', 'musician who plays at weddings', 'car mechanic', 'librarian', 'pensioner who feeds the pigeons in Piața Unirii', 'waiter at Restaurant Național', 'priest\'s helper at the cathedral', 'craftsman who paints Easter eggs', 'potter (Rădăuți is famous for its black pottery)', 'horse groom at the stud farm'];
const MOODS = ['cheerful and chatty', 'grumpy but kind', 'shy', 'funny, loves jokes', 'nostalgic about the old days', 'curious about the player', 'in a hurry', 'proud of Rădăuți', 'gossipy', 'calm and wise'];
const npcs = [];
const NPC_COUNT = () => (gfx === 'high' ? 60 : 32);
function makePersona() {
  const f = Math.random() < 0.5;
  const age = Math.floor(rnd(17, 82));
  return { name: pick(FIRST[f ? 'f' : 'm']), female: f, age, job: age > 64 ? pick(['pensioner who feeds the pigeons in Piața Unirii', 'retired railway worker', 'retired teacher', 'grandmother who sells cheese at the market']) : pick(JOBS), mood: pick(MOODS), history: [] };
}
function spawnNpc(n, near) {
  const g = world.graph;
  let v = -1;
  for (let tries = 0; tries < 20 && v < 0; tries++) {
    const a = rnd(0, TAU), d = near ? rnd(25, 150) : rnd(0, 120);
    const c = nearestVertex(player.x + Math.cos(a) * d, player.z + Math.sin(a) * d);
    if (c >= 0 && g.adj[c].length) v = c;
  }
  if (v < 0) return false;
  const e = pick(g.adj[v]);
  n.from = v;
  n.to = e.to;
  n.off = e.off;
  n.t = Math.random();
  n.side = Math.random() < 0.5 ? 1 : -1;
  n.speed = rnd(1.0, 1.5);
  n.pause = 0;
  n.persona = makePersona();
  if (n.h) {
    scene.remove(n.h.root);
    pickables.delete(n.h.hit);
  }
  n.h = makeHuman({ long: n.persona.female ? Math.random() < 0.8 : Math.random() < 0.08, height: rnd(1.58, 1.9) * (n.persona.female ? 0.95 : 1), hair: n.persona.age > 60 ? pick([0x9c9c9c, 0xe4e0d8, 0x777777]) : undefined });
  scene.add(n.h.root);
  setPick(n.h.hit, 'npc', n);
  return true;
}
function buildNpcs() {
  for (let i = 0; i < NPC_COUNT(); i++) {
    const n = { h: null };
    if (spawnNpc(n, false)) npcs.push(n);
  }
}
function updateNpcs(dt) {
  const g = world.graph;
  for (const n of npcs) {
    const a = g.verts[n.from], b = g.verts[n.to];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const L = Math.hypot(dx, dz) || 1;
    if (n.talking) {
      n.h.root.rotation.y = angleLerp(n.h.root.rotation.y, Math.atan2(player.x - n.x, player.z - n.z), Math.min(1, dt * 5));
      animateHuman(n.h, dt, 'idle');
      continue;
    }
    if (n.pause > 0) {
      n.pause -= dt;
      animateHuman(n.h, dt, 'idle');
    } else {
      n.t += (n.speed * dt) / L;
      if (n.t >= 1) {
        const opts = g.adj[n.to].filter((e) => e.to !== n.from);
        const e = opts.length ? pick(opts) : g.adj[n.to][0];
        n.from = n.to;
        n.to = e.to;
        n.off = e.off;
        n.t = 0;
        if (Math.random() < 0.12) n.pause = rnd(2, 7);
      }
      animateHuman(n.h, dt, 'walk', n.speed);
    }
    const nx = -dz / L, nz = dx / L;
    const x = a[0] + dx * n.t + nx * n.off * n.side;
    const z = a[1] + dz * n.t + nz * n.off * n.side;
    n.x = x;
    n.z = z;
    n.h.root.position.set(x, 0, z);
    if (n.pause <= 0) n.h.root.rotation.y = angleLerp(n.h.root.rotation.y, Math.atan2(dx, dz), Math.min(1, dt * 8));
    // townsfolk far behind the player come back nearer
    if (Math.hypot(x - player.x, z - player.z) > 220) spawnNpc(n, true);
  }
}
function nearbyPlaces(x, z, n = 6) {
  return world.pois.map((p) => ({ p, d: Math.hypot(p.x - x, p.z - z) })).sort((a, b) => a.d - b.d).slice(0, n).map((o) => `${o.p.n} (${o.p.k.replace(/_/g, ' ')}, ${Math.round(o.d)} m away)`);
}
let chatNpc = null;
function openChat(n) {
  chatNpc = n;
  n.talking = true;
  const p = n.persona;
  $('chatName').textContent = p.name;
  $('chatWho').textContent = `${p.age} · ${p.job}`;
  $('chatLog').innerHTML = '';
  if (!p.history.length) {
    const hello = pick(['Bună ziua!', 'Salut!', 'Bună! Ce faci?', 'Ziua bună!', 'Hei, salut!']);
    p.history.push({ role: 'assistant', content: hello });
  }
  for (const m of p.history) addMsg(m.role === 'user' ? 'me' : 'npc', m.content);
  $('chat').classList.remove('hidden');
  setTimeout(() => $('chatInput').focus(), 50);
  missionEvent('talk');
}
function closeChat() {
  $('chat').classList.add('hidden');
  if (chatNpc) chatNpc.talking = false;
  chatNpc = null;
}
function addMsg(who, text) {
  const d = document.createElement('div');
  d.className = `msg ${who}`;
  d.textContent = text;
  $('chatLog').append(d);
  $('chatLog').scrollTop = 1e6;
  return d;
}
function systemPrompt(n) {
  const p = n.persona;
  return `You are ${p.name}, ${p.age} years old, a ${p.job} in Rădăuți, a small town in Bucovina, Romania. You are ${p.mood}.
You are standing on ${streetNear(n.x, n.z)}. Places near you: ${nearbyPlaces(n.x, n.z).join('; ')}.
Some places in town: Piața Unirii with the Orthodox cathedral, Mânăstirea Bogdana (the oldest stone church in Moldavia, built by Bogdan I), the statue of Bogdan I, Restaurant Național, Orso Bruno, Mesopotamia (shaorma), Kaufland, Lidl, Piața Centrală (the market), the Hipodrom with the horse stud farm, Lacul Balțig, the railway station (Gara Rădăuți), Strada 1 Mai, Strada Ștefan cel Mare. Ciorba rădăuțeană is the famous local soup.
You are talking with someone in the street. They ride a Kukirin electric scooter and sometimes deliver food for the Gloves app.
Rules: reply in the same language the other person writes in (usually Romanian or English). Keep every reply short, 1 to 3 sentences, natural and in character. Never say you are an AI or a game character. Be kind; no rude or adult content.`;
}
const OFFLINE = ['Aha, interesant!', 'Rădăuțiul e mic, dar frumos, nu?', 'Ai fost la Bogdana? Merită.', 'Dacă ți-e foame, încearcă o ciorbă rădăuțeană la Restaurant Național.', 'Scuze, mă grăbesc puțin… mai vorbim!', 'Frumoasă trotineta! E Kukirin?'];
async function askAI(n, text) {
  const p = n.persona;
  p.history.push({ role: 'user', content: text });
  if (p.history.length > 12) p.history.splice(0, p.history.length - 12);
  const messages = [{ role: 'system', content: systemPrompt(n) }, ...p.history];
  try {
    let body;
    if (window.native && window.native.chat) {
      body = await window.native.chat(messages);
    } else {
      const ctl = new AbortController();
      const to = setTimeout(() => ctl.abort(), 20000);
      const res = await fetch(AI_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages }), signal: ctl.signal });
      clearTimeout(to);
      body = await res.json();
    }
    const reply = String((body && (body.response || body.result?.response || body.choices?.[0]?.message?.content || body.text)) || '').trim();
    if (!reply) throw new Error('empty');
    p.history.push({ role: 'assistant', content: reply.slice(0, 500) });
    return reply;
  } catch (_) {
    const r = pick(OFFLINE);
    p.history.push({ role: 'assistant', content: r });
    return r;
  }
}
async function sendChat(e) {
  e.preventDefault();
  const input = $('chatInput');
  const text = input.value.trim();
  if (!text || !chatNpc) return;
  input.value = '';
  addMsg('me', text);
  const typing = addMsg('npc typing', '…');
  const n = chatNpc;
  const reply = await askAI(n, text);
  typing.remove();
  if (chatNpc === n) addMsg('npc', reply);
}

/* ====================================================================
   Click / tap to walk and to act, like in The Lemon Garden
   ==================================================================== */
const pickables = new Set();
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let goal = null;   // { x, z, ref, range, run, label }
const dirs = new Set();   // on-screen arrows
function setPick(mesh, kind, ref) {
  mesh.userData.pick = { kind, ref };
  pickables.add(mesh);
}
function toNdc(x, y) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  return ndc;
}
function pickAt(x, y) {
  raycaster.setFromCamera(toNdc(x, y), camera);
  const hits = raycaster.intersectObjects([...pickables], false);
  for (const h of hits) {
    let shown = true;
    for (let o = h.object.parent; o; o = o.parent) if (!o.visible) shown = false;
    if (shown && h.distance < 140) return h.object.userData.pick;
  }
  return null;
}
function groundAt(x, y) {
  raycaster.setFromCamera(toNdc(x, y), camera);
  const h = raycaster.intersectObject(world.ground, false)[0];
  return h ? h.point : null;
}
function pickLabel(pk) {
  if (pk.kind === 'npc') return `Talk to ${pk.ref.persona.name}`;
  if (pk.kind === 'shop') return `Enter ${pk.ref.name}`;
  if (pk.kind === 'pet') return `Pet ${pk.ref.name}`;
  if (pk.kind === 'target') return 'Go here';
  return '';
}
function goalFor(pk) {
  if (pk.kind === 'npc') return { ref: pk.ref, range: 1.9, run: () => openChat(pk.ref), label: pickLabel(pk) };
  if (pk.kind === 'shop') return { x: pk.ref.x, z: pk.ref.z, range: 2.2, run: () => openShop(pk.ref), label: pickLabel(pk) };
  if (pk.kind === 'pet') return { ref: pk.ref, range: 1.8, run: () => petPet(pk.ref), label: pickLabel(pk) };
  if (pk.kind === 'target') {
    const t = currentTarget();
    return t ? { x: t.x, z: t.z, range: 3, run: () => { if (action) action.run(); }, label: 'Go here' } : null;
  }
  return null;
}
function handleTap(x, y) {
  if (!state.started || anyOverlay()) return;
  ensureAudio();
  const pk = pickAt(x, y);
  if (pk) {
    goal = goalFor(pk);
    if (goal) ripple(x, y, goal.label);
    return;
  }
  const p = groundAt(x, y);
  if (!p) return;
  goal = { x: p.x, z: p.z, range: player.riding ? 3 : 0.4, run: null, label: '' };
  ripple(x, y, '');
}
function goalPos() {
  if (!goal) return null;
  return goal.ref ? { x: goal.ref.x, z: goal.ref.z } : goal;
}
// a little ring where you tapped, like in The Lemon Garden
let tipEl = null;
let ringEl = null;
function setupPointerUi() {
  tipEl = document.createElement('div');
  tipEl.className = 'glass';
  tipEl.style.cssText = 'position:fixed;z-index:30;pointer-events:none;padding:5px 10px;font-size:13px;font-weight:650;display:none;transform:translate(14px,14px)';
  document.body.append(tipEl);
  ringEl = document.createElement('div');
  ringEl.style.cssText = 'position:fixed;z-index:29;pointer-events:none;width:34px;height:34px;margin:-17px 0 0 -17px;border:3px solid #ffc83d;border-radius:50%;opacity:0;transition:transform .45s, opacity .45s';
  document.body.append(ringEl);
}
function ripple(x, y, label) {
  ringEl.style.left = x + 'px';
  ringEl.style.top = y + 'px';
  ringEl.style.transition = 'none';
  ringEl.style.transform = 'scale(0.4)';
  ringEl.style.opacity = '1';
  requestAnimationFrame(() => {
    ringEl.style.transition = 'transform .45s, opacity .45s';
    ringEl.style.transform = 'scale(1.3)';
    ringEl.style.opacity = '0';
  });
  if (label) toast(label);
}
function hover(x, y) {
  if (!state.started || anyOverlay()) {
    tipEl.style.display = 'none';
    return;
  }
  const pk = pickAt(x, y);
  const label = pk ? pickLabel(pk) : '';
  tipEl.style.display = label ? 'block' : 'none';
  if (label) {
    tipEl.textContent = label;
    tipEl.style.left = x + 'px';
    tipEl.style.top = y + 'px';
  }
  canvas.style.cursor = label ? 'pointer' : 'default';
}
// steering toward the goal: walking turns at once, the scooter steers and slows down near it
function followGoal(dt) {
  const g = goalPos();
  if (!g) return null;
  const dx = g.x - player.x, dz = g.z - player.z;
  const d = Math.hypot(dx, dz);
  if (d <= goal.range) {
    const run = goal.run;
    goal = null;
    if (player.riding) player.speed *= 0.3;
    if (run) run();
    return null;
  }
  return { dx: dx / d, dz: dz / d, d };
}

/* ====================================================================
   Game state
   ==================================================================== */
let T = 0;
const DAY_MINUTES = 24;   // one game day lasts 24 real minutes
const state = {
  started: false, money: 1000, hunger: 100, day: 1, tod: 10, night: 0,
  mission: 0, petted: {}, visited: {}, courier: false, online: false, order: null, offers: [], offerT: 0,
  deliveries: 0, earned: 0, waypoint: null,
};
const keys = new Set();
const stick = { x: 0, y: 0, on: false };
let runBtn = false;
let camYaw = Math.PI;
let camPitch = 0.32;
let camDist = 6;
let lastLook = -10;

/* ====================================================================
   Shops and restaurants (real places from the map)
   ==================================================================== */
const MENUS = {
  supermarket: [['💧 Water', 1, 5], ['🥨 Covrig', 1, 8], ['🍌 Bananas', 2, 12], ['🥪 Sandwich', 4, 25], ['🥛 Yoghurt', 2, 10], ['🍫 Chocolate', 2, 8]],
  greengrocer: [['🍎 Apples', 2, 10], ['🍅 Tomatoes', 2, 8], ['🍇 Grapes', 3, 12], ['🥒 Cucumbers', 1, 6]],
  bakery: [['🥨 Covrigi', 1, 8], ['🍞 Bread', 1, 12], ['🥧 Plăcintă', 3, 20], ['🍰 Cozonac', 5, 30], ['🥐 Croissant', 2, 12]],
  restaurant: [['🍲 Ciorbă rădăuțeană', 6, 35], ['🥬 Sarmale cu mămăligă', 9, 55], ['🍖 Șnițel cu cartofi', 8, 45], ['🍩 Papanași', 5, 25], ['🍋 Limonadă', 3, 5]],
  fast_food: [['🌯 Shaorma', 7, 50], ['🥙 Kebab', 8, 55], ['🍟 Fries', 3, 15], ['🥤 Ayran', 2, 5]],
  cafe: [['☕ Coffee', 2, 3], ['🍫 Hot chocolate', 3, 8], ['🧃 Juice', 2, 4], ['🍰 Cake', 3, 15]],
};
MENUS.convenience = MENUS.supermarket;
MENUS.pastry = MENUS.bakery;
MENUS.bar = MENUS.cafe;
MENUS.pub = [['🍺 Lemonade', 3, 5], ['🍕 Pizza', 7, 45], ['🍟 Fries', 3, 15]];
MENUS.department_store = MENUS.supermarket;
const SHOP_ICON = { supermarket: '🛒', convenience: '🛒', greengrocer: '🍎', bakery: '🥨', pastry: '🍰', restaurant: '🍽', fast_food: '🌯', cafe: '☕', bar: '🍹', pub: '🍺', department_store: '🛒' };
// the point just outside the building a place is in, so the player can walk up to it
function doorOf(x, z) {
  const b = insideBuilding(x, z, 0);
  if (!b) return { x, z };
  let best = Infinity, bx = x, bz = z, nx = 0, nz = 0;
  for (let k = 0; k < b.p.length; k++) {
    const a = b.p[k], c = b.p[(k + 1) % b.p.length];
    const q = closestOnSeg(x, z, a[0], a[1], c[0], c[1]);
    const d = Math.hypot(x - q[0], z - q[1]);
    if (d < best) {
      best = d;
      bx = q[0];
      bz = q[1];
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
      nx = ((c[1] - a[1]) / len) * (b.outSign || 1);
      nz = (-(c[0] - a[0]) / len) * (b.outSign || 1);
    }
  }
  return { x: bx + nx * 1.6, z: bz + nz * 1.6 };
}
function buildShops() {
  for (const p of world.pois) {
    const menu = MENUS[p.k];
    if (!menu) continue;
    const door = placeOfPoi(p).door;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: iconTexture(SHOP_ICON[p.k] || '🛒', p.k === 'restaurant' || p.k === 'fast_food' ? '#ff7a1a' : '#ffc83d'), depthWrite: false }));
    sp.position.set(door.x, 3.2, door.z);
    sp.scale.setScalar(1.6);
    scene.add(sp);
    const shop = { name: p.n, kind: p.k, x: door.x, z: door.z, menu, sprite: sp };
    world.shops.push(shop);
    const hit = new THREE.Mesh(new THREE.BoxGeometry(2.4, 3.4, 2.4), hitMat);
    hit.position.set(door.x, 1.7, door.z);
    scene.add(hit);
    setPick(hit, 'shop', shop);
    setPick(sp, 'shop', shop);
  }
}
let openShopRef = null;
function openShop(s) {
  openShopRef = s;
  SFX.door();
  $('shopName').textContent = s.name;
  $('shopNote').textContent = `${s.kind.replace(/_/g, ' ')} · you have $${state.money} · hunger ${Math.round(state.hunger)}%`;
  $('shopMsg').textContent = '';
  $('shopList').innerHTML = '';
  for (const [name, price, food] of s.menu) {
    const row = document.createElement('div');
    row.className = 'item';
    row.innerHTML = `<div><b>${name}</b><small>+${food}% hunger</small></div>`;
    const b = document.createElement('button');
    b.className = 'btn';
    b.textContent = `$${price}`;
    b.onclick = () => buy(name, price, food);
    row.append(b);
    $('shopList').append(row);
  }
  $('shop').classList.remove('hidden');
}
function buy(name, price, food) {
  ensureAudio();
  if (state.money < price) {
    $('shopMsg').textContent = `You need $${price}.`;
    return;
  }
  state.money -= price;
  state.hunger = Math.min(100, state.hunger + food);
  SFX.coin();
  $('shopMsg').textContent = `${name}: yum! Hunger ${Math.round(state.hunger)}%.`;
  $('shopNote').textContent = `${openShopRef.kind.replace(/_/g, ' ')} · you have $${state.money} · hunger ${Math.round(state.hunger)}%`;
  missionEvent('eat');
  refreshHud(true);
}

/* ====================================================================
   Missions
   ==================================================================== */
const MISSIONS = [
  { name: 'Welcome to Rădăuți', obj: 'Walk to the cathedral in Piața Unirii.', target: () => world.landmarks.cathedral && world.landmarks.cathedral.door, radius: 14, reward: 20 },
  { name: 'Hungry?', obj: 'Buy something to eat in a shop or restaurant (look for the round icons).', event: 'eat', target: () => nearestShop(), reward: 10 },
  { name: 'Make a friend', obj: 'Walk up to someone in the street and talk to them (E).', event: 'talk', reward: 10 },
  { name: 'Home sweet tent', obj: 'Unfold your Kukirin (F or 🛴) and ride to your camp at the Hipodrom.', target: () => world.camp, radius: 12, reward: 25 },
  { name: 'June and Capi', obj: 'Pet June and Capi at the camp.', event: 'pets', target: () => world.camp, reward: 15 },
  { name: 'Get a job', obj: 'Open your phone (📱), join Gloves and finish one delivery.', event: 'delivery', reward: 30 },
  { name: 'Sightseeing', obj: 'Visit the statue of Bogdan I and Mânăstirea Bogdana.', multi: ['statue', 'bogdana'], reward: 25 },
];
function currentMission() {
  return MISSIONS[state.mission] || null;
}
function missionTarget() {
  const m = currentMission();
  if (!m) return null;
  if (m.multi) {
    const left = m.multi.find((k) => !state.visited[k]);
    const l = left && world.landmarks[left];
    return l ? (l.door || l) : null;
  }
  return m.target ? m.target() : null;
}
function nearestShop() {
  let best = null, bd = Infinity;
  for (const s of world.shops) {
    const d = Math.hypot(s.x - player.x, s.z - player.z);
    if (d < bd) {
      bd = d;
      best = s;
    }
  }
  return best;
}
function missionEvent(kind) {
  const m = currentMission();
  if (m && m.event === kind) completeMission();
}
function completeMission() {
  const m = currentMission();
  if (!m) return;
  state.money += m.reward;
  state.mission++;
  SFX.chime();
  toast(`✅ ${m.name} · +$${m.reward}`);
  refreshHud(true);
  saveLocal();
}
function updateMissions() {
  const m = currentMission();
  if (!m) return;
  if (m.multi) {
    for (const k of m.multi) {
      const l = world.landmarks[k];
      if (l && !state.visited[k] && Math.hypot(player.x - l.x, player.z - l.z) < 30) {
        state.visited[k] = true;
        toast(k === 'statue' ? '🗿 The statue of Bogdan I, founder of Moldavia.' : '⛪ Mânăstirea Bogdana, built in the 14th century.');
      }
    }
    if (m.multi.every((k) => state.visited[k])) completeMission();
  } else if (m.radius) {
    const t = missionTarget();
    if (t && Math.hypot(player.x - t.x, player.z - t.z) < m.radius) completeMission();
  }
}

/* ====================================================================
   Gloves: food deliveries from the real restaurants to people's homes
   ==================================================================== */
const DELIVERY_FOOD = ['🌯 2 × shaorma', '🍲 ciorbă rădăuțeană', '🍕 pizza and a lemonade', '🥬 sarmale for two', '🍔 burger menu', '🍰 cakes for a birthday', '☕ 3 coffees', '🍖 șnițel with fries'];
function restaurants() {
  return world.shops.filter((s) => ['restaurant', 'fast_food', 'cafe', 'pastry', 'pub'].includes(s.kind));
}
function makeOffer() {
  const rs = restaurants();
  if (!rs.length) return null;
  const main = rs.filter((s) => /Național|Orso Bruno|Mesopotamia|Provencal|Antique|Paul|Mediterana|Voievozi|Thobass|Gerald/.test(s.name));
  const r = Math.random() < 0.7 && main.length ? pick(main) : pick(rs);
  for (let tries = 0; tries < 40; tries++) {
    const b = pick(world.buildings);
    if (!b.area || b.area < 40 || b.area > 600 || b.a || ['garage', 'garages', 'church', 'industrial'].includes(b.k)) continue;
    const d = Math.hypot(b.cx - r.x, b.cz - r.z);
    if (d < 150 || d > 1500) continue;
    const door = doorOf(b.cx, b.cz);
    const street = streetNear(door.x, door.z);
    const km = d / 1000;
    return {
      rest: r, dest: { x: door.x, z: door.z, addr: `${street} ${1 + Math.floor(Math.random() * 60)}` },
      food: pick(DELIVERY_FOOD), pay: Math.round(4 + km * 4), dist: d, customer: pick([...FIRST.f, ...FIRST.m]),
    };
  }
  return null;
}
function updateGloves(dt) {
  if (!state.courier || !state.online) return;
  if (!state.order) {
    state.offerT -= dt;
    if (state.offerT <= 0 || state.offers.length === 0) {
      state.offerT = 25;
      state.offers = [makeOffer(), makeOffer(), makeOffer()].filter(Boolean);
      if (phoneApp === 'gloves') renderPhone();
      if (!$('phone').classList.contains('hidden') || state.offers.length) SFX.ping();
    }
  } else if (state.order.stage === 'cooking') {
    state.order.wait -= dt;
    if (state.order.wait <= 0) {
      state.order.stage = 'deliver';
      toast(`🛵 Order picked up! Take it to ${state.order.dest.addr}.`);
      SFX.chime();
    }
  }
}
function acceptOffer(i) {
  const o = state.offers[i];
  if (!o) return;
  state.order = { ...o, stage: 'pickup', start: T, limit: 60 + (Math.hypot(o.rest.x - player.x, o.rest.z - player.z) + o.dist) / 6, wait: 0 };
  state.offers = [];
  closePhone();
  toast(`🛵 Go to ${o.rest.name} and pick up ${o.food}.`);
}
function finishDelivery() {
  const o = state.order;
  const late = T - o.start > o.limit;
  const tip = late ? 0 : 1 + Math.floor(Math.random() * 5);
  const total = o.pay + tip;
  state.money += total;
  state.deliveries++;
  state.earned += total;
  state.order = null;
  state.offerT = 6;
  SFX.coin();
  toast(`${late ? '⭐⭐⭐ A bit late.' : '⭐⭐⭐⭐⭐ Super fast!'} ${o.customer} paid $${o.pay}${tip ? ` + $${tip} tip` : ''}.`);
  missionEvent('delivery');
  refreshHud(true);
  saveLocal();
}
function glovesTarget() {
  const o = state.order;
  if (!o) return null;
  return o.stage === 'deliver' ? o.dest : o.rest;
}

/* ====================================================================
   Interaction: talk, shop, pet, pick up and deliver
   ==================================================================== */
let action = null;
function findAction() {
  if (state.order) {
    const t = glovesTarget();
    const d = Math.hypot(t.x - player.x, t.z - player.z);
    if (d < 7) {
      if (state.order.stage === 'pickup') return { label: `Pick up the order at ${state.order.rest.name}`, run: () => { state.order.stage = 'cooking'; state.order.wait = 3; toast('🍳 The kitchen is packing your order…'); } };
      if (state.order.stage === 'cooking') return { label: 'Packing the order…', run: () => {} };
      if (state.order.stage === 'deliver') return { label: `Hand the order to ${state.order.customer}`, run: finishDelivery };
    }
  }
  let best = null, bd = 2.4;
  for (const n of npcs) {
    const d = Math.hypot(n.x - player.x, n.z - player.z);
    if (d < bd) {
      bd = d;
      best = n;
    }
  }
  if (best) return { label: `Talk to ${best.persona.name}`, run: () => openChat(best) };
  for (const p of pets) {
    if (Math.hypot(p.x - player.x, p.z - player.z) < 2.6) {
      return { label: `Pet ${p.name}`, run: () => petPet(p) };
    }
  }
  let shop = null, sd = 4.5;
  for (const s of world.shops) {
    const d = Math.hypot(s.x - player.x, s.z - player.z);
    if (d < sd) {
      sd = d;
      shop = s;
    }
  }
  if (shop) return { label: `Enter ${shop.name}`, run: () => openShop(shop) };
  return null;
}
function petPet(p) {
  p.petT = 2.5;
  state.petted[p.kind] = true;
  SFX.happy();
  (p.kind === 'dog' ? SFX.bark : SFX.meow)(null);
  toast(p.kind === 'dog' ? '🐶 Capi wags his tail!' : '🐱 June purrs.');
  if (state.petted.dog && state.petted.cat) missionEvent('pets');
}
function doAction() {
  if (!state.started || player.riding && player.speed > 3) return;
  if (action) action.run();
}

/* ====================================================================
   Moving: walking and the scooter
   ==================================================================== */
function inputVec() {
  let f = 0, s = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) f += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) f -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) s += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) s -= 1;
  if (dirs.has('up')) f += 1;
  if (dirs.has('down')) f -= 1;
  if (dirs.has('right')) s += 1;
  if (dirs.has('left')) s -= 1;
  if (stick.on) {
    f = -stick.y;
    s = stick.x;
  }
  return { f: clamp(f, -1, 1), s: clamp(s, -1, 1) };
}
function toggleScooter() {
  if (!state.started) return;
  if (player.riding && player.speed > 2.5) {
    toast('Slow down first.');
    return;
  }
  player.riding = !player.riding;
  player.speed = 0;
  (player.riding ? SFX.scooterOn : SFX.scooterOff)();
  $('bScooter').classList.toggle('on', player.riding);
  $('speedo').classList.toggle('hidden', !player.riding);
  $('tRun').textContent = player.riding ? 'BRAKE' : 'RUN';
  if ($('tHorn')) $('tHorn').classList.toggle('hidden', !player.riding);
  if (player.riding) toast('🛴 Kukirin unfolded. W to go, S to brake, A/D to steer.');
}
function updatePlayer(dt) {
  let { f, s } = inputVec();
  const manual = Math.abs(f) + Math.abs(s) > 0.05;
  if (manual) goal = null;
  const follow = manual ? null : followGoal(dt);
  if (follow && player.riding) {
    // the scooter drives itself to the place you tapped
    const want = Math.atan2(follow.dx, follow.dz);
    const diff = ((want - player.yaw + Math.PI) % TAU + TAU) % TAU - Math.PI;
    s = clamp(-diff * 2.5, -1, 1);
    const target = Math.min(SCOOTER_MAX, 1.5 + follow.d * 0.7) * (Math.abs(diff) > 1 ? 0.35 : 1);
    f = player.speed < target ? 1 : 0;
  }
  const hungry = state.hunger <= 0 ? 0.6 : 1;
  const ox = player.x, oz = player.z;
  player.turn = 0;
  if (player.riding) {
    const brake = keys.has('Space') || keys.has('ShiftLeft') || keys.has('ShiftRight') || runBtn;
    if (brake) player.speed = player.speed > 0 ? Math.max(0, player.speed - 8 * dt) : Math.min(0, player.speed + 8 * dt);
    else if (f > 0) player.speed += f * 3.0 * dt;
    else if (f < 0) player.speed -= (player.speed > 0 ? 6 : 1.5) * dt;   // brake, then roll back slowly
    else player.speed -= Math.sign(player.speed) * Math.min(Math.abs(player.speed), 0.6 * dt);
    player.speed = clamp(player.speed, -1.5, SCOOTER_MAX * hungry);
    const rate = (1.9 / (1 + Math.abs(player.speed) * 0.1)) * (Math.abs(player.speed) > 0.2 ? 1 : 0.5);
    player.yaw -= s * rate * dt * Math.sign(player.speed || 1);
    player.turn = s;
    player.x += Math.sin(player.yaw) * player.speed * dt;
    player.z += Math.cos(player.yaw) * player.speed * dt;
    if (Math.abs(player.speed) > 0.5 && T - lastLook > 1.2) camYaw = angleLerp(camYaw, player.yaw + Math.PI, Math.min(1, dt * 2.2));
  } else {
    const run = keys.has('ShiftLeft') || keys.has('ShiftRight') || runBtn;
    const len = Math.hypot(f, s);
    if (follow) {
      const sp = (follow.d > 12 ? 4.2 : 1.6) * hungry;
      player.speed = lerp(player.speed, sp, Math.min(1, dt * 8));
      player.yaw = angleLerp(player.yaw, Math.atan2(follow.dx, follow.dz), Math.min(1, dt * 10));
      player.x += follow.dx * player.speed * dt;
      player.z += follow.dz * player.speed * dt;
    } else if (len > 0.05) {
      const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
      const rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
      let mx = fx * f + rx * s, mz = fz * f + rz * s;
      const ml = Math.hypot(mx, mz) || 1;
      mx /= ml;
      mz /= ml;
      const sp = (run ? 4.2 : 1.6) * Math.min(1, len) * hungry;
      player.speed = lerp(player.speed, sp, Math.min(1, dt * 8));
      player.yaw = angleLerp(player.yaw, Math.atan2(mx, mz), Math.min(1, dt * 10));
      player.x += mx * player.speed * dt;
      player.z += mz * player.speed * dt;
    } else {
      player.speed = lerp(player.speed, 0, Math.min(1, dt * 10));
    }
  }
  const before = { x: player.x, z: player.z };
  collideBuildings(player, player.riding ? 0.45 : 0.32);
  if (player.riding && Math.hypot(player.x - before.x, player.z - before.z) > 0.02 && Math.abs(player.speed) > 3) {
    player.speed *= 0.3;
    SFX.bump();
  }
  const B = world.bounds;
  player.x = clamp(player.x, B.x0 - 100, B.x1 + 100);
  player.z = clamp(player.z, B.z0 - 100, B.z1 + 100);
  player.moved = Math.hypot(player.x - ox, player.z - oz);
  updatePlayerModel(dt);
}
function updateCamera(dt) {
  const ty = player.riding ? 1.75 : 1.55;
  const dist = player.riding ? camDist + 1.6 : camDist;
  const cp = Math.cos(camPitch);
  const cx = player.x + Math.sin(camYaw) * cp * dist;
  const cy = ty + Math.sin(camPitch) * dist;
  const cz = player.z + Math.cos(camYaw) * cp * dist;
  const k = 1 - Math.exp(-dt * 10);
  camera.position.x += (cx - camera.position.x) * k;
  camera.position.y += (Math.max(0.6, cy) - camera.position.y) * k;
  camera.position.z += (cz - camera.position.z) * k;
  camera.lookAt(player.x, ty, player.z);
}

/* ====================================================================
   Time of day, light and the beacon over the current target
   ==================================================================== */
const DAY = { top: new THREE.Color(0x3f7fd0), hor: new THREE.Color(0xcfe3f2) };
const DUSK = { top: new THREE.Color(0x2b3d78), hor: new THREE.Color(0xf2a36b) };
const NIGHT = { top: new THREE.Color(0x05070f), hor: new THREE.Color(0x1a2338) };
const tmpA = new THREE.Color();
const tmpB = new THREE.Color();
const lampLights = [];
function buildLights() {
  for (let i = 0; i < 5; i++) {
    const l = new THREE.PointLight(0xffd59a, 0, 24, 1.5);
    scene.add(l);
    lampLights.push(l);
  }
}
function updateSky(dt) {
  if (state.started) {
    state.tod += (dt * 24) / (DAY_MINUTES * 60);
    if (state.tod >= 24) {
      state.tod -= 24;
      state.day++;
    }
  }
  const a = ((state.tod - 6) / 12) * Math.PI;
  const elev = Math.sin(a);
  const dir = new THREE.Vector3(Math.cos(a) * 0.8, Math.max(-0.4, elev), 0.45).normalize();
  const day = clamp((elev + 0.1) / 0.5, 0, 1);
  const dusk = clamp(1 - Math.abs(elev) / 0.3, 0, 1) * (elev > -0.25 ? 1 : 0);
  state.night = 1 - day;
  tmpA.copy(NIGHT.top).lerp(DAY.top, day).lerp(DUSK.top, dusk * 0.5);
  tmpB.copy(NIGHT.hor).lerp(DAY.hor, day).lerp(DUSK.hor, dusk * 0.7);
  skyUniforms.top.value.copy(tmpA);
  skyUniforms.horizon.value.copy(tmpB);
  skyUniforms.sunDir.value.copy(dir);
  scene.fog.color.copy(tmpB);
  sky.position.copy(camera.position);
  sun.intensity = 2.4 * day + 0.15;
  sun.color.setHSL(0.1, 0.5 + dusk * 0.4, 0.75 + day * 0.2);
  hemi.intensity = 0.25 + 0.95 * day;
  const target = new THREE.Vector3(player.x, 0, player.z);
  sun.position.copy(target).addScaledVector(day > 0.05 ? dir : new THREE.Vector3(0.3, 1, 0.4).normalize(), 160);
  sun.target.position.copy(target);
  for (const m of world.wallMats || []) m.emissiveIntensity = state.night * 0.9;
  mats.lampOn.emissiveIntensity = state.night * 2.6;
  for (const j of fountains) {
    j.scale.y = 1 + Math.sin(T * 8) * 0.06;
  }
  // light the street lamps nearest to the player at night
  if (state.night > 0.2) {
    const near = world.lamps.map((l) => ({ l, d: (l.x - player.x) ** 2 + (l.z - player.z) ** 2 })).sort((p, q) => p.d - q.d);
    lampLights.forEach((L, i) => {
      const n = near[i];
      if (n && n.d < 90 * 90) {
        L.position.set(n.l.x, 6.6, n.l.z);
        L.intensity = 18 * state.night;
      } else L.intensity = 0;
    });
  } else for (const L of lampLights) L.intensity = 0;
}
let beacon = null;
function buildBeacon() {
  beacon = new THREE.Group();
  const col = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 60, 16, 1, true), mats.beacon);
  col.position.y = 30;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.12, 8, 32), new THREE.MeshBasicMaterial({ color: 0xffc83d }));
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.15;
  beacon.add(col, ring);
  setPick(col, 'target', null);
  beacon.userData.ring = ring;
  scene.add(beacon);
}
function currentTarget() {
  return glovesTarget() || state.waypoint || missionTarget();
}
function updateBeacon() {
  const t = state.started ? currentTarget() : null;
  beacon.visible = !!t;
  if (!t) return;
  beacon.position.set(t.x, 0, t.z);
  beacon.userData.ring.scale.setScalar(1 + Math.sin(T * 3) * 0.12);
  const glove = !!glovesTarget();
  beacon.children[0].material.color.set(glove ? 0xff7a1a : 0xffc83d);
  if (state.waypoint && !glove && Math.hypot(player.x - t.x, player.z - t.z) < 8 && t === state.waypoint) {
    state.waypoint = null;
    toast('📍 You reached the waypoint.');
  }
}

/* ====================================================================
   HUD, minimap and the phone
   ==================================================================== */
let hudT = 0;
function fmtTime() {
  const h = Math.floor(state.tod), m = Math.floor((state.tod - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
function refreshHud(force) {
  hudT -= 1;
  if (!force && hudT > 0) return;
  hudT = 10;
  $('money').textContent = `$${state.money.toLocaleString('en-US')}`;
  $('clock').textContent = `Day ${state.day} · ${fmtTime()} · ${streetNear(player.x, player.z)}`;
  $('hungerBar').style.width = `${Math.round(state.hunger)}%`;
  $('hungerMeter').classList.toggle('low', state.hunger < 20);
  $('speed').textContent = Math.round(Math.abs(player.speed) * 3.6);
  const o = state.order;
  const m = currentMission();
  const t = currentTarget();
  if (o) {
    $('mTitle').textContent = 'Gloves order';
    $('mName').textContent = o.stage === 'deliver' ? `Deliver to ${o.customer}` : `Pick up at ${o.rest.name}`;
    $('mObj').textContent = o.stage === 'deliver' ? `${o.food} → ${o.dest.addr}` : o.stage === 'cooking' ? 'The kitchen is packing it…' : o.food;
  } else if (state.waypoint) {
    $('mTitle').textContent = 'Waypoint';
    $('mName').textContent = 'Your waypoint';
    $('mObj').textContent = 'Tap the map again to move it.';
  } else if (m) {
    $('mTitle').textContent = `Mission ${state.mission + 1} / ${MISSIONS.length}`;
    $('mName').textContent = m.name;
    $('mObj').textContent = m.obj;
  } else {
    $('mTitle').textContent = 'Free roam';
    $('mName').textContent = 'Explore Rădăuți';
    $('mObj').textContent = 'Deliver with Gloves, eat well, meet the locals.';
  }
  $('mDist').textContent = t ? `${Math.round(Math.hypot(t.x - player.x, t.z - player.z))} m away` : '';
}
const mapPaths = {};
function buildMapPaths() {
  const P = (t) => (mapPaths[t] = new Path2D());
  for (const t of ['major', 'minor', 'service', 'foot', 'track', 'bld', 'water', 'park']) P(t);
  for (const r of world.roads) {
    const p = mapPaths[r.t];
    r.p.forEach(([x, z], i) => (i ? p.lineTo(x, z) : p.moveTo(x, z)));
  }
  for (const b of world.buildings) {
    if (!b.area) continue;
    b.p.forEach(([x, z], i) => (i ? mapPaths.bld.lineTo(x, z) : mapPaths.bld.moveTo(x, z)));
    mapPaths.bld.closePath();
  }
  for (const a of world.data.areas) {
    const p = a.t === 'water' ? mapPaths.water : ['park', 'grass', 'forest', 'pitch', 'cemetery'].includes(a.t) ? mapPaths.park : null;
    if (!p) continue;
    a.p.forEach(([x, z], i) => (i ? p.lineTo(x, z) : p.moveTo(x, z)));
    p.closePath();
  }
  for (const w of world.data.water) w.p.forEach(([x, z], i) => (i ? mapPaths.water.lineTo(x, z) : mapPaths.water.moveTo(x, z)));
}
function drawMap(cv, cx, cz, scale, big) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = cv.clientWidth, H = cv.clientHeight;
  if (!W || !H) return;
  if (cv.width !== Math.round(W * dpr)) {
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
  }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = '#26352a';
  g.fillRect(0, 0, W, H);
  g.save();
  g.translate(W / 2, H / 2);
  g.scale(scale, scale);
  g.translate(-cx, -cz);
  g.fillStyle = '#2f5a35';
  g.fill(mapPaths.park);
  g.fillStyle = '#3d6f9a';
  g.fill(mapPaths.water);
  g.strokeStyle = '#3d6f9a';
  g.lineWidth = 3;
  g.stroke(mapPaths.water);
  g.fillStyle = '#5b5f66';
  g.fill(mapPaths.bld);
  g.lineCap = g.lineJoin = 'round';
  for (const [t, w, c] of [['track', 3, '#8a7553'], ['foot', 2, '#b9b4aa'], ['service', 4, '#c9c9c9'], ['minor', 6, '#e6e6e6'], ['major', 9, '#ffd36b']]) {
    g.strokeStyle = c;
    g.lineWidth = Math.max(w, (big ? 1.5 : 2.2) / scale);
    g.stroke(mapPaths[t]);
  }
  // hippodrome
  g.strokeStyle = '#a08a62';
  g.lineWidth = 12;
  g.beginPath();
  g.ellipse(HIPPO.x, HIPPO.z, HIPPO.rx, HIPPO.rz, 0, 0, TAU);
  g.stroke();
  g.restore();
  const toS = (x, z) => [W / 2 + (x - cx) * scale, H / 2 + (z - cz) * scale];
  const t = currentTarget();
  if (t) {
    const [x, y] = toS(t.x, t.z);
    const inside = x > 6 && y > 6 && x < W - 6 && y < H - 6;
    g.fillStyle = glovesTarget() ? '#ff7a1a' : '#ffc83d';
    g.beginPath();
    g.arc(clamp(x, 6, W - 6), clamp(y, 6, H - 6), inside ? 6 : 4, 0, TAU);
    g.fill();
  }
  if (big) {
    g.font = '600 11px system-ui, sans-serif';
    g.textAlign = 'center';
    for (const p of travelPlaces()) {
      const [x, y] = toS(p.x, p.z);
      g.fillStyle = '#fff';
      g.beginPath();
      g.arc(x, y, 5, 0, TAU);
      g.fill();
      g.fillText(p.name, x, y - 9);
    }
  }
  const [px, py] = toS(player.x, player.z);
  g.save();
  g.translate(px, py);
  g.rotate(-player.yaw + Math.PI);
  g.fillStyle = '#4cd07d';
  g.strokeStyle = '#0d1014';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(0, -9);
  g.lineTo(6, 7);
  g.lineTo(0, 3);
  g.lineTo(-6, 7);
  g.closePath();
  g.fill();
  g.stroke();
  g.restore();
  if (!big) {
    g.fillStyle = '#fff';
    g.font = '700 11px system-ui';
    g.textAlign = 'center';
    g.fillText('N', W / 2, 12);
  }
}
let miniT = 0;
function updateMinimap(dt) {
  miniT -= dt;
  if (miniT > 0) return;
  miniT = 0.08;
  drawMap($('minimap'), player.x, player.z, player.riding ? 0.45 : 0.75, false);
}
function travelPlaces() {
  const L = [];
  const add = (name, p) => p && L.push({ name, x: p.x, z: p.z });
  add('Piața Unirii', world.landmarks.cathedral && world.landmarks.cathedral.door);
  add('Your camp', world.camp);
  const byName = (re) => world.pois.find((p) => re.test(p.n));
  for (const [label, re] of [['Mânăstirea Bogdana', /Bogdana/], ['Restaurant Național', /Restaurant Național/], ['Kaufland', /^Kaufland/], ['Lidl', /^Lidl$/], ['Piața Centrală', /Piața Centrală/], ['Gara Rădăuți', /^Gara Radauti/], ['Stadion', /^Stadion/], ['Spitalul Municipal', /Spitalul Municipal/], ['Grădina Zoologică', /Zoologic/]]) {
    const p = byName(re);
    if (p) add(label, doorOf(p.x, p.z));
  }
  const lake = world.data.areas.find((a) => /Balțig/.test(a.n));
  if (lake) {
    const [x, z] = centroid(lake.p);
    add('Lacul Balțig', { x: x - 140, z });
  }
  return L;
}
function fastTravel(p) {
  closePhone();
  const v = nearestVertex(p.x, p.z, 4);
  const to = v >= 0 && Math.hypot(world.graph.verts[v][0] - p.x, world.graph.verts[v][1] - p.z) < 60 ? { x: world.graph.verts[v][0], z: world.graph.verts[v][1] } : p;
  $('fade').classList.add('on');
  setTimeout(() => {
    player.x = to.x + 2;
    player.z = to.z + 2;
    collideBuildings(player, 0.4);
    player.speed = 0;
    state.tod = (state.tod + 0.25) % 24;
    camera.position.set(player.x, 5, player.z + 6);
    for (const n of npcs) spawnNpc(n, false);
    $('fade').classList.remove('on');
    toast(`🚀 Fast travel: ${p.name}`);
  }, 450);
}

let phoneApp = null;
let bigMap = { cx: 0, cz: 0, scale: 0.18 };
function openPhone(app = null) {
  if (!state.started) return;
  ensureAudio();
  $('phone').classList.remove('hidden');
  phoneApp = app;
  renderPhone();
}
function closePhone() {
  $('phone').classList.add('hidden');
  phoneApp = null;
}
function renderPhone() {
  $('phTime').textContent = fmtTime();
  const view = $('phView');
  if (!phoneApp) {
    view.classList.add('hidden');
    return;
  }
  view.classList.remove('hidden');
  const body = $('phBody');
  $('phBar').classList.toggle('gl-head', phoneApp === 'gloves');
  if (phoneApp === 'map') {
    $('phTitle').textContent = 'Map';
    body.innerHTML = '<canvas id="bigMap"></canvas><div style="display:flex;gap:8px;margin:8px 0"><button class="btn alt" id="mzIn">+</button><button class="btn alt" id="mzOut">−</button><button class="btn alt" id="mzMe">Me</button><button class="btn alt" id="mzClear">Clear 📍</button></div><div class="note">Tap the map to set a waypoint. Fast travel:</div><div id="ftList"></div>';
    bigMap = { cx: player.x, cz: player.z, scale: 0.18 };
    const cv = $('bigMap');
    const draw = () => drawMap(cv, bigMap.cx, bigMap.cz, bigMap.scale, true);
    requestAnimationFrame(draw);
    $('mzIn').onclick = () => { bigMap.scale = Math.min(1.2, bigMap.scale * 1.5); draw(); };
    $('mzOut').onclick = () => { bigMap.scale = Math.max(0.05, bigMap.scale / 1.5); draw(); };
    $('mzMe').onclick = () => { bigMap.cx = player.x; bigMap.cz = player.z; draw(); };
    $('mzClear').onclick = () => { state.waypoint = null; draw(); };
    let drag = null;
    cv.onpointerdown = (e) => { drag = { x: e.clientX, y: e.clientY, cx: bigMap.cx, cz: bigMap.cz, moved: false }; cv.setPointerCapture(e.pointerId); };
    cv.onpointermove = (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.hypot(dx, dy) > 6) drag.moved = true;
      bigMap.cx = drag.cx - dx / bigMap.scale;
      bigMap.cz = drag.cz - dy / bigMap.scale;
      draw();
    };
    cv.onpointerup = (e) => {
      if (drag && !drag.moved) {
        const r = cv.getBoundingClientRect();
        const x = bigMap.cx + (e.clientX - r.left - r.width / 2) / bigMap.scale;
        const z = bigMap.cz + (e.clientY - r.top - r.height / 2) / bigMap.scale;
        const hit = travelPlaces().find((p) => Math.hypot(p.x - x, p.z - z) * bigMap.scale < 14);
        if (hit) fastTravel(hit);
        else {
          state.waypoint = { x, z };
          draw();
          toast('📍 Waypoint set.');
        }
      }
      drag = null;
    };
    const list = $('ftList');
    for (const p of travelPlaces()) {
      const b = document.createElement('button');
      b.className = 'item';
      b.style.width = '100%';
      b.style.border = '0';
      b.innerHTML = `<span>${p.name}</span><small>${Math.round(Math.hypot(p.x - player.x, p.z - player.z))} m</small>`;
      b.onclick = () => fastTravel(p);
      list.append(b);
    }
  } else if (phoneApp === 'gloves') {
    $('phTitle').textContent = '🛵 Gloves · courier';
    if (!state.courier) {
      body.innerHTML = '<h3>Deliver food in Rădăuți</h3><p class="note">Pick up orders at the restaurants (Restaurant Național, Orso Bruno, Mesopotamia…) and bring them to people\'s homes on your Kukirin. You get paid per delivery, plus tips when you are fast.</p><button class="btn" id="glJoin" style="width:100%">Become a Gloves courier</button>';
      $('glJoin').onclick = () => {
        state.courier = true;
        state.online = true;
        state.offerT = 0;
        player.bag.visible = true;
        SFX.chime();
        toast('🛵 Welcome to Gloves! Your orange bag is on your back.');
        renderPhone();
      };
      return;
    }
    const o = state.order;
    let html = `<div class="item"><div><b>${state.online ? '🟢 Online' : '⚪ Offline'}</b><small>${state.deliveries} deliveries · $${state.earned} earned</small></div><button class="btn ${state.online ? 'alt' : ''}" id="glOnline">${state.online ? 'Go offline' : 'Go online'}</button></div>`;
    if (o) {
      html += `<h3>Current order</h3><div class="item"><div><b>${o.food}</b><small>${o.stage === 'deliver' ? `Deliver to ${o.customer}, ${o.dest.addr}` : `Pick up at ${o.rest.name}`}</small></div><b>$${o.pay}</b></div><button class="btn alt" id="glCancel" style="width:100%;margin-top:8px">Cancel order</button>`;
    } else if (state.online) {
      html += '<h3>New orders</h3>';
      if (!state.offers.length) html += '<p class="note">Waiting for orders…</p>';
      state.offers.forEach((of, i) => {
        html += `<div class="item"><div><b>${of.rest.name}</b><small>${of.food} · to ${of.dest.addr} · ${(of.dist / 1000).toFixed(1)} km · ${Math.round(Math.hypot(of.rest.x - player.x, of.rest.z - player.z))} m to pick up</small></div><button class="btn" data-offer="${i}">$${of.pay}</button></div>`;
      });
    }
    body.innerHTML = html;
    $('glOnline').onclick = () => {
      state.online = !state.online;
      state.offerT = 0;
      renderPhone();
    };
    if ($('glCancel')) $('glCancel').onclick = () => { state.order = null; renderPhone(); };
    body.querySelectorAll('[data-offer]').forEach((b) => { b.onclick = () => acceptOffer(Number(b.dataset.offer)); });
  } else if (phoneApp === 'missions') {
    $('phTitle').textContent = '📋 Missions';
    body.innerHTML = MISSIONS.map((m, i) => `<div class="item"><div><b>${i < state.mission ? '✅' : i === state.mission ? '▶' : '·'} ${m.name}</b><small>${m.obj}</small></div><b>$${m.reward}</b></div>`).join('') +
      (state.mission >= MISSIONS.length ? '<p class="note">All done! Keep exploring and delivering.</p>' : '');
  }
}

/* ====================================================================
   Sound (generated in the browser): steps, birds, crickets, bells, pets,
   the scooter, shop doors, the crowd in the squares and soft music
   ==================================================================== */
let actx = null;
let master = null;
let sfxBus = null;
let musicBus = null;
let motor = null;
let murmur = null;
let noiseBuf = null;
let muted = loadPref('muted', '0') === '1';
let musicOn = loadPref('music', '1') === '1';
function ensureAudio() {
  if (actx) {
    if (actx.state === 'suspended') actx.resume();
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  actx = new AC();
  master = actx.createGain();
  master.gain.value = muted ? 0 : 0.8;
  master.connect(actx.destination);
  sfxBus = actx.createGain();
  sfxBus.connect(master);
  musicBus = actx.createGain();
  musicBus.gain.value = 0;
  musicBus.connect(master);
  noiseBuf = actx.createBuffer(1, actx.sampleRate * 2, actx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // the scooter's electric motor
  const o = actx.createOscillator();
  o.type = 'sawtooth';
  const f = actx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 900;
  const g = actx.createGain();
  g.gain.value = 0;
  o.connect(f).connect(g).connect(sfxBus);
  o.start();
  motor = { o, g };
  // soft wind
  loopNoise(380, 'lowpass', 0.03);
  // the crowd in the squares: voices blurred together
  murmur = loopNoise(520, 'bandpass', 0, 0.7);
}
function loopNoise(freq, type, vol, q = 1) {
  const n = actx.createBufferSource();
  n.buffer = noiseBuf;
  n.loop = true;
  const f = actx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = actx.createGain();
  g.gain.value = vol;
  n.connect(f).connect(g).connect(sfxBus);
  n.start();
  return g;
}
// volume and stereo position of a sound at (x, z), heard from the player
function where(x, z, range = 60) {
  const lx = state.started ? player.x : camera.position.x;
  const lz = state.started ? player.z : camera.position.z;
  const dx = x - lx, dz = z - lz;
  const d = Math.hypot(dx, dz);
  const v = clamp(1 - d / range, 0, 1);
  const right = dx * Math.cos(camYaw) - dz * Math.sin(camYaw);
  return { v: v * v, pan: clamp(right / Math.max(d, 1), -1, 1) * 0.8 };
}
function out(sp, bus = sfxBus) {
  if (!sp || !actx.createStereoPanner) return bus;
  const p = actx.createStereoPanner();
  p.pan.value = sp.pan;
  p.connect(bus);
  return p;
}
function tone(f0, f1, dur, vol = 0.2, type = 'sine', at = 0, sp = null, bus = sfxBus, attack = 0.005) {
  if (!actx) return;
  if (sp) vol *= sp.v;
  if (vol < 0.0008) return;
  const t = actx.currentTime + at;
  const o = actx.createOscillator();
  const g = actx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out(sp, bus));
  o.start(t);
  o.stop(t + dur + 0.05);
}
function noise(dur, vol, freq, q = 1, type = 'bandpass', at = 0, sp = null) {
  if (!actx) return;
  if (sp) vol *= sp.v;
  if (vol < 0.0008) return;
  const t = actx.currentTime + at;
  const s = actx.createBufferSource();
  s.buffer = noiseBuf;
  const f = actx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = actx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(out(sp));
  s.start(t, Math.random() * 1.5);
  s.stop(t + dur + 0.05);
}
const SFX = {
  click: () => tone(600, 400, 0.08, 0.12, 'triangle'),
  coin: () => { tone(988, 988, 0.1, 0.15, 'square'); tone(1319, 1319, 0.25, 0.12, 'square', 0.08); },
  chime: () => { tone(660, 660, 0.25, 0.14); tone(880, 880, 0.35, 0.12, 'sine', 0.12); },
  ping: () => tone(1200, 900, 0.18, 0.1),
  happy: () => { tone(520, 780, 0.15, 0.12); tone(780, 1040, 0.2, 0.1, 'sine', 0.12); },
  bump: () => tone(120, 60, 0.2, 0.25, 'square'),
  // a footstep: a sharp tap on asphalt and stone, a soft brush on grass
  step: (hard) => {
    if (hard) {
      noise(0.05, 0.09, 2400, 1.4, 'bandpass');
      noise(0.04, 0.05, 900, 1, 'lowpass', 0.01);
    } else {
      noise(0.09, 0.08, 650, 0.8, 'lowpass');
      noise(0.06, 0.03, 3000, 2, 'bandpass', 0.02);
    }
  },
  chirp: (sp) => {
    const base = rnd(2600, 3800);
    const n = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) tone(base, base * rnd(1.15, 1.5), 0.07, 0.05, 'sine', i * rnd(0.09, 0.14), sp);
  },
  cricket: (sp) => {
    for (let i = 0; i < 3; i++) tone(4700, 4600, 0.025, 0.035, 'triangle', i * 0.045, sp);
  },
  // one strike of a big church bell: a few partials that fade slowly
  bell: (sp, at) => {
    for (const [mul, v, dur] of [[0.5, 0.16, 4.5], [1, 0.22, 3.6], [1.19, 0.1, 2.6], [1.5, 0.09, 2.2], [2, 0.08, 1.8], [2.74, 0.05, 1.2]]) {
      tone(196 * mul, 196 * mul * 0.998, dur, v, 'sine', at, sp, sfxBus, 0.004);
    }
  },
  bark: (sp) => {
    for (let i = 0; i < 2; i++) {
      tone(470, 190, 0.16, 0.22, 'sawtooth', i * 0.24, sp);
      noise(0.05, 0.12, 1200, 0.8, 'bandpass', i * 0.24, sp);
    }
  },
  meow: (sp) => {
    tone(420, 760, 0.34, 0.14, 'sawtooth', 0, sp);
    tone(760, 430, 0.4, 0.12, 'sawtooth', 0.34, sp);
  },
  horn: () => {
    for (let i = 0; i < 2; i++) {
      tone(880, 880, 0.12, 0.12, 'square', i * 0.18);
      tone(1108, 1108, 0.12, 0.08, 'square', i * 0.18);
    }
  },
  scooterOn: () => { tone(660, 660, 0.08, 0.1, 'square'); tone(990, 990, 0.12, 0.1, 'square', 0.1); },
  scooterOff: () => { tone(990, 990, 0.08, 0.1, 'square'); tone(660, 660, 0.12, 0.1, 'square', 0.1); },
  door: () => {
    tone(1568, 1560, 0.9, 0.1, 'sine');
    tone(2093, 2085, 0.8, 0.07, 'sine', 0.18);
    tone(3136, 3130, 0.5, 0.03, 'sine', 0.18);
  },
  voice: (sp) => tone(rnd(160, 260), rnd(140, 300), rnd(0.12, 0.3), 0.03, 'sawtooth', 0, sp),
};

/* ---------- soft background music: a slow four-chord song, made of notes ---------- */
const MUSIC = {
  bpm: 74, beat: 0, next: 0,
  chords: [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 65]],   // Cmaj7, Am7, Fmaj7, G7
  melody: [76, 74, 72, 74, 76, 79, 76, 74, 72, 71, 72, 74, 72, 69, 67, 69],
};
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);
function scheduleMusic() {
  const target = !musicOn || muted ? 0 : state.started ? 0.07 : 0.14;
  musicBus.gain.setTargetAtTime(target, actx.currentTime, 0.8);
  if (target === 0 && musicBus.gain.value < 0.005) {
    MUSIC.next = 0;
    return;
  }
  const spb = 60 / MUSIC.bpm;
  if (MUSIC.next < actx.currentTime) MUSIC.next = actx.currentTime + 0.1;
  while (MUSIC.next < actx.currentTime + 0.3) {
    const b = MUSIC.beat;
    const chord = MUSIC.chords[Math.floor(b / 4) % 4];
    const at = MUSIC.next - actx.currentTime;
    if (b % 4 === 0) {
      // soft pad and bass at the start of every bar
      for (const n of chord) tone(midi(n), midi(n), spb * 4.2, 0.05, 'triangle', at, null, musicBus, 0.6);
      tone(midi(chord[0] - 24), midi(chord[0] - 24), spb * 3.6, 0.1, 'sine', at, null, musicBus, 0.05);
    }
    // a gentle arpeggio on every beat, and the melody every other beat
    tone(midi(chord[(b * 3) % 4] + 12), midi(chord[(b * 3) % 4] + 12), spb * 0.9, 0.035, 'sine', at, null, musicBus, 0.01);
    if (b % 2 === 0) {
      const m = MUSIC.melody[Math.floor(b / 2) % MUSIC.melody.length];
      tone(midi(m), midi(m), spb * 1.8, 0.04, 'triangle', at, null, musicBus, 0.03);
    }
    MUSIC.beat++;
    MUSIC.next += spb;
  }
}

/* ---------- the sounds of the town, every frame ---------- */
const amb = { birdT: 2, cricketT: 0.5, petT: 6, voiceT: 1, hour: -1, stepN: -1 };
function squares() {
  if (!amb.squares) {
    amb.squares = [];
    if (world.landmarks.cathedral) amb.squares.push(world.landmarks.cathedral.door);
    const pc = world.data.areas.find((a) => /Piața Centrală/.test(a.n));
    if (pc) {
      const [x, z] = centroid(pc.p);
      amb.squares.push({ x, z });
    }
  }
  return amb.squares;
}
function updateAudio(dt) {
  if (!actx) return;
  const now = actx.currentTime;
  scheduleMusic();
  const sp = player.riding ? Math.abs(player.speed) : 0;
  motor.o.frequency.setTargetAtTime(70 + sp * 32, now, 0.1);
  motor.g.gain.setTargetAtTime(state.started && player.riding ? 0.015 + sp * 0.004 : 0, now, 0.15);
  if (!state.started) {
    murmur.gain.setTargetAtTime(0, now, 0.5);
    return;
  }
  const day = 1 - state.night;
  // footsteps, two per walk cycle
  if (!player.riding && player.speed > 0.3) {
    const n = Math.floor(player.h.phase / Math.PI);
    if (n !== amb.stepN) {
      amb.stepN = n;
      SFX.step(onRoad(player.x, player.z));
    }
  }
  // birds by day, crickets at night
  amb.birdT -= dt;
  if (amb.birdT <= 0) {
    amb.birdT = rnd(1.5, 5);
    if (day > 0.5) {
      const a = rnd(0, TAU), d = rnd(8, 30);
      SFX.chirp(where(player.x + Math.cos(a) * d, player.z + Math.sin(a) * d, 45));
    }
  }
  amb.cricketT -= dt;
  if (amb.cricketT <= 0) {
    amb.cricketT = rnd(0.35, 0.9);
    if (state.night > 0.6) {
      const a = rnd(0, TAU), d = rnd(5, 20);
      SFX.cricket(where(player.x + Math.cos(a) * d, player.z + Math.sin(a) * d, 35));
    }
  }
  // the cathedral bells strike the hour (from 6 in the morning to 10 at night)
  const hour = Math.floor(state.tod);
  if (amb.hour >= 0 && hour !== amb.hour && hour >= 6 && hour <= 22 && world.landmarks.cathedral) {
    const c = world.landmarks.cathedral;
    const s = where(c.x, c.z, 1100);
    const strikes = hour % 12 || 12;
    for (let i = 0; i < strikes; i++) SFX.bell(s, i * 1.9);
  }
  amb.hour = hour;
  // June and Capi at the camp
  amb.petT -= dt;
  if (amb.petT <= 0) {
    amb.petT = rnd(7, 16);
    const p = pick(pets);
    if (p && Math.hypot(p.x - player.x, p.z - player.z) < 45) (p.kind === 'dog' ? SFX.bark : SFX.meow)(where(p.x, p.z, 45));
  }
  // the crowd murmur near Piața Unirii and Piața Centrală, by day
  let crowd = 0;
  for (const q of squares()) crowd = Math.max(crowd, clamp(1 - Math.hypot(q.x - player.x, q.z - player.z) / 90, 0, 1));
  crowd = crowd * crowd * (0.3 + 0.7 * day);
  murmur.gain.setTargetAtTime(0.11 * crowd, now, 0.6);
  amb.voiceT -= dt;
  if (amb.voiceT <= 0) {
    amb.voiceT = rnd(0.15, 0.6);
    if (crowd > 0.05) {
      const n = pick(npcs);
      if (n && n.x !== undefined) SFX.voice(where(n.x, n.z, 40));
    }
  }
}

/* ====================================================================
   Saving: on this device, and in the cloud with My Day
   ==================================================================== */
const SAVE_KEY = 'radauti.save';
function serializeGame() {
  return {
    v: 1, money: state.money, hunger: Math.round(state.hunger), day: state.day, tod: Math.round(state.tod * 100) / 100,
    x: Math.round(player.x * 10) / 10, z: Math.round(player.z * 10) / 10, yaw: Math.round(player.yaw * 100) / 100,
    mission: state.mission, petted: state.petted, visited: state.visited, courier: state.courier,
    deliveries: state.deliveries, earned: state.earned, savedAt: Date.now(),
  };
}
function applyGame(d) {
  const num = (v, def) => (typeof v === 'number' && Number.isFinite(v) ? v : def);
  state.money = Math.max(0, Math.floor(num(d.money, 1000)));
  state.hunger = clamp(num(d.hunger, 100), 0, 100);
  state.day = Math.max(1, Math.floor(num(d.day, 1)));
  state.tod = clamp(num(d.tod, 10), 0, 23.99);
  player.x = num(d.x, player.x);
  player.z = num(d.z, player.z);
  player.yaw = num(d.yaw, 0);
  state.mission = clamp(Math.floor(num(d.mission, 0)), 0, MISSIONS.length);
  state.petted = d.petted && typeof d.petted === 'object' ? { dog: !!d.petted.dog, cat: !!d.petted.cat } : {};
  state.visited = d.visited && typeof d.visited === 'object' ? { statue: !!d.visited.statue, bogdana: !!d.visited.bogdana } : {};
  state.courier = !!d.courier;
  state.deliveries = Math.max(0, Math.floor(num(d.deliveries, 0)));
  state.earned = Math.max(0, Math.floor(num(d.earned, 0)));
  state.online = state.courier;
  state.order = null;
  state.offers = [];
  player.bag.visible = state.courier;
  collideBuildings(player, 0.4);
}
function localSave() {
  try { return JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch (_) { return null; }
}
function saveLocal() {
  if (!state.started) return;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(serializeGame())); } catch (_) { /* storage unavailable */ }
}
const account = { user: null, saving: false, lastSaved: null, autoT: 0 };
function accountStatus(t) {
  $('acStatus').textContent = t;
}
function renderAccount() {
  const u = account.user;
  $('acSignIn').classList.toggle('hidden', !!u || !$('acSignUp').classList.contains('hidden'));
  $('acSignedIn').classList.toggle('hidden', !u);
  if (u) {
    $('acSignUp').classList.add('hidden');
    $('acUser').textContent = u.username;
    accountStatus(account.lastSaved ? `Saved at ${account.lastSaved.toLocaleTimeString()}` : state.started ? 'Signed in.' : 'Signed in. Start or continue a game to save it.');
  }
  $('mMyDaySub').textContent = u ? `Signed in as ${u.username}` : 'Sign in to keep your progress in the cloud';
}
function openAccount() {
  ensureAudio();
  closePhone();
  $('acSignUp').classList.add('hidden');
  renderAccount();
  $('account').classList.remove('hidden');
}
async function cloudSave(manual) {
  if (!account.user || account.saving || !state.started) return;
  account.saving = true;
  if (manual) accountStatus('Saving…');
  try {
    account.lastSaved = await MyDay.writeSave(serializeGame());
    if (manual) toast('☁ Progress saved with My Day.');
  } catch (e) {
    accountStatus(e.message);
    if (e.expired) {
      account.user = null;
      renderAccount();
    }
  } finally {
    account.saving = false;
    renderAccount();
  }
}
// after signing in: load the cloud save, or upload the current game
async function afterSignIn() {
  renderAccount();
  try {
    const save = await MyDay.loadSave();
    if (save) {
      try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (_) { /* storage unavailable */ }
      if (state.started) applyGame(save);
      toast('☁ Your progress was loaded from My Day.');
      refreshMenu();
    } else if (state.started) {
      await cloudSave(false);
    }
  } catch (e) {
    accountStatus(e.message);
  }
  renderAccount();
}
function setupAccount() {
  $('acClose').onclick = () => $('account').classList.add('hidden');
  $('toSignUp').onclick = () => { $('acSignIn').classList.add('hidden'); $('acSignUp').classList.remove('hidden'); };
  $('toSignIn').onclick = () => { $('acSignUp').classList.add('hidden'); $('acSignIn').classList.remove('hidden'); };
  $('signInForm').onsubmit = async (e) => {
    e.preventDefault();
    $('siErr').textContent = '';
    try {
      account.user = await MyDay.signIn($('siUser').value, $('siPass').value);
      $('siPass').value = '';
      await afterSignIn();
    } catch (err) {
      $('siErr').textContent = err.message;
    }
  };
  $('signUpForm').onsubmit = async (e) => {
    e.preventDefault();
    $('suErr').textContent = '';
    const name = MyDay.normalizeDisplayName($('suName').value);
    const username = MyDay.normalizeUsername($('suUser').value);
    const problem = MyDay.validateDisplayName(name) || MyDay.validate(username, $('suPass').value) ||
      ($('suPass').value !== $('suPass2').value ? 'The passwords do not match.' : '');
    if (problem) {
      $('suErr').textContent = problem;
      return;
    }
    try {
      account.user = await MyDay.signUp(username, $('suPass').value);
      await MyDay.createProfile(name);
      $('suPass').value = $('suPass2').value = '';
      await afterSignIn();
    } catch (err) {
      $('suErr').textContent = err.message;
    }
  };
  $('acSave').onclick = () => cloudSave(true);
  $('acOut').onclick = () => {
    MyDay.signOut();
    account.user = null;
    account.lastSaved = null;
    renderAccount();
  };
  if (MyDay.hasStoredSession()) {
    MyDay.restoreSession().then((u) => {
      account.user = u;
      if (u) afterSignIn();
    }).catch(() => renderAccount());
  }
  renderAccount();
}

/* ====================================================================
   Intro (Chaos Cat → Made with → intro.mp4) and main menu
   ==================================================================== */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function runIntro() {
  const intro = $('intro');
  intro.classList.remove('hidden');
  let skip = false;
  const onSkip = () => { skip = true; };
  intro.addEventListener('pointerdown', onSkip);
  window.addEventListener('keydown', onSkip);
  const wait = async (ms) => {
    const t0 = performance.now();
    while (!skip && performance.now() - t0 < ms) await sleep(50);
  };
  for (const [id, ms] of [['chaosCat', 3200], ['madeWith', 2600]]) {
    if (skip) break;
    $(id).classList.add('on');
    await wait(ms);
    $(id).classList.remove('on');
    await wait(600);
  }
  if (!skip) await playIntroVideo(() => skip);
  intro.removeEventListener('pointerdown', onSkip);
  window.removeEventListener('keydown', onSkip);
  intro.classList.add('hidden');
  $('introVideo').pause();
}
async function playIntroVideo(skipped) {
  let found = false;
  try {
    const r = await fetch('intro.mp4', { method: 'HEAD', cache: 'no-store' });
    found = r.ok;
  } catch (_) {
    found = false;
  }
  if (!found) return;   // no intro.mp4: skip it
  const v = $('introVideo');
  v.src = 'intro.mp4';
  v.classList.remove('hidden');
  try {
    await v.play();
  } catch (_) {
    v.muted = true;
    try { await v.play(); } catch (_) { return; }
  }
  await new Promise((res) => {
    v.onended = res;
    v.onerror = res;
    const iv = setInterval(() => { if (skipped()) { clearInterval(iv); res(); } }, 60);
  });
  v.classList.add('hidden');
}
function refreshMenu() {
  const s = localSave();
  $('mContinue').classList.toggle('hidden', !s);
  if (s) $('mContinueSub').textContent = `Day ${s.day} · $${s.money} · mission ${Math.min(MISSIONS.length, (s.mission || 0) + 1)}`;
  $('mNew').classList.toggle('primary', !s);
}
function showMenu() {
  saveLocal();
  state.started = false;
  refreshMenu();
  renderAccount();
  $('menu').classList.remove('hidden');
  $('menuFoot').classList.remove('hidden');
  $('game').classList.add('hidden');
  closePhone();
  for (const id of ['shop', 'chat', 'account', 'settings']) $(id).classList.add('hidden');
}
function startGame(save) {
  ensureAudio();
  // you start in Piața Unirii, a short walk from the cathedral
  const c = world.landmarks.cathedral ? world.landmarks.cathedral.door : { x: 0, z: 30 };
  const v = nearestVertex(c.x + 30, c.z + 30, 4);
  const sp = v >= 0 ? world.graph.verts[v] : [c.x + 30, c.z + 30];
  player.x = sp[0];
  player.z = sp[1];
  player.yaw = Math.atan2(c.x - player.x, c.z - player.z);
  Object.assign(state, { money: 1000, hunger: 100, day: 1, tod: 10, mission: 0, petted: {}, visited: {}, courier: false, online: false, order: null, offers: [], deliveries: 0, earned: 0, waypoint: null });
  player.bag.visible = false;
  if (save) applyGame(save);
  player.riding = false;
  player.speed = 0;
  $('bScooter').classList.remove('on');
  $('speedo').classList.add('hidden');
  collideBuildings(player, 0.4);
  camYaw = player.yaw + Math.PI;
  camera.position.set(player.x - Math.sin(player.yaw) * 6, 4, player.z - Math.cos(player.yaw) * 6);
  for (const n of npcs) spawnNpc(n, false);
  state.started = true;
  $('menu').classList.add('hidden');
  $('menuFoot').classList.add('hidden');
  $('game').classList.remove('hidden');
  refreshHud(true);
  toast(save ? 'Welcome back to Rădăuți!' : 'Bun venit în Rădăuți! You have $1000 and a Kukirin. 🛴');
  saveLocal();
}

/* ====================================================================
   Input and buttons
   ==================================================================== */
const typing = () => ['INPUT', 'TEXTAREA'].includes(document.activeElement && document.activeElement.tagName);
function anyOverlay() {
  return ['phone', 'chat', 'shop', 'account', 'settings'].some((id) => !$(id).classList.contains('hidden'));
}
function setupInput() {
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') {
      if (!$('chat').classList.contains('hidden')) closeChat();
      else if (!$('shop').classList.contains('hidden')) $('shop').classList.add('hidden');
      else if (!$('phone').classList.contains('hidden')) closePhone();
      else if (!$('account').classList.contains('hidden')) $('account').classList.add('hidden');
      else if (!$('settings').classList.contains('hidden')) $('settings').classList.add('hidden');
      else if (state.started) showMenu();
      return;
    }
    if (typing()) return;
    if (!state.started) return;
    if (e.code === 'Tab') {
      e.preventDefault();
      if ($('phone').classList.contains('hidden')) openPhone();
      else closePhone();
      return;
    }
    if (anyOverlay()) return;
    keys.add(e.code);
    if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    if (e.code === 'KeyE') doAction();
    if (e.code === 'KeyF') toggleScooter();
    if (e.code === 'KeyH' && player.riding) SFX.horn();
    if (e.code === 'KeyM') openPhone('map');
    ensureAudio();
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => {
    ensureAudio();
    drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, id: e.pointerId, moved: false };
    try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) {
      if (e.pointerType === 'mouse') hover(e.clientX, e.clientY);
      return;
    }
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 8) drag.moved = true;
    if (!drag.moved) return;
    camYaw -= dx * 0.006;
    camPitch = clamp(camPitch + dy * 0.004, 0.05, 1.2);
    lastLook = T;
  });
  canvas.addEventListener('pointerup', (e) => {
    if (drag && !drag.moved) handleTap(e.clientX, e.clientY);
    drag = null;
  });
  // the on-screen arrows (phones), like in The Lemon Garden
  document.querySelectorAll('#dpad button[data-dir]').forEach((b) => {
    const d = b.dataset.dir;
    const on = (e) => { e.preventDefault(); ensureAudio(); dirs.add(d); b.classList.add('on'); };
    const off = () => { dirs.delete(d); b.classList.remove('on'); };
    b.addEventListener('pointerdown', on);
    b.addEventListener('pointerup', off);
    b.addEventListener('pointercancel', off);
    b.addEventListener('pointerleave', off);
  });
  canvas.addEventListener('wheel', (e) => { camDist = clamp(camDist + e.deltaY * 0.008, 3, 16); }, { passive: true });
  // touch stick (older page)
  const st = $('stick') || document.createElement('div');
  const knob = $('stickKnob') || document.createElement('i');
  const moveStick = (e) => {
    const r = st.getBoundingClientRect();
    let x = (e.clientX - r.left - r.width / 2) / (r.width / 2);
    let y = (e.clientY - r.top - r.height / 2) / (r.height / 2);
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    stick.x = x;
    stick.y = y;
    knob.style.transform = `translate(${x * 36}px, ${y * 36}px)`;
  };
  st.addEventListener('pointerdown', (e) => { ensureAudio(); stick.on = true; st.setPointerCapture(e.pointerId); moveStick(e); });
  st.addEventListener('pointermove', (e) => { if (stick.on) moveStick(e); });
  const endStick = () => { stick.on = false; stick.x = stick.y = 0; knob.style.transform = ''; };
  st.addEventListener('pointerup', endStick);
  st.addEventListener('pointercancel', endStick);
  $('tAct').onpointerdown = (e) => { e.preventDefault(); doAction(); };
  if ($('tHorn')) $('tHorn').onpointerdown = (e) => { e.preventDefault(); ensureAudio(); SFX.horn(); };
  $('tRun').onpointerdown = (e) => { e.preventDefault(); runBtn = true; };
  $('tRun').onpointerup = () => { runBtn = false; };
  $('tRun').onpointercancel = () => { runBtn = false; };
  $('prompt').onclick = doAction;
  $('bPhone').onclick = () => openPhone();
  $('bScooter').onclick = toggleScooter;
  $('bPause').onclick = showMenu;
  $('phHome').onclick = closePhone;
  $('phBack').onclick = () => { phoneApp = null; renderPhone(); };
  $('phone').addEventListener('click', (e) => { if (e.target === $('phone')) closePhone(); });
  document.querySelectorAll('#phApps .app').forEach((b) => {
    b.onclick = () => {
      SFX.click();
      const app = b.dataset.app;
      if (app === 'myday') return openAccount();
      if (app === 'settings') { closePhone(); $('settings').classList.remove('hidden'); return; }
      phoneApp = app;
      renderPhone();
    };
  });
  $('chatClose').onclick = closeChat;
  $('chatForm').onsubmit = sendChat;
  $('shopClose').onclick = () => $('shop').classList.add('hidden');
  $('setClose').onclick = () => $('settings').classList.add('hidden');
  $('setGfx').onclick = () => {
    gfx = gfx === 'high' ? 'low' : 'high';
    savePref('gfx', gfx);
    applyGfx();
  };
  $('setSound').textContent = muted ? 'Off' : 'On';
  $('setSound').onclick = () => {
    muted = !muted;
    savePref('muted', muted ? '1' : '0');
    if (master) master.gain.value = muted ? 0 : 0.8;
    $('setSound').textContent = muted ? 'Off' : 'On';
  };
  const mb = $('setMusic');
  if (mb) {
    mb.textContent = musicOn ? 'On' : 'Off';
    mb.onclick = () => {
      ensureAudio();
      musicOn = !musicOn;
      savePref('music', musicOn ? '1' : '0');
      mb.textContent = musicOn ? 'On' : 'Off';
    };
  }
  $('mContinue').onclick = () => startGame(localSave());
  $('mNew').onclick = () => {
    if (localSave() && !confirm('Start a new game? The progress saved on this device will be replaced.')) return;
    startGame(null);
  };
  $('mMyDay').onclick = openAccount;
  $('mSettings').onclick = () => $('settings').classList.remove('hidden');
  if (window.native && window.native.isApp) {
    $('mQuit').classList.remove('hidden');
    $('mQuit').onclick = () => { saveLocal(); window.native.quit(); };
  }
}
let toastTimer = 0;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

/* ====================================================================
   Main loop
   ==================================================================== */
let lastFrame = performance.now();
let saveT = 45;
let frameErrors = 0;
function frame(now) {
  try {
    step(now);
  } catch (e) {
    if (frameErrors++ < 3) console.error(e);
  }
}
function step(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000 || 0.016);
  lastFrame = now;
  T += dt;
  if (state.started) {
    if (!anyOverlay()) updatePlayer(dt);
    else {
      player.speed *= 0.9;
      updatePlayerModel(dt);
    }
    state.hunger = Math.max(0, state.hunger - dt * (100 / (35 * 60)));
    updateCamera(dt);
    updateGloves(dt);
    updateMissions();
    action = anyOverlay() ? null : findAction();
    $('prompt').classList.toggle('hidden', !action);
    if (action) $('promptText').textContent = action.label;
    refreshHud(false);
    updateMinimap(dt);
    saveT -= dt;
    if (saveT <= 0) {
      saveT = 45;
      saveLocal();
    }
    account.autoT += dt;
    if (account.user && account.autoT > 120) {
      account.autoT = 0;
      cloudSave(false);
    }
  } else {
    // menu: the camera slowly circles the cathedral
    const c = world.landmarks.cathedral || { x: 0, z: 0 };
    const a = T * 0.05;
    camera.position.set(c.x + Math.cos(a) * 90, 38, c.z + Math.sin(a) * 90);
    camera.lookAt(c.x, 8, c.z);
    player.h.root.visible = false;
  }
  player.h.root.visible = state.started;
  updateNpcs(dt);
  updatePets(dt);
  updateSky(dt);
  updateAudio(dt);
  updateBeacon();
  for (const s of world.shops) {
    const d = Math.hypot(s.x - camera.position.x, s.z - camera.position.z);
    s.sprite.visible = d < 160;
    s.sprite.position.y = 3.2 + Math.sin(T * 2 + s.x) * 0.12;
  }
  renderer.render(scene, camera);
}

async function loadMap() {
  const res = await fetch('./data/radauti.json');
  if (!res.ok) throw new Error(`Could not load the map (${res.status}).`);
  return res.json();
}
async function init() {
  const introDone = runIntro();
  boot.stage('Loading the map of Rădăuți…');
  boot.progress(0.15);
  const data = await loadMap();
  boot.stage('Building the town…');
  boot.progress(0.45);
  await sleep(30);
  buildMaterials();
  buildWorld(data);
  boot.progress(0.75);
  boot.stage('Waking up the townsfolk…');
  await sleep(10);
  buildPlayer();
  await buildPets();
  buildNpcs();
  buildShops();
  buildBeacon();
  buildLights();
  buildMapPaths();
  setupPointerUi();
  setupInput();
  setupAccount();
  boot.progress(1);
  renderer.setAnimationLoop(frame);
  await introDone;
  $('loading').classList.add('hidden');
  showMenu();
  // hooks for testing; they do not change the game
  window.radautiDebug = { state, player, world, npcs, pets, startGame, missionEvent, makeOffer, acceptOffer, finishDelivery, doAction, findAction, serializeGame, applyGame, toggleScooter, keys, fastTravel, travelPlaces, frame };
}
init().catch((e) => boot.fail(e));
