import * as THREE from 'three';

/**
 * Reusable non-boxy, realistic 3D environment props and 360-degree terrain/skyline builders.
 * Every helper attaches visuals to `ctx.mapGroup` and registers AABB colliders + shootables cleanly.
 */

export function addSolidBox(ctx, w, h, d, x, y, z, mat, surface = 'concrete', opts = {}) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y + h * 0.5, z);
  mesh.castShadow = opts.castShadow ?? true;
  mesh.receiveShadow = opts.receiveShadow ?? true;
  mesh.userData.surfaceType = surface;
  ctx.mapGroup.add(mesh);
  if (!opts.noCollide) {
    ctx.colliders.push({
      minX: x - w * 0.5,
      maxX: x + w * 0.5,
      minY: y,
      maxY: y + h,
      minZ: z - d * 0.5,
      maxZ: z + d * 0.5,
      surface,
    });
  }
  if (!opts.noShoot) {
    ctx.shootables.push(mesh);
  }
  return mesh;
}

/**
 * Sloped trapezoidal concrete highway Jersey barrier via ExtrudeGeometry.
 */
export function addJerseyBarrier(ctx, x, z, len = 3.4, rotY = 0, yBase = 0) {
  const shape = new THREE.Shape();
  shape.moveTo(-0.32, 0);
  shape.lineTo(0.32, 0);
  shape.lineTo(0.32, 0.16);
  shape.lineTo(0.16, 0.42);
  shape.lineTo(0.10, 1.05);
  shape.lineTo(-0.10, 1.05);
  shape.lineTo(-0.16, 0.42);
  shape.lineTo(-0.32, 0.16);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth: len, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1 });
  geo.translate(0, 0, -len * 0.5);
  const barrier = new THREE.Mesh(geo, ctx.mats.concreteWall);
  barrier.position.set(x, yBase, z);
  barrier.rotation.y = rotY;
  barrier.castShadow = true;
  barrier.receiveShadow = true;
  barrier.userData.surfaceType = 'concrete';
  ctx.mapGroup.add(barrier);
  ctx.shootables.push(barrier);

  const absCos = Math.abs(Math.cos(rotY));
  const absSin = Math.abs(Math.sin(rotY));
  const bw = 0.64 * absCos + len * absSin;
  const bd = 0.64 * absSin + len * absCos;
  ctx.colliders.push({
    minX: x - bw * 0.5,
    maxX: x + bw * 0.5,
    minY: yBase,
    maxY: yBase + 1.06,
    minZ: z - bd * 0.5,
    maxZ: z + bd * 0.5,
    surface: 'concrete',
  });
  return barrier;
}

/**
 * Staggered courses of individual contoured burlap sandbags instead of a plain box.
 */
export function addSandbagWall(ctx, x, z, len = 3.2, rotY = 0, yBase = 0, rows = 4) {
  const grp = new THREE.Group();
  grp.position.set(x, yBase, z);
  grp.rotation.y = rotY;

  const bagGeo = new THREE.CapsuleGeometry(0.145, 0.34, 4, 8);
  bagGeo.rotateX(Math.PI / 2);
  bagGeo.scale(1.25, 0.72, 1.0);

  for (let r = 0; r < rows; r++) {
    const bagLen = 0.56;
    const count = Math.max(2, Math.floor(len / bagLen));
    const stagger = (r % 2) * (bagLen * 0.42);
    for (let i = 0; i < count; i++) {
      const bz = -len * 0.5 + 0.30 + i * bagLen + (stagger * 0.5) - (r % 2) * 0.14;
      if (Math.abs(bz) > len * 0.48) continue;
      for (const layerX of [-0.14, 0.14]) {
        const bag = new THREE.Mesh(bagGeo, ctx.mats.sandbag);
        bag.position.set(layerX, 0.12 + r * 0.23, bz);
        bag.rotation.y = ((i + r) % 3 - 1) * 0.05;
        bag.castShadow = false;
        bag.receiveShadow = true;
        bag.userData.surfaceType = 'sandbag';
        grp.add(bag);
        ctx.shootables.push(bag);
      }
    }
  }
  ctx.mapGroup.add(grp);

  const absCos = Math.abs(Math.cos(rotY));
  const absSin = Math.abs(Math.sin(rotY));
  const bw = 0.72 * absCos + len * absSin;
  const bd = 0.72 * absSin + len * absCos;
  ctx.colliders.push({
    minX: x - bw * 0.5,
    maxX: x + bw * 0.5,
    minY: yBase,
    maxY: yBase + rows * 0.25 + 0.08,
    minZ: z - bd * 0.5,
    maxZ: z + bd * 0.5,
    surface: 'sandbag',
  });
}

