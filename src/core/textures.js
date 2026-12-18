import * as THREE from 'three';

/**
 * Deterministic PRNG for procedural PBR texture generation.
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeNoise2D(seed, grid = 32) {
  const rand = mulberry32(seed);
  const vals = new Float32Array(grid * grid);
  for (let i = 0; i < vals.length; i++) vals[i] = rand();
  return (x, y) => {
    const gx = ((x % grid) + grid) % grid;
    const gy = ((y % grid) + grid) % grid;
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const x1 = (x0 + 1) % grid;
    const y1 = (y0 + 1) % grid;
    const sx = gx - x0;
    const sy = gy - y0;
    const ux = sx * sx * (3 - 2 * sx);
    const uy = sy * sy * (3 - 2 * sy);
    const v00 = vals[y0 * grid + x0];
    const v10 = vals[y0 * grid + x1];
    const v01 = vals[y1 * grid + x0];
    const v11 = vals[y1 * grid + x1];
    const a = v00 + (v10 - v00) * ux;
    const b = v01 + (v11 - v01) * ux;
    return a + (b - a) * uy;
  };
}

function fbm(noise, u, v, scale = 8, octaves = 4) {
  let amp = 0.5;
  let freq = scale;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise(u * freq, v * freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2.0;
  }
  return sum / norm;
}

/**
 * Generates an albedo + normal + roughness CanvasTexture triple from height & color callbacks.
 */
