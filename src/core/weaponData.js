/**
 * Pure weapon ballistics, recoil patterns, spread, and TTK data.
 * Follows fps-shooter skill specifications: scheduled clock firing,
 * disc spread, learnable recoil offsets, and range falloff bands.
 */

export const TARGET_HP = 100;

export const WEAPONS = {
  m4a1: {
    id: 'm4a1',
    name: 'M4A1 TACTICAL',
    slot: 'primary',
    category: 'ASSAULT RIFLE',
    fireMode: 'AUTO',
    rpm: 750,
    get fireRate() {
      return this.rpm / 60;
    },
    damage: 28,
    headMult: 2.25,
    limbMult: 0.78,
    falloffNear: 24,
    falloffFar: 58,
    falloffFloor: 0.58,
    magSize: 30,
    reserveMax: 150,
    reloadTime: 1.85,
    equipTime: 0.36,
    adsTime: 0.17,
    hipFov: 88,
    adsFov: 60,
    baseSpread: 0.0045,
    adsSpread: 0.0005,
    moveSpread: 0.015,
    spreadPerShot: 0.0028,
    maxSpread: 0.036,
    spreadRecover: 0.095,
    recoilRecover: 0.25,
    patternResetTime: 0.34,
    suppressed: false,
    moveSpeedMult: 0.96,
    adsSpeedMult: 0.65,
    opticType: 'holo',
    recoilPattern: [
      { p: 0.007, y: 0.0005 },
      { p: 0.009, y: -0.0015 },
      { p: 0.010, y: 0.002 },
      { p: 0.011, y: 0.003 },
      { p: 0.010, y: 0.003 },
      { p: 0.010, y: 0.001 },
      { p: 0.009, y: -0.003 },
      { p: 0.009, y: -0.004 },
      { p: 0.008, y: -0.003 },
      { p: 0.008, y: 0.003 },
    ],
    stats: { damage: 72, fireRate: 78, range: 76, mobility: 72 },
  },

  mp5sd: {
    id: 'mp5sd',
    name: 'MP5-SD SUPPRESSED',
    slot: 'primary',
    category: 'SMG // INTEGRALLY SUPPRESSED',
    fireMode: 'AUTO',
    rpm: 857,
    get fireRate() {
      return this.rpm / 60;
    },
    damage: 23,
    headMult: 2.1,
    limbMult: 0.82,
    falloffNear: 15,
    falloffFar: 38,
    falloffFloor: 0.48,
    magSize: 30,
    reserveMax: 150,
    reloadTime: 1.6,
    equipTime: 0.28,
    adsTime: 0.13,
    hipFov: 88,
    adsFov: 66,
    baseSpread: 0.0035,
    adsSpread: 0.0008,
    moveSpread: 0.0085,
    spreadPerShot: 0.0022,
    maxSpread: 0.028,
    spreadRecover: 0.12,
    recoilRecover: 0.28,
    patternResetTime: 0.30,
    suppressed: true,
    moveSpeedMult: 1.04,
    adsSpeedMult: 0.78,
    opticType: 'reflex',
    recoilPattern: [
      { p: 0.006, y: -0.001 },
      { p: 0.007, y: 0.0015 },
      { p: 0.008, y: 0.002 },
      { p: 0.008, y: -0.002 },
      { p: 0.008, y: -0.0025 },
      { p: 0.007, y: 0.0015 },
    ],
    stats: { damage: 58, fireRate: 92, range: 52, mobility: 94 },
  },

  mk14: {
    id: 'mk14',
    name: 'MK14 EBR MARKSMAN',
    slot: 'primary',
    category: 'DMR // 7.62 NATO',
    fireMode: 'SEMI',
    rpm: 340,
    get fireRate() {
      return this.rpm / 60;
    },
    damage: 54,
    headMult: 2.15,
    limbMult: 0.78,
    falloffNear: 36,
    falloffFar: 78,
    falloffFloor: 0.78,
    magSize: 14,
    reserveMax: 70,
    reloadTime: 2.15,
    equipTime: 0.44,
    adsTime: 0.23,
    hipFov: 88,
    adsFov: 44,
    baseSpread: 0.014,
    adsSpread: 0.0001,
    moveSpread: 0.025,
    spreadPerShot: 0.009,
    maxSpread: 0.055,
    spreadRecover: 0.085,
    recoilRecover: 0.16,
    patternResetTime: 0.45,
    suppressed: false,
    moveSpeedMult: 0.90,
    adsSpeedMult: 0.54,
    opticType: 'acog',
    recoilPattern: [
      { p: 0.032, y: 0.002 },
      { p: 0.036, y: -0.004 },
      { p: 0.038, y: 0.005 },
      { p: 0.040, y: -0.003 },
    ],
    stats: { damage: 94, fireRate: 44, range: 96, mobility: 58 },
  },

  ax50: {
    id: 'ax50',
    name: 'AX-50 .50 SNIPER',
    slot: 'primary',
    category: 'BOLT SNIPER // .50 BMG',
    fireMode: 'BOLT',
    rpm: 54,
    get fireRate() {
      return this.rpm / 60;
    },
    damage: 112,
    headMult: 2.5,
    limbMult: 0.74,
    falloffNear: 55,
    falloffFar: 110,
    falloffFloor: 0.86,
    magSize: 5,
    reserveMax: 30,
    reloadTime: 2.55,
    equipTime: 0.52,
    adsTime: 0.27,
    hipFov: 88,
    adsFov: 28,
    baseSpread: 0.024,
    adsSpread: 0.00005,
    moveSpread: 0.038,
    spreadPerShot: 0.015,
    maxSpread: 0.07,
    spreadRecover: 0.08,
    recoilRecover: 0.14,
    patternResetTime: 0.9,
    suppressed: false,
    moveSpeedMult: 0.86,
    adsSpeedMult: 0.48,
    opticType: 'sniper',
    recoilPattern: [
      { p: 0.058, y: 0.002 },
      { p: 0.062, y: -0.003 },
    ],
    stats: { damage: 100, fireRate: 24, range: 100, mobility: 48 },
  },

  x16: {
    id: 'x16',
    name: 'X16 TACTICAL .45',
    slot: 'secondary',
    category: 'SIDEARM',
    fireMode: 'SEMI',
    rpm: 420,
    get fireRate() {
      return this.rpm / 60;
    },
    damage: 30,
    headMult: 2.0,
    limbMult: 0.8,
    falloffNear: 14,
    falloffFar: 34,
    falloffFloor: 0.52,
    magSize: 15,
    reserveMax: 60,
    reloadTime: 1.35,
    equipTime: 0.2,
    adsTime: 0.11,
    hipFov: 88,
    adsFov: 70,
    baseSpread: 0.004,
    adsSpread: 0.0006,
    moveSpread: 0.009,
    spreadPerShot: 0.0045,
    maxSpread: 0.032,
    spreadRecover: 0.13,
    recoilRecover: 0.24,
    patternResetTime: 0.3,
    suppressed: false,
    moveSpeedMult: 1.06,
    adsSpeedMult: 0.85,
    opticType: 'irons',
    recoilPattern: [
      { p: 0.016, y: 0.001 },
      { p: 0.018, y: -0.002 },
      { p: 0.019, y: 0.003 },
    ],
    stats: { damage: 64, fireRate: 58, range: 44, mobility: 98 },
  },
};

