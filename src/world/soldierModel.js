import * as THREE from 'three';

/**
 * Builds an extruded chamfered ballistic armor plate shape so the chest rig reads
 * as contoured SAPI ceramic armor instead of a flat slab.
 */
function makeBeveledPlateGeometry(width, height, depth) {
  const w = width * 0.5;
  const h = height * 0.5;
  const cut = width * 0.24;
  const shape = new THREE.Shape();
  shape.moveTo(-w + cut, h);
  shape.lineTo(w - cut, h);
  shape.lineTo(w, h - cut * 0.85);
  shape.lineTo(w, -h + 0.02);
  shape.lineTo(-w, -h + 0.02);
  shape.lineTo(-w, h - cut * 0.85);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

/**
 * Builds a contoured 3D tactical operator rig with anatomical tapered limbs,
 * articulated knees & two-bone arms, beveled plate carrier, helmet/NVG assembly,
 * and preserved headshot/torso/limb hitbox tags.
 */
export function buildTacticalOperative(ownerId = 'enemy', accentHex = 0xd9483b, camoMap = null) {
  const root = new THREE.Group();

  const bduMat = new THREE.MeshStandardMaterial({
    color: camoMap ? 0xffffff : 0x3f473a,
    map: camoMap || null,
    roughness: 0.86,
    metalness: 0.04,
  });
  const shirtMat = new THREE.MeshStandardMaterial({ color: 0x363b34, roughness: 0.88, metalness: 0.03 });
  const vestMat = new THREE.MeshStandardMaterial({ color: 0x262a2e, roughness: 0.72, metalness: 0.14 });
  const plateMat = new THREE.MeshStandardMaterial({ color: 0x343a40, roughness: 0.52, metalness: 0.28 });
  const pouchMat = new THREE.MeshStandardMaterial({ color: 0x6b5f49, roughness: 0.82, metalness: 0.06 });
  const gloveMat = new THREE.MeshStandardMaterial({ color: 0x1a1c1f, roughness: 0.75, metalness: 0.08 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x1b1917, roughness: 0.68, metalness: 0.08 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0x8f6f5b, roughness: 0.74 });
  const maskMat = new THREE.MeshStandardMaterial({ color: 0x1d2022, roughness: 0.90 });
  const helmetMat = new THREE.MeshStandardMaterial({ color: 0x2b302a, roughness: 0.60, metalness: 0.20 });
  const visorMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 0.75,
    roughness: 0.14,
    metalness: 0.85,
  });
  const gunMat = new THREE.MeshStandardMaterial({ color: 0x181a1e, roughness: 0.34, metalness: 0.84 });

  const hitboxes = [];
  const tagHitbox = (mesh, zone) => {
    mesh.userData.hitboxZone = zone;
    mesh.userData.actorId = ownerId;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    hitboxes.push(mesh);
    return mesh;
  };

  // Pelvis / root pivot (y = 0.88 standing)
  const bodyPivot = new THREE.Group();
  bodyPivot.position.y = 0.88;
  root.add(bodyPivot);

  const pelvis = tagHitbox(new THREE.Mesh(new THREE.CapsuleGeometry(0.145, 0.11, 6, 12), bduMat), 'torso');
  pelvis.rotation.z = Math.PI / 2;
  pelvis.scale.set(0.85, 1.0, 0.78);
  pelvis.position.y = 0.02;
  bodyPivot.add(pelvis);

  // Sculpted Anatomical Torso & Tapered Plate Carrier
  const torsoPivot = new THREE.Group();
  bodyPivot.add(torsoPivot);

  // Ribcage (athletic V-taper) + lumbar waist
  const ribcage = tagHitbox(new THREE.Mesh(new THREE.CylinderGeometry(0.195, 0.145, 0.44, 14), shirtMat), 'torso');
  ribcage.scale.set(1.12, 1.0, 0.72);
  ribcage.position.y = 0.34;
  torsoPivot.add(ribcage);

  const waist = tagHitbox(new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.16, 0.16, 12), bduMat), 'torso');
  waist.scale.set(1.06, 1.0, 0.74);
  waist.position.y = 0.11;
  torsoPivot.add(waist);

  // Rounded trapezius / collar muscle yoke
  const traps = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.25, 6, 10), shirtMat);
  traps.rotation.z = Math.PI / 2;
  traps.scale.set(0.9, 1.0, 0.78);
  traps.position.set(0, 0.54, 0.01);
  torsoPivot.add(traps);

  // Contoured Beveled Front & Back SAPI Ballistic Plates
  const plateGeo = makeBeveledPlateGeometry(0.30, 0.34, 0.045);
  const frontCarrier = tagHitbox(new THREE.Mesh(plateGeo, vestMat), 'torso');
  frontCarrier.position.set(0, 0.36, -0.145);
  torsoPivot.add(frontCarrier);

  const backCarrier = tagHitbox(new THREE.Mesh(plateGeo, vestMat), 'torso');
  backCarrier.position.set(0, 0.36, 0.145);
  torsoPivot.add(backCarrier);

  // Side cummerbund wrap + padded shoulder straps + armor collar
  const cummerbund = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.17, 0.16, 14), vestMat);
  cummerbund.scale.set(1.14, 1.0, 0.76);
  cummerbund.position.set(0, 0.24, 0);
  torsoPivot.add(cummerbund);

  for (const side of [-1, 1]) {
    const strap = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.22, 4, 8), pouchMat);
    strap.rotation.x = Math.PI / 2;
    strap.position.set(side * 0.105, 0.545, 0);
    torsoPivot.add(strap);

    // Sculpted deltoid ball + rounded composite shoulder guard
    const delt = tagHitbox(new THREE.Mesh(new THREE.SphereGeometry(0.082, 10, 10), bduMat), 'torso');
    delt.scale.set(0.95, 1.05, 0.92);
    delt.position.set(side * 0.245, 0.49, 0);
    torsoPivot.add(delt);
  }

  // Contoured Tactical Utility Belt + Back Hydration / Radio Pack
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.172, 0.065, 14), bootMat);
  belt.scale.set(1.10, 1.0, 0.78);
  belt.position.y = 0.075;
  torsoPivot.add(belt);

  // Rounded Triple Chest Mag Pouches + Curved 5.56 Mag Tops
  for (let i = -1; i <= 1; i++) {
    const pouch = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.08, 4, 8), pouchMat);
    pouch.scale.set(1.0, 1.0, 0.65);
    pouch.position.set(i * 0.085, 0.22, -0.18);
    torsoPivot.add(pouch);
  }

  const hydroPack = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.18, 6, 10), pouchMat);
  hydroPack.scale.set(1.25, 1.0, 0.55);
  hydroPack.position.set(0, 0.35, 0.195);
  torsoPivot.add(hydroPack);

  const radioCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.028, 0.16, 8), plateMat);
  radioCyl.position.set(-0.12, 0.38, 0.17);
  torsoPivot.add(radioCyl);
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.007, 0.38, 6), gunMat);
  antenna.position.set(-0.12, 0.60, 0.17);
  torsoPivot.add(antenna);

  // Head & Neck + Balaclava + Ops-Core FAST Helmet + Curved Goggles + Dual-Tube NVG
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.60, 0);
  torsoPivot.add(headPivot);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.074, 0.11, 12), maskMat);
  neck.position.y = 0.03;
  headPivot.add(neck);

  // Sculpted Skull + Jaw Balaclava + Skin Eye Strip
  const cranium = tagHitbox(new THREE.Mesh(new THREE.SphereGeometry(0.128, 16, 14), maskMat), 'head');
  cranium.scale.set(0.92, 1.08, 1.0);
  cranium.position.set(0, 0.145, 0);
  headPivot.add(cranium);

  const faceSkin = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.10, 0.065, 14, 1, false, -0.75, 1.5), skinMat);
  faceSkin.rotation.y = Math.PI;
  faceSkin.position.set(0, 0.145, -0.025);
  headPivot.add(faceSkin);

  // High-cut Ballistic FAST Helmet
  const helmet = tagHitbox(
    new THREE.Mesh(new THREE.SphereGeometry(0.148, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.58), helmetMat),
    'head'
  );
  helmet.scale.set(0.96, 1.02, 1.05);
  helmet.position.set(0, 0.158, 0.006);
  headPivot.add(helmet);

  // Peltor Tactical Comms Headset Earcups & Arch Band
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.048, 0.034, 12), plateMat);
    ear.rotation.z = Math.PI / 2;
    ear.scale.set(1.15, 1.0, 0.88);
    ear.position.set(side * 0.132, 0.142, 0.01);
    headPivot.add(ear);
  }

  // Curved Wrap-Around Ballistic Goggles (smooth arc cylinder, not a brick!)
  const visor = tagHitbox(
    new THREE.Mesh(new THREE.CylinderGeometry(0.128, 0.128, 0.056, 16, 1, true, -0.82, 1.64), visorMat),
    'head'
  );
  visor.rotation.y = Math.PI;
  visor.position.set(0, 0.152, -0.012);
  headPivot.add(visor);

  // Articulated NVG Bridge & Dual Tubes
  const nvgMount = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.055, 8), plateMat);
  nvgMount.rotation.x = Math.PI / 2;
  nvgMount.position.set(0, 0.235, -0.142);
  headPivot.add(nvgMount);
  for (const side of [-1, 1]) {
    const nvgTube = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.020, 0.075, 10), gunMat);
    nvgTube.rotation.x = Math.PI / 2;
    nvgTube.position.set(side * 0.030, 0.228, -0.18);
    headPivot.add(nvgTube);
  }

  // 2-Segment Articulated Arms + Tactical Gloves + 3rd-Person Rifle (aims with pitch!)
  const aimPivot = new THREE.Group();
  aimPivot.position.set(0, 0.45, 0);
  torsoPivot.add(aimPivot);

  const buildArm = (shoulderX, elbowPos, handPos) => {
    const armGrp = new THREE.Group();
    const sVec = new THREE.Vector3(shoulderX, 0.02, 0);
    const eVec = elbowPos.clone();
    const hVec = handPos.clone();

    const makeSegment = (p1, p2, rTop, rBot, mat) => {
      const diff = new THREE.Vector3().subVectors(p2, p1);
      const len = diff.length();
      const mesh = tagHitbox(new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, len, 10), mat), 'limb');
      mesh.position.copy(p1).addScaledVector(diff, 0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), diff.clone().normalize());
      armGrp.add(mesh);
    };

    makeSegment(sVec, eVec, 0.058, 0.048, bduMat);
    const elbowPad = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 8), plateMat);
    elbowPad.position.copy(eVec);
    armGrp.add(elbowPad);
    makeSegment(eVec, hVec, 0.046, 0.036, shirtMat);
    const glove = new THREE.Mesh(new THREE.CapsuleGeometry(0.034, 0.04, 4, 8), gloveMat);
    glove.rotation.x = Math.PI / 2;
    glove.position.copy(hVec);
    armGrp.add(glove);

    return armGrp;
  };

  aimPivot.add(
    buildArm(0.24, new THREE.Vector3(0.28, -0.14, -0.12), new THREE.Vector3(0.14, -0.07, -0.25))
  );
  aimPivot.add(
    buildArm(-0.24, new THREE.Vector3(-0.18, -0.16, -0.18), new THREE.Vector3(0.06, -0.04, -0.46))
  );

  // Sculpted 3rd-Person Carbine Rifle with suppressor, curved mag & tubular optic
  const rifle = new THREE.Group();
  rifle.position.set(0.12, -0.04, -0.34);
  const rUpper = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.055, 0.34), gunMat);
  const rHandguard = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.027, 0.24, 8), plateMat);
  rHandguard.rotation.x = Math.PI / 2;
  rHandguard.position.set(0, 0.008, -0.26);
  const rStock = new THREE.Mesh(new THREE.BoxGeometry(0.040, 0.085, 0.20), pouchMat);
  rStock.position.set(0, -0.015, 0.24);
  const rBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.26, 8), gunMat);
  rBarrel.rotation.x = Math.PI / 2;
  rBarrel.position.set(0, 0.008, -0.48);
  const rMag = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.14, 0.058), pouchMat);
  rMag.position.set(0, -0.09, -0.06);
  rMag.rotation.x = -0.22;
  const rOptic = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.020, 0.095, 10), gunMat);
  rOptic.rotation.x = Math.PI / 2;
  rOptic.position.set(0, 0.052, 0.0);
  rifle.add(rUpper, rHandguard, rStock, rBarrel, rMag, rOptic);

  const muzzleAnchor = new THREE.Object3D();
  muzzleAnchor.position.set(0, 0.008, -0.62);
  rifle.add(muzzleAnchor);

  const flashMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.065, 6, 6),
    new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending })
  );
  flashMesh.visible = false;
  muzzleAnchor.add(flashMesh);
  aimPivot.add(rifle);

  // Articulated 2-Segment Anatomical Legs (Thigh + Knee Pivot + Tapered Calf + Contoured Boot)
  const makeLeg = (xOff, hasHolster) => {
    const hip = new THREE.Group();
    hip.position.set(xOff, 0.02, 0);

    const thigh = tagHitbox(new THREE.Mesh(new THREE.CylinderGeometry(0.094, 0.068, 0.42, 12), bduMat), 'limb');
    thigh.scale.set(0.96, 1.0, 1.05);
    thigh.position.y = -0.21;
    hip.add(thigh);

    if (hasHolster) {
      const holster = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.11, 4, 8), bootMat);
      holster.position.set(0.085, -0.20, 0);
      hip.add(holster);
    }

    const kneePivot = new THREE.Group();
    kneePivot.position.y = -0.42;
    hip.add(kneePivot);

    const kneePad = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), vestMat);
    kneePad.scale.set(0.95, 1.05, 0.72);
    kneePad.position.set(0, 0, -0.028);
    kneePivot.add(kneePad);

    const shin = tagHitbox(new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.048, 0.36, 12), bduMat), 'limb');
    shin.position.y = -0.18;
    kneePivot.add(shin);

    // Sculpted Combat Boot (collar + heel + rounded rubber toe cap)
    const bootCollar = tagHitbox(new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.058, 0.11, 10), bootMat), 'limb');
    bootCollar.position.y = -0.37;
    kneePivot.add(bootCollar);
    const bootSole = tagHitbox(new THREE.Mesh(new THREE.CapsuleGeometry(0.054, 0.11, 5, 10), bootMat), 'limb');
    bootSole.rotation.x = Math.PI / 2;
    bootSole.scale.set(1.0, 1.0, 0.68);
    bootSole.position.set(0, -0.425, -0.042);
    kneePivot.add(bootSole);

    bodyPivot.add(hip);
    return { hip, kneePivot };
  };
  const leftLeg = makeLeg(-0.115, false);
  const rightLeg = makeLeg(0.115, true);

  // Soft Ground Contact Shadow Disc
  const shadowDisc = new THREE.Mesh(
    new THREE.CircleGeometry(0.44, 18),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.36, depthWrite: false })
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.018;
  root.add(shadowDisc);

  let walkCycle = 0;
  let flinchTimer = 0;
  let flashTimer = 0;
  let deathProgress = 0;

  return {
    root,
    hitboxes,
    muzzleAnchor,
    triggerFlash() {
      flashTimer = 0.055;
      flashMesh.visible = true;
    },
    triggerFlinch() {
      flinchTimer = 0.14;
    },
    resetPose() {
      deathProgress = 0;
      flinchTimer = 0;
      flashTimer = 0;
      flashMesh.visible = false;
      bodyPivot.position.y = 0.88;
      bodyPivot.rotation.set(0, 0, 0);
      torsoPivot.rotation.set(0, 0, 0);
      leftLeg.hip.rotation.set(0, 0, 0);
      leftLeg.kneePivot.rotation.set(0, 0, 0);
      rightLeg.hip.rotation.set(0, 0, 0);
      rightLeg.kneePivot.rotation.set(0, 0, 0);
      shadowDisc.visible = true;
    },
    update(dt, { speed = 0, isCrouching = false, aimPitch = 0, alive = true }) {
      if (flashTimer > 0) {
        flashTimer -= dt;
        if (flashTimer <= 0) flashMesh.visible = false;
      }

      if (!alive) {
        deathProgress = Math.min(1, deathProgress + dt * 4.5);
        const eased = 1 - Math.pow(1 - deathProgress, 3);
        bodyPivot.rotation.x = -eased * 1.48;
        bodyPivot.position.y = 0.88 - eased * 0.68;
        shadowDisc.visible = false;
        return;
      }

      if (deathProgress > 0) {
        deathProgress = 0;
        bodyPivot.rotation.x = 0;
        shadowDisc.visible = true;
      }

      const targetHipY = isCrouching ? 0.58 : 0.88;
      bodyPivot.position.y += (targetHipY - bodyPivot.position.y) * Math.min(1, dt * 14);

      if (isCrouching) {
        leftLeg.hip.rotation.x = 0.72;
        leftLeg.kneePivot.rotation.x = -1.15;
        rightLeg.hip.rotation.x = -0.35;
        rightLeg.kneePivot.rotation.x = -0.85;
      } else if (speed > 0.25) {
        walkCycle += dt * speed * 2.1;
        const swing = Math.sin(walkCycle) * Math.min(0.68, speed * 0.12);
        leftLeg.hip.rotation.x = swing;
        rightLeg.hip.rotation.x = -swing;
        leftLeg.kneePivot.rotation.x = -Math.max(0, Math.sin(walkCycle - 0.6)) * 0.72;
        rightLeg.kneePivot.rotation.x = -Math.max(0, Math.sin(walkCycle + Math.PI - 0.6)) * 0.72;
        bodyPivot.position.y += Math.abs(Math.cos(walkCycle)) * 0.03;
      } else {
        leftLeg.hip.rotation.x *= Math.max(0, 1 - dt * 12);
        rightLeg.hip.rotation.x *= Math.max(0, 1 - dt * 12);
        leftLeg.kneePivot.rotation.x *= Math.max(0, 1 - dt * 12);
        rightLeg.kneePivot.rotation.x *= Math.max(0, 1 - dt * 12);
      }

      let flinchPitch = 0;
      if (flinchTimer > 0) {
        flinchTimer -= dt;
        flinchPitch = (flinchTimer / 0.14) * 0.22;
      }
      torsoPivot.rotation.x = (isCrouching ? -0.18 : 0) + flinchPitch;
      aimPivot.rotation.x = Math.max(-0.9, Math.min(0.9, aimPitch));
      headPivot.rotation.x = Math.max(-0.6, Math.min(0.6, aimPitch * 0.65));
    },
  };
}