/**
 * Multi-part Tactical Armored 4x4 Vehicle (MRAP / Humvee cover with wheels, sloped cab & glass).
 */
export function addTacticalVehicle(ctx, x, z, rotY = 0, variant = 'olive') {
  const grp = new THREE.Group();
  grp.position.set(x, 0, z);
  grp.rotation.y = rotY;

  const bodyMat = variant === 'tan' ? ctx.mats.vehTanMat : ctx.mats.vehOliveMat;
  const darkMat = ctx.mats.steelDark;
  const trimMat = ctx.mats.steelBeam;
  const tireMat = ctx.mats.rubberTireMat;

  const addPart = (mesh, px, py, pz, surf = 'metal') => {
    mesh.position.set(px, py, pz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.surfaceType = surf;
    grp.add(mesh);
    ctx.shootables.push(mesh);
    return mesh;
  };

  // Lower chassis frame + front/rear heavy steel bumpers
  addPart(new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.34, 4.35), darkMat), 0, 0.62, 0);
  addPart(new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.24, 0.26), trimMat), 0, 0.64, -2.26);
  addPart(new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.22, 0.22), trimMat), 0, 0.64, 2.22);

  // Sloped engine hood & armored grille
  const hood = addPart(new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.44, 1.38), bodyMat), 0, 1.02, -1.42);
  hood.rotation.x = 0.08;
  addPart(new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.32, 0.08), darkMat), 0, 0.96, -2.11);

  // Main crew cabin & sloped rear cargo bed
  addPart(new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.88, 1.95), bodyMat), 0, 1.36, -0.02);
  addPart(new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.62, 1.12), bodyMat), 0, 1.16, 1.48);

  // Angled armored windshield frame & tinted ballistic glass
  const windshield = addPart(new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.46, 0.10), ctx.mats.glassArmor), 0, 1.46, -0.96, 'metal');
  windshield.rotation.x = -0.34;

  // Roof turret ring + hatch MG + spare wheel mounted on back tailgate
  addPart(new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.50, 0.18, 16), trimMat), 0, 1.88, 0.0);
  const mg = addPart(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 1.05, 8), darkMat), 0, 2.02, -0.45);
  mg.rotation.x = Math.PI / 2;
  const spareTire = addPart(new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.26, 16), tireMat), 0, 1.18, 2.16);
  spareTire.rotation.x = Math.PI / 2;
  // Front headlights & wheel arch fenders
  const headMat = new THREE.MeshBasicMaterial({ color: 0xffe4b8 });
  for (const hx of [-0.72, 0.72]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.06), headMat);
    hl.position.set(hx, 0.96, -2.13);
    grp.add(hl);
    for (const wz of [-1.42, 1.42]) {
      const fender = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.28, 10, 1, true, 0, Math.PI), darkMat);
      fender.rotation.z = Math.PI / 2;
      fender.position.set(hx > 0 ? 0.98 : -0.98, 0.54, wz);
      grp.add(fender);
    }
  }

  // 4 Big Off-road Wheels + Steel Alloy Rims
  for (const wx of [-1.02, 1.02]) {
    for (const wz of [-1.42, 1.42]) {
      const wheel = addPart(new THREE.Mesh(new THREE.CylinderGeometry(0.50, 0.50, 0.32, 18), tireMat), wx, 0.50, wz);
      wheel.rotation.z = Math.PI / 2;
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.34, 12), trimMat);
      hub.rotation.z = Math.PI / 2;
      hub.position.set(wx, 0.50, wz);
      grp.add(hub);
    }
  }

  ctx.mapGroup.add(grp);

  // AABB collider matching rotated vehicle bounds cleanly
  const absCos = Math.abs(Math.cos(rotY));
  const absSin = Math.abs(Math.sin(rotY));
  const vw = 2.12 * absCos + 4.55 * absSin;
  const vd = 2.12 * absSin + 4.55 * absCos;
  ctx.colliders.push({
    minX: x - vw * 0.5,
    maxX: x + vw * 0.5,
    minY: 0,
    maxY: 1.92,
    minZ: z - vd * 0.5,
    maxZ: z + vd * 0.5,
    surface: 'metal',
  });
}

