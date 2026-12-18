import * as THREE from 'three';

function makeReticleTexture(type) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);

  if (type === 'holo') {
    ctx.strokeStyle = 'rgba(255, 58, 42, 0.92)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(64, 64, 24, 0, Math.PI * 2);
    ctx.stroke();
    // 4 outer ticks
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      ctx.beginPath();
      ctx.moveTo(64 + dx * 20, 64 + dy * 20);
      ctx.lineTo(64 + dx * 32, 64 + dy * 32);
      ctx.stroke();
    }
    ctx.fillStyle = '#ff5438';
    ctx.beginPath();
    ctx.arc(64, 64, 4, 0, Math.PI * 2);
    ctx.fill();
  } else if (type === 'reflex') {
    ctx.fillStyle = '#38ff9c';
    ctx.shadowColor = '#38ff9c';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(64, 64, 5, 0, Math.PI * 2);
    ctx.fill();
  } else if (type === 'acog') {
    ctx.strokeStyle = 'rgba(20, 22, 24, 0.95)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(8, 64);
    ctx.lineTo(54, 64);
    ctx.moveTo(74, 64);
    ctx.lineTo(120, 64);
    ctx.moveTo(64, 8);
    ctx.lineTo(64, 54);
    ctx.moveTo(64, 74);
    ctx.lineTo(64, 120);
    ctx.stroke();
    // Mildot ticks
    for (let d = 16; d <= 44; d += 12) {
      ctx.beginPath();
      ctx.moveTo(58, 64 + d);
      ctx.lineTo(70, 64 + d);
      ctx.stroke();
    }
    // Illuminated red chevron
    ctx.strokeStyle = '#ff3824';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(54, 71);
    ctx.lineTo(64, 61);
    ctx.lineTo(74, 71);
    ctx.stroke();
  } else if (type === 'sniper') {
    ctx.strokeStyle = 'rgba(14, 16, 20, 0.96)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(4, 64);
    ctx.lineTo(124, 64);
    ctx.moveTo(64, 4);
    ctx.lineTo(64, 124);
    ctx.stroke();
    // Stadia mildot rangefinder ticks
    for (let d = 14; d <= 52; d += 12) {
      ctx.beginPath();
      ctx.moveTo(60, 64 + d);
      ctx.lineTo(68, 64 + d);
      ctx.moveTo(60, 64 - d);
      ctx.lineTo(68, 64 - d);
      ctx.moveTo(64 + d, 60);
      ctx.lineTo(64 + d, 68);
      ctx.moveTo(64 - d, 60);
      ctx.lineTo(64 - d, 68);
      ctx.stroke();
    }
    // Illuminated amber-crimson center dot
    ctx.fillStyle = '#ff4428';
    ctx.beginPath();
    ctx.arc(64, 64, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function addBox(parent, w, h, d, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

function addCyl(parent, rt, rb, len, seg, mat, x = 0, y = 0, z = 0, rx = Math.PI / 2, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, len, seg), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

/**
 * Builds tactical gloved arms attached cleanly to the first-person weapon rig.
 * Forearms extend from off-screen lower shoulders toward the grips so no flat cap faces the camera.
 */
function buildTacticalArms(root, mats, isPistol = false) {
  const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x2b3129, roughness: 0.88, metalness: 0.04 });
  const gloveMat = new THREE.MeshStandardMaterial({ color: 0x181a1e, roughness: 0.72, metalness: 0.12 });
  const knuckleMat = new THREE.MeshStandardMaterial({ color: 0x353940, roughness: 0.45, metalness: 0.35 });

  const arms = new THREE.Group();
  const makeLimb = (pStart, pEnd, rStart, rEnd, mat) => {
    const dir = new THREE.Vector3().subVectors(pEnd, pStart);
    const len = dir.length();
    const mid = new THREE.Vector3().addVectors(pStart, pEnd).multiplyScalar(0.5);
    const geo = new THREE.CylinderGeometry(rEnd, rStart, len, 10);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(mid);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    arms.add(mesh);
    return mesh;
  };

  if (isPistol) {
    makeLimb(new THREE.Vector3(0.22, -0.25, 0.42), new THREE.Vector3(0.018, -0.068, 0.065), 0.052, 0.036, sleeveMat);
    makeLimb(new THREE.Vector3(-0.24, -0.26, 0.38), new THREE.Vector3(-0.02, -0.065, 0.035), 0.050, 0.035, sleeveMat);
    addBox(arms, 0.062, 0.064, 0.095, gloveMat, 0.0, -0.06, 0.035, 0.22, 0, 0);
    addBox(arms, 0.064, 0.018, 0.032, knuckleMat, 0.0, -0.036, 0.015, 0.22, 0, 0);
  } else {
    // Right trigger hand + sleeve reaching from lower-right offscreen
    makeLimb(new THREE.Vector3(0.24, -0.24, 0.46), new THREE.Vector3(0.016, -0.065, 0.088), 0.054, 0.036, sleeveMat);
    addBox(arms, 0.052, 0.068, 0.086, gloveMat, 0.008, -0.062, 0.075, 0.28, 0, 0);
    addBox(arms, 0.054, 0.018, 0.028, knuckleMat, 0.008, -0.036, 0.058, 0.28, 0, 0);

    // Left support arm reaching diagonally from far bottom-left edge to handguard
    makeLimb(new THREE.Vector3(-0.38, -0.34, 0.06), new THREE.Vector3(-0.024, -0.054, -0.21), 0.044, 0.032, sleeveMat);
    addBox(arms, 0.064, 0.054, 0.096, gloveMat, -0.006, -0.048, -0.23, 0.08, 0.14, 0);
    addBox(arms, 0.066, 0.018, 0.032, knuckleMat, -0.006, -0.025, -0.24, 0.08, 0.14, 0);
  }
  root.add(arms);
}

/**
 * Creates a detailed multi-mesh first-person viewmodel for a given weapon id.
 * Origin of the returned group is aligned so `opticCenterY` equals the sight height.
 */
export function buildWeaponViewmodel(weaponId, mats) {
  const root = new THREE.Group();
  const boltGroup = new THREE.Group();
  const magGroup = new THREE.Group();
  const muzzleAnchor = new THREE.Object3D();
  const ejectAnchor = new THREE.Object3D();

  const accentSteel = new THREE.MeshStandardMaterial({ color: 0x383e46, metalness: 0.84, roughness: 0.28 });
  const rubberGrip = new THREE.MeshStandardMaterial({ color: 0x16181b, metalness: 0.05, roughness: 0.9 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0x191c20, metalness: 0.72, roughness: 0.42 });

  let opticCenterY = 0.058;
  let hipPos = new THREE.Vector3(0.21, -0.20, -0.36);
  let adsPos = new THREE.Vector3(0, -0.058, -0.25);

  if (weaponId === 'm4a1') {
    // Upper & lower receiver
    addBox(root, 0.048, 0.066, 0.24, mats.gunMetal, 0, 0.0, 0.02);
    addBox(root, 0.052, 0.032, 0.22, mats.gunFDE, 0, -0.018, 0.02);
    // Top Picatinny rail
    for (let z = -0.25; z <= 0.10; z += 0.022) {
      addBox(root, 0.030, 0.008, 0.012, railMat, 0, 0.036, z);
    }
    // Quad-rail handguard in FDE
    addBox(root, 0.050, 0.054, 0.26, mats.gunFDE, 0, 0.004, -0.24);
    // Ventilation slots on handguard
    for (let z = -0.34; z <= -0.14; z += 0.036) {
      addBox(root, 0.054, 0.016, 0.016, rubberGrip, 0, 0.005, z);
    }
    // Barrel & suppressor/flash hider
    addCyl(root, 0.011, 0.012, 0.24, 12, mats.gunMetal, 0, 0.006, -0.44);
    addCyl(root, 0.015, 0.015, 0.06, 10, accentSteel, 0, 0.006, -0.54);
    // Side PEQ-15 tactical laser box + red dot emitter
    addBox(root, 0.026, 0.022, 0.068, mats.gunFDE, 0.032, 0.016, -0.30);
    const laserLens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.004, 0.004, 0.006, 8),
      new THREE.MeshBasicMaterial({ color: 0xff2222 })
    );
    laserLens.rotation.x = Math.PI / 2;
    laserLens.position.set(0.034, 0.016, -0.336);
    root.add(laserLens);

    // Angled foregrip
    addBox(root, 0.030, 0.042, 0.082, rubberGrip, 0, -0.042, -0.24, 0.35, 0, 0);
    // Pistol grip
    addBox(root, 0.032, 0.095, 0.044, rubberGrip, 0, -0.066, 0.085, 0.34, 0, 0);
    // Telescoping stock & buffer tube
    addCyl(root, 0.018, 0.018, 0.19, 10, mats.gunMetal, 0, 0.006, 0.22);
    addBox(root, 0.042, 0.095, 0.16, mats.gunPolymer, 0, -0.018, 0.28);

    // Reciprocating bolt carrier
    addBox(boltGroup, 0.010, 0.022, 0.075, mats.gunChrome, 0.022, 0.012, -0.01);
    root.add(boltGroup);

    // Curved STANAG magazine
    addBox(magGroup, 0.028, 0.13, 0.064, mats.gunFDE, 0, -0.09, -0.045, -0.18, 0, 0);
    addBox(magGroup, 0.031, 0.016, 0.068, rubberGrip, 0, -0.15, -0.056, -0.18, 0, 0);
    root.add(magGroup);

    // EOTech Holographic Sight
    const holoY = 0.062;
    opticCenterY = holoY;
    addBox(root, 0.042, 0.016, 0.084, mats.gunMetal, 0, 0.044, -0.01);
    // Hood
    addBox(root, 0.007, 0.042, 0.062, mats.gunMetal, -0.019, holoY + 0.004, -0.01);
    addBox(root, 0.007, 0.042, 0.062, mats.gunMetal, 0.019, holoY + 0.004, -0.01);
    addBox(root, 0.045, 0.007, 0.062, mats.gunMetal, 0, holoY + 0.024, -0.01);
    // Glass + reticle plane
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.032, 0.032), mats.opticGlass);
    glass.position.set(0, holoY + 0.003, -0.015);
    root.add(glass);
    const reticle = new THREE.Mesh(
      new THREE.PlaneGeometry(0.026, 0.026),
      new THREE.MeshBasicMaterial({
        map: makeReticleTexture('holo'),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    reticle.position.set(0, holoY + 0.003, -0.014);
    root.add(reticle);

    // Low-profile folded front sight post (keeps holo optic window crystal clear)
    addBox(root, 0.024, 0.014, 0.024, railMat, 0, 0.040, -0.35);

    muzzleAnchor.position.set(0, 0.006, -0.575);
    ejectAnchor.position.set(0.032, 0.014, -0.01);
    hipPos.set(0.21, -0.20, -0.35);
    adsPos.set(0, -(holoY + 0.003), -0.22);
    buildTacticalArms(root, mats, false);
  } else if (weaponId === 'mp5sd') {
    // Upper receiver + stamped steel ribbing
    addBox(root, 0.046, 0.056, 0.24, mats.gunMetal, 0, 0.0, 0.01);
    addBox(root, 0.042, 0.030, 0.16, mats.gunPolymer, 0, -0.024, 0.03);
    // Ribbed handguard + integral thick suppressor
    addCyl(root, 0.024, 0.024, 0.22, 16, rubberGrip, 0, 0.002, -0.21);
    for (let z = -0.29; z <= -0.13; z += 0.024) {
      addCyl(root, 0.026, 0.026, 0.010, 14, mats.gunMetal, 0, 0.002, z);
    }
    addCyl(root, 0.021, 0.021, 0.23, 16, mats.gunMetal, 0, 0.004, -0.41);
    addCyl(root, 0.022, 0.022, 0.018, 16, accentSteel, 0, 0.004, -0.515);

    // Pistol grip
    addBox(root, 0.032, 0.09, 0.042, rubberGrip, 0, -0.062, 0.08, 0.34, 0, 0);
    // Collapsible wire stock bars
    addCyl(root, 0.006, 0.006, 0.22, 8, accentSteel, -0.022, 0.004, 0.22);
    addCyl(root, 0.006, 0.006, 0.22, 8, accentSteel, 0.022, 0.004, 0.22);

    // Charging handle left side
    addCyl(boltGroup, 0.007, 0.007, 0.038, 8, accentSteel, -0.030, 0.022, -0.13, 0, 0, Math.PI / 2);
    root.add(boltGroup);

    // Iconic curved MP5 magazine
    addBox(magGroup, 0.022, 0.08, 0.036, mats.gunMetal, 0, -0.06, -0.055, -0.1, 0, 0);
    addBox(magGroup, 0.022, 0.08, 0.036, mats.gunMetal, 0, -0.125, -0.072, -0.32, 0, 0);
    root.add(magGroup);

    // Mini Reflex Sight
    const sightY = 0.054;
    opticCenterY = sightY;
    addBox(root, 0.034, 0.014, 0.056, mats.gunMetal, 0, 0.035, -0.02);
    addBox(root, 0.005, 0.030, 0.042, mats.gunMetal, -0.015, sightY, -0.02);
    addBox(root, 0.005, 0.030, 0.042, mats.gunMetal, 0.015, sightY, -0.02);
    addBox(root, 0.035, 0.005, 0.042, mats.gunMetal, 0, sightY + 0.014, -0.02);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.025, 0.024), mats.opticGlass);
    glass.position.set(0, sightY, -0.022);
    root.add(glass);
    const reticle = new THREE.Mesh(
      new THREE.PlaneGeometry(0.022, 0.022),
      new THREE.MeshBasicMaterial({
        map: makeReticleTexture('reflex'),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    reticle.position.set(0, sightY, -0.021);
    root.add(reticle);

    muzzleAnchor.position.set(0, 0.004, -0.53);
    ejectAnchor.position.set(0.028, 0.012, -0.01);
    hipPos.set(0.19, -0.19, -0.33);
    adsPos.set(0, -sightY, -0.21);
    buildTacticalArms(root, mats, false);
  } else if (weaponId === 'mk14') {
    // Heavy DMR Sage chassis
    addBox(root, 0.048, 0.058, 0.36, mats.gunFDE, 0, -0.004, -0.03);
    addBox(root, 0.052, 0.036, 0.24, mats.gunMetal, 0, 0.020, 0.0);
    addBox(root, 0.044, 0.038, 0.24, rubberGrip, 0, -0.002, -0.24);
    // Long precision barrel + muzzle brake
    addCyl(root, 0.012, 0.014, 0.34, 12, mats.gunMetal, 0, 0.012, -0.49);
    addBox(root, 0.026, 0.022, 0.055, accentSteel, 0, 0.012, -0.66);
    // Cheek riser & heavy stock
    addBox(root, 0.046, 0.075, 0.20, rubberGrip, 0, -0.012, 0.24);
    addBox(root, 0.032, 0.095, 0.044, rubberGrip, 0, -0.068, 0.11, 0.32, 0, 0);

    addBox(boltGroup, 0.012, 0.024, 0.085, mats.gunChrome, 0.022, 0.024, -0.02);
    root.add(boltGroup);

    // 7.62 box mag
    addBox(magGroup, 0.030, 0.105, 0.074, mats.gunMetal, 0, -0.075, -0.05, -0.08, 0, 0);
    root.add(magGroup);

    // 2.2x Tactical ACOG Scope tube (matte black optical baffle inside so there is zero silver reflection)
    const scopeY = 0.076;
    opticCenterY = scopeY;
    addBox(root, 0.028, 0.022, 0.07, mats.gunMetal, 0, 0.044, -0.02);
    const scopeOuterMat = mats.gunMetal.clone();
    scopeOuterMat.side = THREE.FrontSide;
    const scopeInnerMat = new THREE.MeshBasicMaterial({ color: 0x06080b, side: THREE.BackSide });
    const scopeTube = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.095, 22, 1, true), scopeOuterMat);
    scopeTube.rotation.x = Math.PI / 2;
    scopeTube.position.set(0, scopeY, -0.022);
    root.add(scopeTube);
    const scopeBaffle = new THREE.Mesh(new THREE.CylinderGeometry(0.0242, 0.0242, 0.094, 22, 1, true), scopeInnerMat);
    scopeBaffle.rotation.x = Math.PI / 2;
    scopeBaffle.position.set(0, scopeY, -0.022);
    root.add(scopeBaffle);
    const ringGeo = new THREE.TorusGeometry(0.024, 0.0042, 10, 26);
    const frontRing = new THREE.Mesh(ringGeo, accentSteel);
    frontRing.position.set(0, scopeY, -0.070);
    root.add(frontRing);
    const rearRing = new THREE.Mesh(ringGeo, accentSteel);
    rearRing.position.set(0, scopeY, 0.025);
    root.add(rearRing);
    const scopeGlass = new THREE.Mesh(new THREE.CircleGeometry(0.023, 22), mats.opticGlass);
    scopeGlass.position.set(0, scopeY, -0.055);
    root.add(scopeGlass);
    const reticle = new THREE.Mesh(
      new THREE.CircleGeometry(0.024, 22),
      new THREE.MeshBasicMaterial({
        map: makeReticleTexture('acog'),
        transparent: true,
        depthWrite: false,
      })
    );
    reticle.position.set(0, scopeY, 0.021);
    root.add(reticle);

    muzzleAnchor.position.set(0, 0.012, -0.69);
    ejectAnchor.position.set(0.032, 0.024, -0.02);
    hipPos.set(0.22, -0.21, -0.37);
    adsPos.set(0, -scopeY, -0.125);
    buildTacticalArms(root, mats, false);
  } else if (weaponId === 'ax50') {
    // Heavy .50 Cal Bolt-Action Sniper Chassis
    addBox(root, 0.052, 0.062, 0.38, mats.gunFDE, 0, -0.006, -0.04);
    addBox(root, 0.054, 0.040, 0.25, mats.gunMetal, 0, 0.022, 0.0);
    addBox(root, 0.048, 0.046, 0.26, mats.gunMetal, 0, 0.002, -0.26);
    // Long fluted .50 BMG barrel + slotted tank muzzle brake
    addCyl(root, 0.014, 0.016, 0.44, 14, mats.gunMetal, 0, 0.016, -0.58);
    addBox(root, 0.036, 0.026, 0.075, accentSteel, 0, 0.016, -0.80);
    // Folded bipod legs under fore-end
    addCyl(root, 0.007, 0.007, 0.16, 8, accentSteel, -0.028, -0.036, -0.34);
    addCyl(root, 0.007, 0.007, 0.16, 8, accentSteel, 0.028, -0.036, -0.34);
    // Heavy sniper stock + cheek rest + pistol grip
    addBox(root, 0.046, 0.088, 0.24, mats.gunFDE, 0, -0.018, 0.25);
    addBox(root, 0.048, 0.022, 0.13, rubberGrip, 0, 0.030, 0.23);
    addBox(root, 0.032, 0.098, 0.044, rubberGrip, 0, -0.070, 0.11, 0.32, 0, 0);

    // Bolt handle + bolt carrier
    addBox(boltGroup, 0.014, 0.024, 0.095, mats.gunChrome, 0.024, 0.024, -0.01);
    addCyl(boltGroup, 0.006, 0.006, 0.045, 8, accentSteel, 0.042, 0.020, 0.02, 0, 0, Math.PI / 2);
    root.add(boltGroup);

    // Large .50 Cal 5-round box magazine
    addBox(magGroup, 0.034, 0.092, 0.105, mats.gunMetal, 0, -0.072, -0.06, -0.05, 0, 0);
    root.add(magGroup);

    // High-power 4.5x Long-Range Sniper Scope (wide ocular aperture + matte black anti-glare interior)
    const scopeY = 0.094;
    opticCenterY = scopeY;
    addBox(root, 0.028, 0.032, 0.08, mats.gunMetal, 0, 0.052, -0.02);
    const scopeOuterMat = mats.gunMetal.clone();
    scopeOuterMat.side = THREE.FrontSide;
    const scopeInnerMat = new THREE.MeshBasicMaterial({ color: 0x05070a, side: THREE.BackSide });
    const scopeTube = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.032, 0.125, 28, 1, true), scopeOuterMat);
    scopeTube.rotation.x = Math.PI / 2;
    scopeTube.position.set(0, scopeY, -0.020);
    root.add(scopeTube);
    const scopeBaffle = new THREE.Mesh(new THREE.CylinderGeometry(0.0352, 0.0312, 0.124, 28, 1, true), scopeInnerMat);
    scopeBaffle.rotation.x = Math.PI / 2;
    scopeBaffle.position.set(0, scopeY, -0.020);
    root.add(scopeBaffle);

    const ringGeo = new THREE.TorusGeometry(0.035, 0.005, 10, 28);
    const frontRing = new THREE.Mesh(ringGeo, accentSteel);
    frontRing.position.set(0, scopeY, -0.082);
    root.add(frontRing);
    const rearRing = new THREE.Mesh(new THREE.TorusGeometry(0.031, 0.005, 10, 28), accentSteel);
    rearRing.position.set(0, scopeY, 0.042);
    root.add(rearRing);
    const scopeGlass = new THREE.Mesh(new THREE.CircleGeometry(0.032, 26), mats.opticGlass);
    scopeGlass.position.set(0, scopeY, -0.068);
    root.add(scopeGlass);
    const reticle = new THREE.Mesh(
      new THREE.CircleGeometry(0.031, 26),
      new THREE.MeshBasicMaterial({
        map: makeReticleTexture('sniper'),
        transparent: true,
        depthWrite: false,
      })
    );
    reticle.position.set(0, scopeY, 0.037);
    root.add(reticle);

    muzzleAnchor.position.set(0, 0.016, -0.84);
    ejectAnchor.position.set(0.036, 0.024, -0.01);
    hipPos.set(0.23, -0.22, -0.38);
    adsPos.set(0, -scopeY, -0.095);
    buildTacticalArms(root, mats, false);
  } else {
    // X16 Tactical .45 Pistol
    addBox(root, 0.032, 0.028, 0.185, mats.gunPolymer, 0, -0.006, -0.02);
    addBox(root, 0.033, 0.088, 0.042, rubberGrip, 0, -0.055, 0.045, 0.25, 0, 0);
    // Slide (moves on blowback!)
    addBox(boltGroup, 0.031, 0.030, 0.19, mats.gunMetal, 0, 0.018, -0.02);
    addCyl(boltGroup, 0.007, 0.007, 0.04, 10, accentSteel, 0, 0.016, -0.12);
    // Glowing tritium 3-dot iron sights
    const dotMat = new THREE.MeshBasicMaterial({ color: 0x4dff9e });
    addBox(boltGroup, 0.006, 0.009, 0.008, mats.gunMetal, -0.009, 0.036, 0.062);
    addBox(boltGroup, 0.006, 0.009, 0.008, mats.gunMetal, 0.009, 0.036, 0.062);
    addBox(boltGroup, 0.005, 0.009, 0.010, mats.gunMetal, 0, 0.036, -0.105);
    addBox(boltGroup, 0.003, 0.003, 0.002, dotMat, -0.009, 0.037, 0.0665);
    addBox(boltGroup, 0.003, 0.003, 0.002, dotMat, 0.009, 0.037, 0.0665);
    addBox(boltGroup, 0.003, 0.003, 0.002, dotMat, 0, 0.037, -0.099);
    root.add(boltGroup);

    // Tactical flashlight under rail
    addCyl(root, 0.010, 0.010, 0.065, 10, accentSteel, 0, -0.022, -0.08);
    addBox(magGroup, 0.024, 0.085, 0.036, accentSteel, 0, -0.058, 0.044, 0.25, 0, 0);
    root.add(magGroup);

    opticCenterY = 0.037;
    muzzleAnchor.position.set(0, 0.016, -0.145);
    ejectAnchor.position.set(0.020, 0.022, -0.01);
    hipPos.set(0.18, -0.18, -0.34);
    adsPos.set(0, -0.037, -0.24);
    buildTacticalArms(root, mats, true);
  }

  // Muzzle flash star planes attached at muzzleAnchor
  const flashGroup = new THREE.Group();
  const flashMat = new THREE.MeshBasicMaterial({
    color: 0xffd27a,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  for (let i = 0; i < 3; i++) {
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.06), flashMat);
    plane.rotation.z = (i * Math.PI) / 3;
    flashGroup.add(plane);
  }
  const coreFlash = new THREE.Mesh(
    new THREE.SphereGeometry(0.038, 8, 8),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  flashGroup.add(coreFlash);
  flashGroup.visible = false;
  muzzleAnchor.add(flashGroup);

  root.add(muzzleAnchor);
  root.add(ejectAnchor);

  return {
    root,
    boltGroup,
    magGroup,
    muzzleAnchor,
    ejectAnchor,
    flashGroup,
    hipPos,
    adsPos,
    opticCenterY,
  };
}