export function falloffMultiplier(weapon, distance) {
  if (distance <= weapon.falloffNear) return 1.0;
  if (distance >= weapon.falloffFar) return weapon.falloffFloor;
  const t = (distance - weapon.falloffNear) / (weapon.falloffFar - weapon.falloffNear);
  return 1.0 + (weapon.falloffFloor - 1.0) * t;
}

export function computeShotDamage(weapon, distance, zone = 'body') {
  const mult = zone === 'head' ? weapon.headMult : zone === 'limb' ? weapon.limbMult : 1.0;
  return weapon.damage * mult * falloffMultiplier(weapon, distance);
}

export function computeTTK(hp, dmgPerShot, rate) {
  const shots = Math.ceil(hp / dmgPerShot);
  return { shots, ttk: (shots - 1) / rate };
}

export function generateTTKTable(hpValues = [100, 150], distance = 15) {
  const rows = [];
  for (const w of Object.values(WEAPONS)) {
    for (const hp of hpValues) {
      for (const zone of ['head', 'body', 'limb']) {
        const dmg = computeShotDamage(w, distance, zone);
        const { shots, ttk } = computeTTK(hp, dmg, w.fireRate);
        rows.push({
          weapon: w.id,
          hp,
          zone,
          damagePerShot: Math.round(dmg * 10) / 10,
          shots,
          ttkSeconds: Math.round(ttk * 1000) / 1000,
        });
      }
    }
  }
  return rows;
}

/**
 * Uniform disc spread around a direction angle (returns { yaw, pitch } offsets in radians).
 */
export function sampleDiscSpread(spreadRad, rng = Math.random) {
  if (spreadRad <= 0) return { yaw: 0, pitch: 0 };
  const r = spreadRad * Math.sqrt(rng());
  const theta = rng() * Math.PI * 2;
  return { yaw: r * Math.cos(theta), pitch: r * Math.sin(theta) };
}

/**
 * Scales look sensitivity proportionally to FOV change during ADS so crosshair
 * travels the same screen pixels per mouse count near screen center.
 */
export function computeAdsSensitivityScale(hipFovDeg, adsFovDeg) {
  const degToRad = Math.PI / 180;
  return Math.tan((adsFovDeg * degToRad) / 2) / Math.tan((hipFovDeg * degToRad) / 2);
}