/**
 * Pressed-hoop industrial steel oil drum & cable spool cluster (non-box cover).
 */
export function addOilDrum(ctx, x, y, z, color = 0x7c3626) {
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.44, metalness: 0.65 });
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.15, 16), mat);
  drum.position.set(x, y + 0.575, z);
  drum.castShadow = true;
  drum.receiveShadow = true;
  drum.userData.surfaceType = 'metal';
  ctx.mapGroup.add(drum);
  ctx.shootables.push(drum);

  for (const ry of [0.35, 0.80]) {
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.425, 0.018, 6, 16), mat);
    hoop.rotation.x = Math.PI / 2;
    hoop.position.set(x, y + ry, z);
    ctx.mapGroup.add(hoop);
  }

  ctx.colliders.push({
    minX: x - 0.43,
    maxX: x + 0.43,
    minY: y,
    maxY: y + 1.16,
    minZ: z - 0.43,
    maxZ: z + 0.43,
    surface: 'metal',
  });
}

export function addCableSpool(ctx, x, y, z) {
  const grp = new THREE.Group();
  grp.position.set(x, y, z);
  const flangeGeo = new THREE.CylinderGeometry(0.68, 0.68, 0.08, 18);
  const bot = new THREE.Mesh(flangeGeo, ctx.mats.woodCrate);
  bot.position.y = 0.04;
  const top = new THREE.Mesh(flangeGeo, ctx.mats.woodCrate);
  top.position.y = 0.92;
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.82, 16), ctx.mats.rubberTireMat);
  core.position.y = 0.48;
  for (const m of [bot, top, core]) {
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.surfaceType = 'wood';
    ctx.shootables.push(m);
    grp.add(m);
  }
  ctx.mapGroup.add(grp);
  ctx.colliders.push({
    minX: x - 0.68,
    maxX: x + 0.68,
    minY: y,
    maxY: y + 0.96,
    minZ: z - 0.68,
    maxZ: z + 0.68,
    surface: 'wood',
  });
}

export function addConcretePipe(ctx, x, y, z, radius = 0.72, len = 3.2, rotY = 0) {
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 18), ctx.mats.concreteWall);
  pipe.rotation.z = Math.PI / 2;
  pipe.rotation.y = rotY;
  pipe.position.set(x, y + radius, z);
  pipe.castShadow = true;
  pipe.receiveShadow = true;
  pipe.userData.surfaceType = 'concrete';
  ctx.mapGroup.add(pipe);
  ctx.shootables.push(pipe);

  const absCos = Math.abs(Math.cos(rotY));
  const absSin = Math.abs(Math.sin(rotY));
  const bw = len * absCos + radius * 2 * absSin;
  const bd = len * absSin + radius * 2 * absCos;
  ctx.colliders.push({
    minX: x - bw * 0.5,
    maxX: x + bw * 0.5,
    minY: y,
    maxY: y + radius * 1.9,
    minZ: z - bd * 0.5,
    maxZ: z + bd * 0.5,
    surface: 'concrete',
  });
}

/**
 * Semicircular corrugated Quonset hangar roof + curved internal steel ribs.
 */
export function addQuonsetArchRoof(ctx, cx, yBase, cz, spanX, heightY, lenZ, shellMat, ribMat) {
  const archGeo = new THREE.CylinderGeometry(spanX * 0.5, spanX * 0.5, lenZ, 24, 1, true, Math.PI * 0.5, Math.PI);
  archGeo.rotateX(Math.PI / 2);
  const arch = new THREE.Mesh(
    archGeo,
    new THREE.MeshStandardMaterial({
      color: shellMat.color ? shellMat.color.getHex() : 0x5c646d,
      map: shellMat.map || null,
      roughness: 0.65,
      metalness: 0.48,
      side: THREE.DoubleSide,
    })
  );
  arch.scale.set(1, heightY / (spanX * 0.5), 1);
  arch.position.set(cx, yBase, cz);
  arch.castShadow = true;
  arch.receiveShadow = true;
  ctx.mapGroup.add(arch);

  const numRibs = 4;
  for (let i = 0; i < numRibs; i++) {
    const rz = cz - lenZ * 0.45 + (i / (numRibs - 1)) * (lenZ * 0.9);
    const rib = new THREE.Mesh(new THREE.TorusGeometry(spanX * 0.49, 0.14, 6, 20, Math.PI), ribMat);
    rib.scale.set(1, heightY / (spanX * 0.5), 1);
    rib.position.set(cx, yBase, rz);
    ctx.mapGroup.add(rib);
  }
}