function buildPBRTextures(size, repeatX, repeatY, heightFn, colorFn, roughFn, normalStrength = 2.4) {
  const heights = new Float32Array(size * size);
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d');
  const aImg = aCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const h = heightFn(u, v);
      heights[idx] = h;
      const [r, g, b] = colorFn(u, v, h);
      const p = idx * 4;
      aImg.data[p] = Math.max(0, Math.min(255, r));
      aImg.data[p + 1] = Math.max(0, Math.min(255, g));
      aImg.data[p + 2] = Math.max(0, Math.min(255, b));
      aImg.data[p + 3] = 255;

      const rough = Math.max(0, Math.min(255, roughFn(u, v, h) * 255));
      rImg.data[p] = rough;
      rImg.data[p + 1] = rough;
      rImg.data[p + 2] = rough;
      rImg.data[p + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Sobel normal map from tileable heightfield
  const normCanvas = document.createElement('canvas');
  normCanvas.width = normCanvas.height = size;
  const nCtx = normCanvas.getContext('2d');
  const nImg = nCtx.createImageData(size, size);

  const sampleH = (x, y) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heights[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = sampleH(x - 1, y - 1);
      const t = sampleH(x, y - 1);
      const tr = sampleH(x + 1, y - 1);
      const l = sampleH(x - 1, y);
      const r = sampleH(x + 1, y);
      const bl = sampleH(x - 1, y + 1);
      const b = sampleH(x, y + 1);
      const br = sampleH(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * normalStrength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * normalStrength;
      let nx = -dx;
      let ny = -dy;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;

      const p = (y * size + x) * 4;
      nImg.data[p] = ((nx * 0.5 + 0.5) * 255) | 0;
      nImg.data[p + 1] = ((ny * 0.5 + 0.5) * 255) | 0;
      nImg.data[p + 2] = ((nz * 0.5 + 0.5) * 255) | 0;
      nImg.data[p + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);

  const wrap = (tex, srgb) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = 8;
    if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    map: wrap(new THREE.CanvasTexture(albedoCanvas), true),
    normalMap: wrap(new THREE.CanvasTexture(normCanvas), false),
    roughnessMap: wrap(new THREE.CanvasTexture(roughCanvas), false),
  };
}

/**
 * Creates the full tactical PBR material library for Sector-7 Compound and weapons.
 */
export function createMaterialLibrary() {
  const n1 = makeNoise2D(101, 32);
  const n2 = makeNoise2D(202, 32);
  const n3 = makeNoise2D(303, 32);
  const n4 = makeNoise2D(404, 32);

  // 1. Poured concrete wall panels with formwork seams and tie holes (256px tiled)
  const concreteTex = buildPBRTextures(
    256,
    1,
    1,
    (u, v) => {
      const base = fbm(n1, u, v, 8, 4);
      const fine = fbm(n2, u, v, 24, 3);
      const seamX = Math.abs(((u * 2) % 1) - 0.5) > 0.485 ? -0.18 : 0;
      const seamY = Math.abs(((v * 2) % 1) - 0.5) > 0.485 ? -0.18 : 0;
      // Formwork tie holes
      const lx = ((u * 2) % 1) - 0.5;
      const ly = ((v * 2) % 1) - 0.5;
      const hole = (Math.hypot(Math.abs(lx) - 0.34, Math.abs(ly) - 0.32) < 0.028) ? -0.35 : 0;
      return Math.max(0, Math.min(1, 0.55 + (base - 0.5) * 0.25 + (fine - 0.5) * 0.14 + seamX + seamY + hole));
    },
    (u, v, h) => {
      const grime = fbm(n3, u, v * 0.35, 6, 3);
      const vLeak = Math.max(0, 1 - v * 1.4) * grime * 26;
      const base = 112 + (h - 0.5) * 42 - vLeak;
      return [base + 4, base + 2, base - 3];
    },
    (u, v, h) => {
      const patch = fbm(n2, u, v, 5, 3);
      return 0.72 + (1 - h) * 0.18 - patch * 0.14;
    },
    2.6
  );

  // 2. Weathered industrial brick (256px tiled)
  const brickTex = buildPBRTextures(
    256,
    1,
    1,
    (u, v) => {
      const rows = 8;
      const cols = 4;
      const ry = v * rows;
      const row = Math.floor(ry);
      const fy = ry - row;
      const rx = u * cols + (row % 2) * 0.5;
      const col = Math.floor(rx);
      const fx = rx - col;
      const mortar = fy < 0.13 || fy > 0.96 || fx < 0.06 || fx > 0.96;
      const grain = fbm(n2, u, v, 18, 3);
      const brickJitter = n1(col * 3.1, row * 5.7) * 0.16;
      return mortar ? 0.18 + grain * 0.1 : 0.68 + grain * 0.22 + brickJitter;
    },
    (u, v, h) => {
      const rows = 8;
      const cols = 4;
      const ry = v * rows;
      const row = Math.floor(ry);
      const fy = ry - row;
      const rx = u * cols + (row % 2) * 0.5;
      const col = Math.floor(rx);
      const fx = rx - col;
      const mortar = fy < 0.13 || fy > 0.96 || fx < 0.06 || fx > 0.96;
      if (mortar) {
        const m = 115 + h * 40;
        return [m, m - 3, m - 8];
      }
      const tint = n1(col * 4.3, row * 7.1);
      const soot = fbm(n3, u, v * 0.5, 5, 3) * 28;
      const r = 118 + tint * 36 + (h - 0.6) * 35 - soot;
      const g = 62 + tint * 20 + (h - 0.6) * 22 - soot * 0.7;
      const b = 46 + tint * 14 + (h - 0.6) * 18 - soot * 0.6;
      return [r, g, b];
    },
    (u, v, h) => 0.85 - (h - 0.5) * 0.15,
    3.0
  );

  // 3. Cracked asphalt with subtle damp specular variation (256px tiled)
  const asphaltTex = buildPBRTextures(
    256,
    1,
    1,
    (u, v) => {
      const grit = fbm(n4, u, v, 28, 4);
      const crackField = Math.abs(fbm(n1, u, v, 6, 4) - 0.5);
      const crack = crackField < 0.018 ? -0.32 : 0;
      return Math.max(0, Math.min(1, 0.52 + (grit - 0.5) * 0.36 + crack));
    },
    (u, v, h) => {
      const wear = fbm(n2, u, v, 5, 3);
      const base = 46 + (h - 0.5) * 28 + wear * 14;
      return [base + 2, base + 1, base];
    },
    (u, v, h) => {
      // Damp oil/water patches lower roughness so grazing sunlight glints realistically
      const puddle = fbm(n3, u, v, 3, 3);
      return puddle > 0.64 ? 0.24 : 0.78 + (1 - h) * 0.15;
    },
    2.2
  );

  // 4. Corrugated shipping container steel (olive drab & navy)
  const makeCorrugated = (rgb) =>
    buildPBRTextures(
      256,
      1,
      1,
      (u, v) => {
        const rib = Math.sin(u * Math.PI * 2 * 12) * 0.32 + 0.5;
        const rust = fbm(n3, u, v, 10, 3);
        const dent = fbm(n1, u, v, 4, 2) * 0.12;
        return Math.max(0, Math.min(1, rib + (rust - 0.5) * 0.12 + dent));
      },
      (u, v, h) => {
        const rust = fbm(n2, u, v, 8, 4);
        const edgeWear = v < 0.06 || v > 0.94 ? 0.35 : 0;
        const isRust = rust > 0.67 ? (rust - 0.67) * 2.5 : edgeWear;
        const shade = 0.74 + h * 0.42;
        const r = rgb[0] * shade * (1 - isRust) + 115 * isRust;
        const g = rgb[1] * shade * (1 - isRust) + 58 * isRust;
        const b = rgb[2] * shade * (1 - isRust) + 34 * isRust;
        return [r, g, b];
      },
      (u, v) => {
        const rust = fbm(n2, u, v, 8, 4);
        return rust > 0.67 ? 0.85 : 0.42;
      },
      3.4
    );

  const containerOliveTex = makeCorrugated([68, 79, 58]);
  const containerNavyTex = makeCorrugated([48, 63, 79]);
  const containerRustTex = makeCorrugated([106, 52, 39]);
  const containerTanTex = makeCorrugated([152, 132, 98]);

  // 4b. Sun-baked sandstone & desert limestone masonry (for Al-Qadim Outpost)
  const sandstoneTex = buildPBRTextures(
    256,
    1,
    1,
    (u, v) => {
      const rows = 7;
      const ry = v * rows;
      const row = Math.floor(ry);
      const fy = ry - row;
      const cols = 3;
      const rx = u * cols + (row % 2) * 0.5;
      const col = Math.floor(rx);
      const fx = rx - col;
      const seam = fy < 0.08 || fy > 0.96 || fx < 0.04 || fx > 0.96;
      const erode = fbm(n3, u, v, 10, 4);
      const stoneVar = n1(col * 3.7, row * 5.1) * 0.14;
      return seam ? 0.2 : Math.max(0.25, Math.min(0.95, 0.58 + (erode - 0.5) * 0.34 + stoneVar));
    },
    (u, v, h) => {
      const patch = fbm(n2, u, v * 0.6, 5, 3) * 24;
      const r = 192 + (h - 0.5) * 44 - patch;
      const g = 160 + (h - 0.5) * 38 - patch * 0.85;
      const b = 114 + (h - 0.5) * 28 - patch * 0.6;
      return [r, g, b];
    },
    (u, v, h) => 0.86 - (h - 0.5) * 0.12,
    2.8
  );

  // 4c. Wind-rippled desert sand & packed dirt gravel
  const desertSandTex = buildPBRTextures(
    256,
    1,
    1,
    (u, v) => {
      const ripple = Math.sin((u * 14 + fbm(n1, u, v, 3, 2) * 0.8) * Math.PI * 2) * 0.18;
      const pebbles = fbm(n4, u, v, 24, 4);
      return Math.max(0, Math.min(1, 0.5 + ripple + (pebbles - 0.5) * 0.28));
    },
    (u, v, h) => {
      const dune = fbm(n2, u, v, 4, 3) * 22;
      return [196 + (h - 0.5) * 36 - dune, 162 + (h - 0.5) * 30 - dune * 0.85, 112 + (h - 0.5) * 22 - dune * 0.7];
    },
    () => 0.91,
    2.1
  );

  // 4d. Wet monsoon port concrete tarmac (slick rainwater puddles)
  const wetPortTex = buildPBRTextures(
    256,
    1,
    1,
    (u, v) => {
      const slabU = (u * 3) % 1;
      const slabV = (v * 3) % 1;
      const seam = slabU < 0.025 || slabV < 0.025 ? -0.35 : 0;
      return Math.max(0, Math.min(1, 0.52 + (fbm(n4, u, v, 18, 3) - 0.5) * 0.25 + seam));
    },
    (u, v, h) => {
      const base = 60 + (h - 0.5) * 24 + fbm(n1, u, v, 5, 3) * 14;
      return [base - 3, base + 1, base + 6];
    },
    (u, v) => {
      const puddle = fbm(n3, u, v, 3, 3);
      return puddle > 0.54 ? 0.14 : 0.72;
    },
    2.4
  );

  // 5. Brushed dark structural steel / catwalk grate (subtle low-contrast industrial finish)
  const steelTex = buildPBRTextures(
    256,
    1,
    1,
    (u, v) => {
      const gx = Math.abs(Math.sin(u * Math.PI * 10));
      const gy = Math.abs(Math.sin(v * Math.PI * 10));
      const diamond = Math.min(gx, gy) > 0.9 ? 0.62 : 0.48;
      return diamond + (fbm(n4, u, v, 14, 2) - 0.5) * 0.1;
    },
    (u, v, h) => {
      const g = 46 + h * 18;
      return [g, g + 3, g + 6];
    },
    (u, v, h) => 0.46 + (1 - h) * 0.2,
    1.5
  );

  // 6. Stenciled military wooden crate planks
  const woodTex = buildPBRTextures(
    256,
    1,
    1,
    (u, v) => {
      const plank = (v * 5) % 1;
      const seam = plank < 0.06 || plank > 0.94 ? -0.3 : 0;
      const grain = fbm(n1, u * 0.25, v * 3.0, 14, 3);
      return Math.max(0, Math.min(1, 0.55 + (grain - 0.5) * 0.25 + seam));
    },
    (u, v, h) => {
      const plankIdx = Math.floor(v * 5);
      const tint = (n2(plankIdx * 2.1, 1.5) - 0.5) * 22;
      const border = u < 0.08 || u > 0.92 || v < 0.08 || v > 0.92;
      const mult = border ? 0.78 : 1.0;
      return [(122 + tint + (h - 0.5) * 30) * mult, (94 + tint * 0.8 + (h - 0.5) * 24) * mult, (58 + tint * 0.5 + (h - 0.5) * 16) * mult];
    },
    () => 0.82,
    2.3
  );

  // 7. Sandbag woven burlap
  const sandbagTex = buildPBRTextures(
    256,
    1,
    1,
    (u, v) => {
      const weave = Math.sin(u * Math.PI * 36) * Math.sin(v * Math.PI * 36) * 0.16;
      const bagRow = Math.sin(v * Math.PI * 6) * 0.18;
      return 0.5 + weave + bagRow;
    },
    (u, v, h) => {
      const dirt = fbm(n3, u, v, 8, 3) * 22;
      return [138 + (h - 0.5) * 32 - dirt, 121 + (h - 0.5) * 28 - dirt, 88 + (h - 0.5) * 22 - dirt];
    },
    () => 0.92,
    2.1
  );

  // 8. Hazard caution stripe canvas texture
  const hazardCanvas = document.createElement('canvas');
  hazardCanvas.width = hazardCanvas.height = 128;
  const hz = hazardCanvas.getContext('2d');
  hz.fillStyle = '#c8951c';
  hz.fillRect(0, 0, 128, 128);
  hz.fillStyle = '#1b1d21';
  for (let i = -128; i < 256; i += 32) {
    hz.beginPath();
    hz.moveTo(i, 0);
    hz.lineTo(i + 16, 0);
    hz.lineTo(i - 112, 128);
    hz.lineTo(i - 128, 128);
    hz.closePath();
    hz.fill();
  }
  const hazardMap = new THREE.CanvasTexture(hazardCanvas);
  hazardMap.wrapS = hazardMap.wrapT = THREE.RepeatWrapping;
  hazardMap.colorSpace = THREE.SRGBColorSpace;

  // 9. Chain-link alpha cutout texture
  const fenceCanvas = document.createElement('canvas');
  fenceCanvas.width = fenceCanvas.height = 128;
  const fc = fenceCanvas.getContext('2d');
  fc.clearRect(0, 0, 128, 128);
  fc.strokeStyle = '#9aa4ad';
  fc.lineWidth = 4;
  for (let i = -128; i < 256; i += 16) {
    fc.beginPath();
    fc.moveTo(i, 0);
    fc.lineTo(i + 128, 128);
    fc.stroke();
    fc.beginPath();
    fc.moveTo(i + 128, 0);
    fc.lineTo(i, 128);
    fc.stroke();
  }
  const fenceMap = new THREE.CanvasTexture(fenceCanvas);
  fenceMap.wrapS = fenceMap.wrapT = THREE.RepeatWrapping;
  fenceMap.repeat.set(6, 2.5);
  fenceMap.colorSpace = THREE.SRGBColorSpace;

  // 10. Bullet crater decal texture
  const decalCanvas = document.createElement('canvas');
  decalCanvas.width = decalCanvas.height = 64;
  const dc = decalCanvas.getContext('2d');
  const grad = dc.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(10,10,12,0.95)');
  grad.addColorStop(0.28, 'rgba(26,24,22,0.8)');
  grad.addColorStop(0.65, 'rgba(55,50,45,0.28)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  dc.fillStyle = grad;
  dc.fillRect(0, 0, 64, 64);
  const decalTex = new THREE.CanvasTexture(decalCanvas);
  decalTex.colorSpace = THREE.SRGBColorSpace;

  // 11. Distant skyscraper lit-window skyline texture
  const skyBuildCanvas = document.createElement('canvas');
  skyBuildCanvas.width = 128;
  skyBuildCanvas.height = 256;
  const sb = skyBuildCanvas.getContext('2d');
  sb.fillStyle = '#1b2028';
  sb.fillRect(0, 0, 128, 256);
  const randSky = mulberry32(909);
  for (let y = 12; y < 244; y += 12) {
    for (let x = 8; x < 120; x += 14) {
      const lit = randSky();
      if (lit > 0.66) {
        sb.fillStyle = lit > 0.9 ? 'rgba(255, 194, 110, 0.72)' : 'rgba(170, 210, 235, 0.35)';
        sb.fillRect(x, y, 8, 6);
      }
    }
  }
  const skylineMap = new THREE.CanvasTexture(skyBuildCanvas);
  skylineMap.colorSpace = THREE.SRGBColorSpace;
  skylineMap.wrapS = skylineMap.wrapT = THREE.RepeatWrapping;

  // 12. Tactical BDU multicam pattern for 3D soldier
  const camoCanvas = document.createElement('canvas');
  camoCanvas.width = camoCanvas.height = 128;
  const cm = camoCanvas.getContext('2d');
  cm.fillStyle = '#383f33';
  cm.fillRect(0, 0, 128, 128);
  const randCamo = mulberry32(777);
  const camoCols = ['#272c23', '#4e5240', '#5b5241', '#21241e'];
  for (let i = 0; i < 95; i++) {
    cm.fillStyle = camoCols[i % camoCols.length];
    cm.fillRect(randCamo() * 116, randCamo() * 116, 8 + randCamo() * 18, 6 + randCamo() * 14);
  }
  const camoMap = new THREE.CanvasTexture(camoCanvas);
  camoMap.colorSpace = THREE.SRGBColorSpace;

  // 13. Soft volumetric lamp cone texture
  const coneCanvas = document.createElement('canvas');
  coneCanvas.width = 64;
  coneCanvas.height = 128;
  const cn = coneCanvas.getContext('2d');
  const cGrad = cn.createLinearGradient(0, 0, 0, 128);
  cGrad.addColorStop(0, 'rgba(255, 200, 125, 0.38)');
  cGrad.addColorStop(0.55, 'rgba(255, 190, 110, 0.12)');
  cGrad.addColorStop(1, 'rgba(255, 190, 110, 0)');
  cn.fillStyle = cGrad;
  cn.fillRect(0, 0, 64, 128);
  const lightConeTex = new THREE.CanvasTexture(coneCanvas);
  lightConeTex.colorSpace = THREE.SRGBColorSpace;

  // Helper to clone texture with custom UV repeat per wall/floor size
  const makeScaledMaterial = (texSet, repeatX, repeatY, opts = {}) => {
    const map = texSet.map.clone();
    map.repeat.set(repeatX, repeatY);
    map.needsUpdate = true;
    const normalMap = texSet.normalMap.clone();
    normalMap.repeat.set(repeatX, repeatY);
    normalMap.needsUpdate = true;
    const roughnessMap = texSet.roughnessMap.clone();
    roughnessMap.repeat.set(repeatX, repeatY);
    roughnessMap.needsUpdate = true;
    return new THREE.MeshStandardMaterial({
      map,
      normalMap,
      roughnessMap,
      roughness: opts.roughness ?? 1.0,
      metalness: opts.metalness ?? 0.0,
      color: opts.color ?? 0xffffff,
      ...opts.extra,
    });
  };

  return {
    concreteTex,
    brickTex,
    asphaltTex,
    containerOliveTex,
    containerNavyTex,
    containerRustTex,
    containerTanTex,
    sandstoneTex,
    desertSandTex,
    wetPortTex,
    steelTex,
    woodTex,
    sandbagTex,
    decalTex,
    skylineMap,
    camoMap,
    lightConeTex,
    makeScaledMaterial,
    concreteWall: makeScaledMaterial(concreteTex, 2, 1.5),
    concreteFloor: makeScaledMaterial(concreteTex, 4, 4, { color: 0x9aa0a3 }),
    brickWall: makeScaledMaterial(brickTex, 2.5, 1.5),
    asphaltFloor: makeScaledMaterial(asphaltTex, 14, 16),
    wetPortFloor: makeScaledMaterial(wetPortTex, 14, 14),
    sandstoneWall: makeScaledMaterial(sandstoneTex, 2.2, 1.4),
    desertFloor: makeScaledMaterial(desertSandTex, 14, 16),
    desertTerrainMat: makeScaledMaterial(desertSandTex, 24, 24),
    mountainRockMat: makeScaledMaterial(concreteTex, 18, 12, { color: 0x3b4047, roughness: 0.94 }),
    oceanWaterMat: new THREE.MeshStandardMaterial({ color: 0x162534, roughness: 0.14, metalness: 0.72 }),
    palmBarkMat: makeScaledMaterial(woodTex, 2, 4, { color: 0x6b533b, roughness: 0.92 }),
    palmFrondMat: new THREE.MeshStandardMaterial({ color: 0x456333, roughness: 0.72, side: THREE.DoubleSide }),
    containerOlive: makeScaledMaterial(containerOliveTex, 3, 1.5, { metalness: 0.42 }),
    containerNavy: makeScaledMaterial(containerNavyTex, 3, 1.5, { metalness: 0.42 }),
    containerRust: makeScaledMaterial(containerRustTex, 3, 1.5, { metalness: 0.45 }),
    containerTan: makeScaledMaterial(containerTanTex, 3, 1.5, { metalness: 0.35 }),
    rubberTireMat: new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.88, metalness: 0.05 }),
    vehOliveMat: new THREE.MeshStandardMaterial({ color: 0x474f3b, roughness: 0.56, metalness: 0.25 }),
    vehTanMat: new THREE.MeshStandardMaterial({ color: 0xa68e68, roughness: 0.62, metalness: 0.18 }),
    solarPanelMat: new THREE.MeshStandardMaterial({ color: 0x1a3052, roughness: 0.16, metalness: 0.78 }),
    steelDark: makeScaledMaterial(steelTex, 4, 4, { metalness: 0.62, roughness: 0.72 }),
    roofDeck: makeScaledMaterial(concreteTex, 5, 2, { color: 0x4b5158, metalness: 0.15, roughness: 0.85 }),
    steelBeam: new THREE.MeshStandardMaterial({ color: 0x2e343a, metalness: 0.82, roughness: 0.36 }),
    woodCrate: makeScaledMaterial(woodTex, 1, 1),
    sandbag: makeScaledMaterial(sandbagTex, 2, 1),
    hazard: new THREE.MeshStandardMaterial({ map: hazardMap, roughness: 0.55, metalness: 0.15 }),
    chainlink: new THREE.MeshStandardMaterial({
      map: fenceMap,
      alphaTest: 0.5,
      transparent: false,
      side: THREE.DoubleSide,
      metalness: 0.75,
      roughness: 0.38,
    }),
    gunMetal: new THREE.MeshStandardMaterial({ color: 0x16181c, metalness: 0.68, roughness: 0.48 }),
    gunPolymer: new THREE.MeshStandardMaterial({ color: 0x222529, metalness: 0.10, roughness: 0.78 }),
    gunFDE: new THREE.MeshStandardMaterial({ color: 0x6f6048, metalness: 0.18, roughness: 0.68 }),
    gunChrome: new THREE.MeshStandardMaterial({ color: 0x9da5ae, metalness: 0.94, roughness: 0.2 }),
    opticGlass: new THREE.MeshPhysicalMaterial({
      color: 0x88ccff,
      transparent: true,
      opacity: 0.28,
      roughness: 0.08,
      metalness: 0.1,
      clearcoat: 1.0,
    }),
    glassArmor: new THREE.MeshPhysicalMaterial({
      color: 0x70c6e8,
      transparent: true,
      opacity: 0.38,
      roughness: 0.1,
      metalness: 0.15,
      clearcoat: 1.0,
    }),
    lampEmissive: new THREE.MeshStandardMaterial({
      color: 0xfff0cc,
      emissive: 0xffc168,
      emissiveIntensity: 3.0,
      roughness: 0.2,
    }),
  };
}