export function addPalmTree(ctx, x, z, height = 7.8) {
  const grp = new THREE.Group();
  grp.position.set(x, 0, z);
  const segs = 6;
  let curY = 0;
  let curX = 0;
  for (let i = 0; i < segs; i++) {
    const h = height / segs;
    const rBot = 0.24 - i * 0.025;
    const rTop = rBot - 0.02;
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h + 0.08, 8), ctx.mats.palmBarkMat);
    seg.position.set(curX, curY + h * 0.5, 0);
    seg.rotation.z = -0.05 * i;
    seg.castShadow = true;
    grp.add(seg);
    curY += h * 0.96;
    curX += 0.12 * i;
  }
  const crownPos = new THREE.Vector3(curX, curY, 0);
  for (let ring = 0; ring < 2; ring++) {
    const count = 6;
    const pitch = ring === 0 ? -Math.PI * 0.44 : -Math.PI * 0.25;
    const yOff = ring === 0 ? -0.35 : 0.15;
    for (let f = 0; f < count; f++) {
      const ang = (f / count) * Math.PI * 2 + ring * 0.5;
      const frond = new THREE.Mesh(new THREE.ConeGeometry(0.62, 3.4, 5, 1, true), ctx.mats.palmFrondMat);
      frond.scale.set(1.0, 1.0, 0.20);
      frond.position.set(crownPos.x + Math.cos(ang) * 1.25, crownPos.y + yOff, Math.sin(ang) * 1.25);
      frond.rotation.z = pitch;
      frond.rotation.y = -ang;
      frond.castShadow = ring === 0;
      grp.add(frond);
    }
  }
  ctx.mapGroup.add(grp);
}

/**
 * 360-degree rolling outside mountain/dune ring + theme-specific surroundings beyond perimeter walls.
 */
export function addLayeredSurroundings(ctx, theme = 'dusk_industrial') {
  // Outer continuous sculpted mountain / dune ring (`r = 76..145m`) so there is never an empty flat void
  const ringGeo = new THREE.RingGeometry(48, 155, 64, 8);
  ringGeo.rotateX(-Math.PI / 2);
  const pos = ringGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vz = pos.getZ(i);
    const r = Math.hypot(vx, vz);
    const ang = Math.atan2(vz, vx);
    const blend = Math.max(0, Math.min(1, (r - 52) / 50));
    const amp = theme === 'desert_oasis' ? 12.0 : theme === 'harbor_port' ? 7.0 : 18.0;
    const h =
      (Math.sin(ang * 5 + 0.4) * 0.45 + Math.cos(ang * 9 - 1.2) * 0.32 + Math.sin(ang * 15) * 0.18 + 0.65) *
      amp *
      blend;
    pos.setY(i, Math.max(-0.5, h));
  }
  ringGeo.computeVertexNormals();
  const terrainMat = theme === 'desert_oasis' ? ctx.mats.desertTerrainMat : ctx.mats.mountainRockMat;
  const terrainMesh = new THREE.Mesh(ringGeo, terrainMat);
  terrainMesh.position.y = -0.25;
  ctx.mapGroup.add(terrainMesh);

  if (theme === 'dusk_industrial') {
    const silhouetteMat = new THREE.MeshStandardMaterial({
      map: ctx.mats.skylineMap,
      emissiveMap: ctx.mats.skylineMap,
      emissive: 0xffd090,
      emissiveIntensity: 0.48,
      color: 0x3b424d,
      roughness: 0.9,
      metalness: 0.12,
    });
    const trimMat = ctx.mats.steelBeam;
    const bSpecs = [
      [-65, -75, 24, 24, 18],
      [-28, -82, 32, 18, 20],
      [25, -78, 26, 30, 22],
      [70, -68, 22, 20, 24],
      [-72, 65, 26, 26, 20],
      [-22, 82, 34, 17, 18],
      [32, 76, 28, 32, 22],
      [74, 58, 20, 19, 24],
    ];
    for (const [x, z, w, h, d] of bSpecs) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), silhouetteMat);
      m.position.set(x, h * 0.5 - 0.5, z);
      ctx.mapGroup.add(m);
      // Setback penthouse + rooftop HVAC so buildings read as realistic tiered architecture
      const pent = new THREE.Mesh(new THREE.BoxGeometry(w * 0.55, 5.2, d * 0.55), trimMat);
      pent.position.set(x, h + 2.0, z);
      ctx.mapGroup.add(pent);
    }
    // Exterior Cylindrical Refinery Silos + Overhead Connector Pipe
    for (const [sx, sz] of [[-54, -14], [-54, 14], [54, -10], [54, 16]]) {
      const silo = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.5, 16, 18), ctx.mats.steelDark);
      silo.position.set(sx, 7.5, sz);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(5.5, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), trimMat);
      dome.position.set(sx, 15.5, sz);
      ctx.mapGroup.add(silo, dome);
    }
    // Tall smokestack & aviation beacon
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 2.3, 42, 14), trimMat);
    stack.position.set(-48, 20, -68);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff3b24 }));
    beacon.position.set(-48, 41.5, -68);
    ctx.mapGroup.add(stack, beacon);
  } else if (theme === 'harbor_port') {
    // Dark harbor bay water beyond the south & east seawalls
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(340, 340), ctx.mats.oceanWaterMat);
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(0, -1.2, 110);
    ctx.mapGroup.add(sea);

    // Towering Steel A-Frame Port Gantry Cranes outside perimeter
    const craneMat = new THREE.MeshStandardMaterial({ color: 0xb8562b, roughness: 0.55, metalness: 0.65 });
    for (const [cx, cz, rot] of [[-46, -24, 0.3], [48, 12, -0.4], [-38, 48, 0.8]]) {
      const cg = new THREE.Group();
      cg.position.set(cx, 0, cz);
      cg.rotation.y = rot;
      // 4 slim steel A-frame legs instead of a solid pillar
      for (const lx of [-2.4, 2.4]) {
        for (const lz of [-2.8, 2.8]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.52, 27, 8), craneMat);
          leg.position.set(lx, 13.5, lz);
          leg.rotation.z = lx > 0 ? 0.06 : -0.06;
          cg.add(leg);
        }
      }
      // Upper steel gantry rails, cab & counterweight jib
      const boom = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.8, 38), craneMat);
      boom.position.set(0, 27.2, 0);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.4, 4.2), ctx.mats.steelDark);
      cab.position.set(0, 24.5, -4);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff4522 }));
      beacon.position.set(0, 29.0, 0);
      cg.add(boom, cab, beacon);
      ctx.mapGroup.add(cg);
    }

    // Moored Freighter Ship Hull Silhouette beyond the East Dock
    const ship = new THREE.Group();
    ship.position.set(62, 0.5, 18);
    const hull = new THREE.Mesh(new THREE.BoxGeometry(16, 8, 68), ctx.mats.steelDark);
    hull.position.y = 3.5;
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(13, 12, 10), ctx.mats.concreteWall);
    bridge.position.set(0, 12, 24);
    ship.add(hull, bridge);
    for (let z = -20; z <= 10; z += 10) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(11, 5.5, 8.6), z % 20 === 0 ? ctx.mats.containerRust : ctx.mats.containerNavy);
      c.position.set(0, 10.2, z);
      ship.add(c);
    }
    ctx.mapGroup.add(ship);
  } else if (theme === 'desert_oasis') {
    // Mudbrick town silhouettes & rocky mesa cliffs around the desert outpost
    for (const [mx, mz, w, h, d] of [
      [-60, -56, 28, 12, 20],
      [62, -52, 24, 15, 22],
      [-64, 54, 22, 11, 24],
      [60, 58, 28, 14, 18],
      [0, -76, 38, 10, 16],
    ]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), ctx.mats.sandstoneWall);
      b.position.set(mx, h * 0.5 - 0.5, mz);
      ctx.mapGroup.add(b);
    }
    // Desert date palm trees outside perimeter walls
    for (const [px, pz, ph] of [
      [-30, -34, 8.5],
      [32, -32, 7.6],
      [-31, 30, 8.2],
      [33, 33, 9.0],
      [-38, 0, 7.8],
      [38, 4, 8.4],
    ]) {
      addPalmTree(ctx, px, pz, ph);
    }
    // Exterior Dish Radar Tower
    const dishMast = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.1, 22, 10), ctx.mats.steelBeam);
    dishMast.position.set(42, 10, -45);
    const dish = new THREE.Mesh(new THREE.SphereGeometry(4.2, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.42), ctx.mats.concreteWall);
    dish.position.set(42, 21, -43);
    dish.rotation.x = Math.PI * 0.65;
    ctx.mapGroup.add(dishMast, dish);
  }
}
