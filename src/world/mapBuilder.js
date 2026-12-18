import * as THREE from 'three';
import {
  addSolidBox,
  addJerseyBarrier,
  addSandbagWall,
  addTacticalVehicle,
  addOilDrum,
  addCableSpool,
  addConcretePipe,
  addQuonsetArchRoof,
  addPalmTree,
  addLayeredSurroundings,
} from './envProps.js';

export const MAP_CATALOG = {
  sector7: {
    id: 'sector7',
    name: 'SECTOR-7 COMPOUND',
    tag: 'DUSK INDUSTRIAL',
    desc: 'Warehouse vs brick overwatch, sunset mountain horizon, refinery silos & armored mid cover.',
    fogHex: 0x6b6761,
    fogDensity: 0.0072,
    sunColor: 0xffe1bd,
    sunIntensity: 3.2,
    skyTop: 0x2c3f57,
    skyMid: 0x6d7d8f,
    skyHorizon: 0xdba26d,
    floorMatKey: 'asphaltFloor',
    surroundTheme: 'dusk_industrial',
  },
  rustyard: {
    id: 'rustyard',
    name: 'MONSOON CARGO PORT',
    tag: 'HARBOR QUONSET',
    desc: 'Wet rain-slicked dockyard tarmac, curved Quonset hangar, gantry cranes & offshore freighter.',
    fogHex: 0x3b4856,
    fogDensity: 0.0085,
    sunColor: 0xc2d8f0,
    sunIntensity: 2.6,
    skyTop: 0x1a2634,
    skyMid: 0x3d5166,
    skyHorizon: 0x7c90a3,
    floorMatKey: 'wetPortFloor',
    surroundTheme: 'harbor_port',
  },
  sandstorm: {
    id: 'sandstorm',
    name: 'AL-QADIM OUTPOST',
    tag: 'DESERT OASIS',
    desc: 'Sunlit sandstone kasbah fort, crenellated battlements, date palms & desert convoy MRAP.',
    fogHex: 0xd9ba93,
    fogDensity: 0.0046,
    sunColor: 0xfff3d4,
    sunIntensity: 3.7,
    skyTop: 0x5c8fc2,
    skyMid: 0x9ec0de,
    skyHorizon: 0xf0d2aa,
    floorMatKey: 'desertFloor',
    surroundTheme: 'desert_oasis',
  },
};

/**
 * Multi-Map 3D Tactical Arena Builder.
 * Supports seamless switching between Sector-7 Compound, Monsoon Cargo Port, and Al-Qadim Outpost,
 * exposing colliders, smooth stair ramps, Armory stations, dynamic radar rectangles, and 3D A* nav graphs.
 */
export class MapWorld {
  constructor(scene, mats, initialMapId = 'sector7') {
    this.scene = scene;
    this.mats = mats;
    this.mapGroup = new THREE.Group();
    this.scene.add(this.mapGroup);

    this.colliders = [];
    this.ramps = [];
    this.dynamicColliders = [];
    this.shootables = [];
    this.flickerLights = [];
    this.navNodes = [];
    this.armoryStations = [];
    this.radarFeatures = [];
    this.overtimeFlagMesh = null;
    this.overtimeRingMesh = null;
    this.overtimeZone = { x: 0, y: 0.35, z: 0, radius: 3.4 };

    this.spawns = {
      alpha: new THREE.Vector3(0, 0, -21.0),
      bravo: new THREE.Vector3(0, 0, 20.0),
    };

    this.mapId = 'sector7';
    this.loadMap(initialMapId);
  }

  /**
   * Rebuilds the 3D geometry, collision volumes, nav graph, and sky atmosphere for the chosen map.
   */
  loadMap(mapId = 'sector7') {
    const cfg = MAP_CATALOG[mapId] || MAP_CATALOG.sector7;
    this.mapId = cfg.id;

    // Clear previous map objects without destroying Player/AI/FX scene nodes
    this.mapGroup.clear();
    this.colliders = [];
    this.ramps = [];
    this.dynamicColliders = [];
    this.shootables = [];
    this.flickerLights = [];
    this.navNodes = [];
    this.armoryStations = [];
    this.radarFeatures = [];
    this.overtimeFlagMesh = null;
    this.overtimeRingMesh = null;

    if (this.scene.fog) {
      this.scene.fog.color.setHex(cfg.fogHex);
      this.scene.fog.density = cfg.fogDensity;
    }

    this._buildSkyDome(cfg);
    addLayeredSurroundings(this, cfg.surroundTheme);
    this._buildGroundAndPerimeter(cfg);

    if (cfg.id === 'rustyard') {
      this._buildRustyardArena();
    } else if (cfg.id === 'sandstorm') {
      this._buildSandstormArena();
    } else {
      this._buildSector7Arena();
    }

    this._buildOvertimeObjective();
    return cfg;
  }

  _addSolidBox(w, h, d, x, y, z, mat, surface = 'concrete', opts = {}) {
    return addSolidBox(this, w, h, d, x, y, z, mat, surface, opts);
  }

  _addWallWithOpeningX({ z, xStart, xEnd, yBase = 0, height = 3.6, thickness = 0.4, mat, surface = 'concrete', openX1 = null, openX2 = null, sillH = 0, headY = null }) {
    if (openX1 === null || openX2 === null) {
      return this._addSolidBox(xEnd - xStart, height, thickness, (xStart + xEnd) * 0.5, yBase, z, mat, surface);
    }
    if (openX1 > xStart) {
      const lw = openX1 - xStart;
      this._addSolidBox(lw, height, thickness, xStart + lw * 0.5, yBase, z, mat, surface);
    }
    if (xEnd > openX2) {
      const rw = xEnd - openX2;
      this._addSolidBox(rw, height, thickness, openX2 + rw * 0.5, yBase, z, mat, surface);
    }
    const ow = openX2 - openX1;
    const ox = (openX1 + openX2) * 0.5;
    if (sillH > 0.01) {
      this._addSolidBox(ow, sillH, thickness, ox, yBase, z, mat, surface);
      this._addSolidBox(ow + 0.16, 0.08, thickness + 0.16, ox, yBase + sillH, z, this.mats.steelBeam, 'metal', { castShadow: false });
    }
    const topY = yBase + height;
    const lintelBottom = headY ?? topY;
    if (topY - lintelBottom > 0.05) {
      this._addSolidBox(ow, topY - lintelBottom, thickness, ox, lintelBottom, z, mat, surface);
      this._addSolidBox(ow + 0.2, 0.12, thickness + 0.12, ox, lintelBottom - 0.06, z, this.mats.steelBeam, 'metal', { castShadow: false });
    }
  }

  _addStaircase({ x, width, zStart, zEnd, yStart, yEnd, steps = 14, railLeft = true, railRight = true }) {
    const dz = zEnd - zStart;
    const dy = yEnd - yStart;
    const stepD = Math.abs(dz) / steps;
    const stepH = dy / steps;

    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      const tz = zStart + dz * t;
      const ty = yStart + dy * (i / steps);
      const tread = new THREE.Mesh(new THREE.BoxGeometry(width, 0.09, stepD * 1.05), this.mats.steelDark);
      tread.position.set(x, ty + stepH * 0.85, tz);
      tread.receiveShadow = true;
      tread.userData.surfaceType = 'metal';
      this.mapGroup.add(tread);
      this.shootables.push(tread);

      if (i === 0 || i === steps - 1) {
        const lip = new THREE.Mesh(new THREE.BoxGeometry(width, 0.03, 0.07), this.mats.hazard);
        lip.position.set(x, ty + stepH * 0.92, tz + Math.sign(dz) * stepD * 0.42);
        this.mapGroup.add(lip);
      }
    }

    const slopeLen = Math.hypot(dz, dy);
    const angle = Math.atan2(dy, dz);
    for (const side of [-1, 1]) {
      const stringer = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.22, slopeLen), this.mats.steelBeam);
      stringer.position.set(x + side * (width * 0.5 + 0.04), (yStart + yEnd) * 0.5 + 0.05, (zStart + zEnd) * 0.5);
      stringer.rotation.x = -angle;
      stringer.castShadow = true;
      this.mapGroup.add(stringer);

      if ((side === -1 && railLeft) || (side === 1 && railRight)) {
        const railTop = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, slopeLen), this.mats.hazard);
        railTop.position.set(x + side * (width * 0.5 + 0.04), (yStart + yEnd) * 0.5 + 1.02, (zStart + zEnd) * 0.5);
        railTop.rotation.x = -angle;
        this.mapGroup.add(railTop);
        for (let p = 0; p <= 3; p++) {
          const frac = p / 3;
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.0, 0.06), this.mats.steelBeam);
          post.position.set(x + side * (width * 0.5 + 0.04), yStart + dy * frac + 0.5, zStart + dz * frac);
          this.mapGroup.add(post);
        }
      }
    }

    if (railLeft) {
      this.colliders.push({
        minX: x - width * 0.5 - 0.14, maxX: x - width * 0.5, minY: yStart, maxY: yEnd + 1.1,
        minZ: Math.min(zStart, zEnd), maxZ: Math.max(zStart, zEnd), surface: 'metal',
      });
    }
    if (railRight) {
      this.colliders.push({
        minX: x + width * 0.5, maxX: x + width * 0.5 + 0.14, minY: yStart, maxY: yEnd + 1.1,
        minZ: Math.min(zStart, zEnd), maxZ: Math.max(zStart, zEnd), surface: 'metal',
      });
    }

    this.ramps.push({
      minX: x - width * 0.5,
      maxX: x + width * 0.5,
      minZ: Math.min(zStart, zEnd) - 0.35,
      maxZ: Math.max(zStart, zEnd) + 0.35,
      axis: 'z',
      startCoord: zStart,
      endCoord: zEnd,
      startY: yStart,
      endY: yEnd,
      surface: 'metal',
    });
  }

  _buildSkyDome(cfg) {
    const skyGeo = new THREE.SphereGeometry(260, 32, 20);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(cfg.skyTop) },
        midColor: { value: new THREE.Color(cfg.skyMid) },
        horizonColor: { value: new THREE.Color(cfg.skyHorizon) },
        sunDir: { value: new THREE.Vector3(0.55, 0.38, -0.74).normalize() },
      },
      vertexShader: `
        varying vec3 vWorld;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorld = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 horizonColor;
        uniform vec3 sunDir;
        varying vec3 vWorld;
        void main() {
          vec3 d = normalize(vWorld);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.24, h));
          col = mix(col, topColor, smoothstep(0.24, 0.78, h));
          float sunDot = max(dot(d, sunDir), 0.0);
          col += vec3(1.0, 0.74, 0.46) * pow(sunDot, 22.0) * 0.42;
          col += vec3(1.0, 0.90, 0.74) * pow(sunDot, 240.0) * 0.85;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.mapGroup.add(new THREE.Mesh(skyGeo, skyMat));
  }

  _buildGroundAndPerimeter(cfg) {
    const floorMat = this.mats[cfg.floorMatKey] || this.mats.asphaltFloor;
    const floorSize = cfg.id === 'harbor_port' || cfg.id === 'rustyard' ? 96 : 120;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(floorSize, floorSize), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.userData.surfaceType = 'concrete';
    this.mapGroup.add(floor);
    this.shootables.push(floor);

    const wallMat = cfg.id === 'sandstorm' ? this.mats.sandstoneWall : this.mats.concreteWall;
    const W = 22.5;
    const L = 27.5;
    this._addSolidBox(0.7, 2.2, L * 2, -W, 0, 0, wallMat, 'concrete');
    this._addSolidBox(0.7, 2.2, L * 2, W, 0, 0, wallMat, 'concrete');
    this._addSolidBox(W * 2, 3.2, 0.8, 0, 0, -L, wallMat, 'concrete');
    this._addSolidBox(W * 2, 3.2, 0.8, 0, 0, L, wallMat, 'concrete');

    if (cfg.id !== 'sandstorm') {
      const fenceGeo = new THREE.PlaneGeometry(L * 2, 2.4);
      const fUv = fenceGeo.attributes.uv;
      for (let i = 0; i < fUv.count; i++) {
        fUv.setXY(i, fUv.getX(i) * 10, fUv.getY(i));
      }
      for (const side of [-1, 1]) {
        const fence = new THREE.Mesh(fenceGeo, this.mats.chainlink);
        fence.rotation.y = Math.PI / 2;
        fence.position.set(side * (W - 0.1), 3.4, 0);
        this.mapGroup.add(fence);
        for (let pz = -24; pz <= 24; pz += 8) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.5, 0.14), this.mats.steelBeam);
          post.position.set(side * (W - 0.1), 3.4, pz);
          this.mapGroup.add(post);
        }
        this.colliders.push({
          minX: side * W - 0.4, maxX: side * W + 0.4, minY: 2.2, maxY: 6.0, minZ: -L, maxZ: L, surface: 'metal',
        });
      }
    } else {
      // Crenellated fortress battlements & guard posts atop desert walls
      for (const side of [-1, 1]) {
        for (let pz = -24; pz <= 24; pz += 4.5) {
          this._addSolidBox(0.7, 0.9, 2.2, side * W, 2.2, pz, wallMat, 'concrete');
        }
        this.colliders.push({
          minX: side * W - 0.4, maxX: side * W + 0.4, minY: 2.2, maxY: 6.0, minZ: -L, maxZ: L, surface: 'concrete',
        });
      }
    }

    for (const [fx, fz] of [[-20.5, -25.5], [20.5, -25.5], [-20.5, 25.5], [20.5, 25.5]]) {
      this._addSolidBox(0.45, 9.5, 0.45, fx, 0, fz, this.mats.steelBeam, 'metal', { noShoot: true });
      const head = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.6, 0.5), this.mats.steelBeam);
      head.position.set(fx, 9.6, fz);
      head.lookAt(0, 0, 0);
      this.mapGroup.add(head);
      const bulb = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.36), this.mats.lampEmissive);
      bulb.position.set(0, 0, 0.27);
      head.add(bulb);
    }
  }

  _addArmoryStation(x, y, z, rotY, side) {
    const grp = new THREE.Group();
    grp.position.set(x, y, z);
    grp.rotation.y = rotY;

    const bench = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.92, 0.95), this.mats.steelDark);
    bench.position.y = 0.46;
    bench.castShadow = true;
    bench.receiveShadow = true;
    bench.userData.surfaceType = 'metal';
    grp.add(bench);
    this.shootables.push(bench);

    const trim = new THREE.Mesh(new THREE.BoxGeometry(3.44, 0.08, 0.99), this.mats.hazard);
    trim.position.y = 0.90;
    grp.add(trim);

    const board = new THREE.Mesh(new THREE.BoxGeometry(3.3, 1.35, 0.12), this.mats.steelBeam);
    board.position.set(0, 1.58, -0.38);
    board.userData.surfaceType = 'metal';
    grp.add(board);
    this.shootables.push(board);

    const signCanvas = document.createElement('canvas');
    signCanvas.width = 512;
    signCanvas.height = 96;
    const sctx = signCanvas.getContext('2d');
    sctx.fillStyle = '#0f1620';
    sctx.fillRect(0, 0, 512, 96);
    sctx.fillStyle = side === 'alpha' ? '#3ee8ff' : '#ff9f2e';
    sctx.fillRect(0, 0, 512, 8);
    sctx.fillRect(0, 88, 512, 8);
    sctx.fillStyle = '#f4f7fb';
    sctx.font = 'bold 21px Segoe UI, sans-serif';
    sctx.textAlign = 'center';
    sctx.fillText('GUN SECTION // [3] AR  [4] SMG  [5] SNIPER', 256, 44);
    sctx.fillStyle = '#82bfff';
    sctx.font = 'bold 17px monospace';
    sctx.fillText('[6] KEVLAR VEST (+50 ARMOR) & AMMO', 256, 74);
    const signTex = new THREE.CanvasTexture(signCanvas);
    signTex.colorSpace = THREE.SRGBColorSpace;
    const signBoard = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 0.42), new THREE.MeshBasicMaterial({ map: signTex }));
    signBoard.position.set(0, 2.22, -0.30);
    grp.add(signBoard);

    const placePart = (parent, geo, mat, px = 0, py = 0, pz = 0, rz = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(px, py, pz);
      if (rz) m.rotation.z = rz;
      parent.add(m);
      return m;
    };

    // 3 Mounted Weapons (AR, SMG, AX-50) + Sculpted Plate Carrier + Helmet
    const ar = new THREE.Group();
    ar.position.set(-0.98, 1.72, -0.26);
    ar.rotation.z = 0.06;
    placePart(ar, new THREE.BoxGeometry(0.42, 0.075, 0.055), this.mats.gunFDE);
    placePart(ar, new THREE.BoxGeometry(0.28, 0.06, 0.05), this.mats.gunMetal, 0.30, 0, 0);
    placePart(ar, new THREE.BoxGeometry(0.20, 0.09, 0.048), this.mats.gunPolymer, -0.28, -0.01, 0);
    placePart(ar, new THREE.BoxGeometry(0.07, 0.16, 0.04), this.mats.gunFDE, 0.06, -0.10, 0, 0.18);
    placePart(ar, new THREE.CylinderGeometry(0.015, 0.015, 0.30, 8), this.mats.gunMetal, 0.50, 0, 0, Math.PI / 2);
    grp.add(ar);

    const smg = new THREE.Group();
    smg.position.set(-0.02, 1.44, -0.26);
    smg.rotation.z = 0.06;
    placePart(smg, new THREE.BoxGeometry(0.36, 0.075, 0.055), this.mats.gunMetal);
    placePart(smg, new THREE.CylinderGeometry(0.028, 0.028, 0.28, 10), this.mats.gunPolymer, 0.30, 0, 0, Math.PI / 2);
    placePart(smg, new THREE.BoxGeometry(0.045, 0.18, 0.035), this.mats.gunMetal, 0.06, -0.11, 0, 0.22);
    grp.add(smg);

    const snp = new THREE.Group();
    snp.position.set(0.68, 1.78, -0.26);
    snp.rotation.z = -0.04;
    placePart(snp, new THREE.BoxGeometry(0.62, 0.09, 0.06), this.mats.gunFDE);
    placePart(snp, new THREE.CylinderGeometry(0.017, 0.017, 0.60, 8), this.mats.gunMetal, 0.56, 0, 0, Math.PI / 2);
    placePart(snp, new THREE.CylinderGeometry(0.032, 0.028, 0.30, 12), this.mats.gunMetal, 0.02, 0.085, 0, Math.PI / 2);
    grp.add(snp);

    const vestGrp = new THREE.Group();
    vestGrp.position.set(1.18, 0.94, 0.10);
    vestGrp.rotation.y = -0.25;
    placePart(vestGrp, new THREE.BoxGeometry(0.42, 0.44, 0.24), this.mats.gunPolymer, 0, 0.24, 0);
    placePart(vestGrp, new THREE.BoxGeometry(0.32, 0.36, 0.27), this.mats.gunFDE, 0, 0.25, 0);
    placePart(
      vestGrp,
      new THREE.BoxGeometry(0.18, 0.05, 0.02),
      new THREE.MeshBasicMaterial({ color: side === 'alpha' ? 0x3ee8ff : 0xffaa33 }),
      0, 0.35, 0.145
    );
    for (const px of [-0.10, 0, 0.10]) {
      placePart(vestGrp, new THREE.CapsuleGeometry(0.04, 0.08, 4, 8), this.mats.sandbag, px, 0.16, 0.15);
    }
    grp.add(vestGrp);

    const helm = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), this.mats.gunFDE);
    helm.position.set(0.68, 1.00, 0.18);
    grp.add(helm);

    this.mapGroup.add(grp);

    const absCos = Math.abs(Math.cos(rotY));
    const absSin = Math.abs(Math.sin(rotY));
    const bx = 3.4 * absCos + 1.0 * absSin;
    const bz = 3.4 * absSin + 1.0 * absCos;
    this.colliders.push({
      minX: x - bx * 0.5, maxX: x + bx * 0.5, minY: y, maxY: y + 1.0,
      minZ: z - bz * 0.5, maxZ: z + bz * 0.5, surface: 'metal',
    });
    this.armoryStations.push({ x, y, z, side });
  }

  _addWalkThroughContainer(cx, cz, mat) {
    const w = 3.0;
    const h = 2.9;
    const len = 8.4;
    const wallT = 0.16;
    this._addSolidBox(w, 0.12, len, cx, 0, cz, this.mats.steelDark, 'metal');
    this._addSolidBox(wallT, h, len, cx - w * 0.5 + wallT * 0.5, 0, cz, mat, 'metal');
    this._addSolidBox(wallT, h, len, cx + w * 0.5 - wallT * 0.5, 0, cz, mat, 'metal');
    this._addSolidBox(w, 0.16, len, cx, h - 0.16, cz, mat, 'metal');
    // Structural steel corner castings & top header bars
    for (const endSign of [-1, 1]) {
      const endZ = cz + endSign * (len * 0.5);
      for (const sideSign of [-1, 1]) {
        const doorPivot = new THREE.Group();
        doorPivot.position.set(cx + sideSign * (w * 0.48), 0, endZ);
        doorPivot.rotation.y = endSign * sideSign * -0.78;
        const door = new THREE.Mesh(new THREE.BoxGeometry(0.1, h - 0.18, 1.35), mat);
        door.position.set(0, h * 0.5, endSign * 0.68);
        door.castShadow = true;
        door.receiveShadow = true;
        door.userData.surfaceType = 'metal';
        doorPivot.add(door);
        this.mapGroup.add(doorPivot);
        this.shootables.push(door);
      }
      this._addSolidBox(w, 0.25, 0.25, cx, h - 0.25, endZ, this.mats.steelBeam, 'metal', { noCollide: true });
    }
  }

  _addCageLamp(lx, ly, lz, intensity, flicker = false) {
    const fixture = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.42, 0.3, 10), this.mats.steelBeam);
    fixture.position.set(lx, ly, lz);
    this.mapGroup.add(fixture);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), this.mats.lampEmissive);
    bulb.position.set(lx, ly - 0.12, lz);
    this.mapGroup.add(bulb);
    const pt = new THREE.PointLight(0xffbd75, intensity, 15, 1.6);
    pt.position.set(lx, ly - 0.35, lz);
    this.mapGroup.add(pt);
    if (flicker) this.flickerLights.push({ light: pt, base: intensity, phase: lx + lz });

    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(2.2, 3.4, 14, 1, true),
      new THREE.MeshBasicMaterial({
        map: this.mats.lightConeTex, transparent: true, opacity: 0.40, depthWrite: false,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      })
    );
    cone.position.set(lx, ly - 1.85, lz);
    this.mapGroup.add(cone);
  }

  _buildOvertimeObjective() {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 4.2, 10), this.mats.steelBeam);
    pole.position.set(0, 2.42, 0);
    pole.castShadow = true;
    this.mapGroup.add(pole);
    this.overtimeFlagMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.4, 0.85),
      new THREE.MeshStandardMaterial({ color: 0xd97a26, roughness: 0.7, side: THREE.DoubleSide })
    );
    this.overtimeFlagMesh.position.set(0.72, 4.05, 0);
    this.mapGroup.add(this.overtimeFlagMesh);

    const ringGeo = new THREE.RingGeometry(this.overtimeZone.radius - 0.12, this.overtimeZone.radius, 48);
    this.overtimeRingMesh = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: 0xffaa33, side: THREE.DoubleSide, transparent: true, opacity: 0.35 })
    );
    this.overtimeRingMesh.rotation.x = -Math.PI / 2;
    this.overtimeRingMesh.position.set(0, 0.34, 0);
    this.mapGroup.add(this.overtimeRingMesh);
  }

  /**
   * Connects a list of { x, y, z, tag } nav points cleanly with weighted 3D edges.
   */
  _wireNavPoints(pts, pairs) {
    this.navNodes = pts.map((p, i) => ({ id: i, x: p.x, y: p.y, z: p.z, tag: p.tag, neighbors: [] }));
    const byTag = new Map(this.navNodes.map((n) => [n.tag, n]));
    const link = (aTag, bTag) => {
      const a = byTag.get(aTag);
      const b = byTag.get(bTag);
      if (!a || !b) return;
      const d = Math.hypot(a.x - b.x, (a.y - b.y) * 1.4, a.z - b.z);
      a.neighbors.push({ id: b.id, cost: d });
      b.neighbors.push({ id: a.id, cost: d });
    };
    for (const [a, b] of pairs) link(a, b);
  }

  // =========================================================================
  // MAP 1: SECTOR-7 COMPOUND (Upgraded Dusk Industrial Base + Armored MRAP)
  // =========================================================================
  _buildSector7Arena() {
    this.radarFeatures = [
      [-12, 12, -24, -12, 'rgba(70, 96, 118, 0.48)'],
      [-11, 11, 12, 23, 'rgba(118, 76, 68, 0.48)'],
      [-13.5, -10.5, -4.5, 4.5, 'rgba(92, 110, 78, 0.72)'],
      [10.5, 13.5, -4.5, 4.5, 'rgba(66, 88, 112, 0.72)'],
      [-3.4, 3.4, -3.4, 3.4, 'rgba(210, 160, 70, 0.28)'],
    ];

    // Alpha Warehouse (North z: -24..-12)
    const aPad = new THREE.Mesh(new THREE.BoxGeometry(24.2, 0.14, 12.2), this.mats.concreteFloor);
    aPad.position.set(0, 0.05, -18.0);
    aPad.receiveShadow = true;
    aPad.userData.surfaceType = 'concrete';
    this.mapGroup.add(aPad);
    this.shootables.push(aPad);

    this._addSolidBox(24.4, 7.0, 0.5, 0, 0, -24.0, this.mats.concreteWall, 'concrete');
    this._addSolidBox(0.5, 7.0, 8.0, -12.0, 0, -20.0, this.mats.concreteWall, 'concrete');
    this._addSolidBox(0.5, 4.2, 2.6, -12.0, 2.8, -14.7, this.mats.concreteWall, 'concrete');
    this._addSolidBox(0.5, 7.0, 1.4, -12.0, 0, -12.7, this.mats.concreteWall, 'concrete');
    this._addSolidBox(0.5, 7.0, 8.0, 12.0, 0, -20.0, this.mats.concreteWall, 'concrete');
    this._addSolidBox(0.5, 4.2, 2.6, 12.0, 2.8, -14.7, this.mats.concreteWall, 'concrete');
    this._addSolidBox(0.5, 7.0, 1.4, 12.0, 0, -12.7, this.mats.concreteWall, 'concrete');

    this._addWallWithOpeningX({ z: -12.0, xStart: -12.0, xEnd: -3.2, yBase: 0, height: 3.6, thickness: 0.45, mat: this.mats.concreteWall, openX1: -9.0, openX2: -5.8, sillH: 1.02, headY: 2.55 });
    this._addWallWithOpeningX({ z: -12.0, xStart: -3.2, xEnd: 3.2, yBase: 0, height: 3.6, thickness: 0.45, mat: this.mats.concreteWall, openX1: -3.0, openX2: 3.0, sillH: 0, headY: 3.05 });
    this._addWallWithOpeningX({ z: -12.0, xStart: 3.2, xEnd: 12.0, yBase: 0, height: 3.6, thickness: 0.45, mat: this.mats.concreteWall, openX1: 5.8, openX2: 9.0, sillH: 1.02, headY: 2.55 });
    const shutter = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 6.1, 14), this.mats.steelDark);
    shutter.rotation.z = Math.PI / 2;
    shutter.position.set(0, 3.18, -11.75);
    this.mapGroup.add(shutter);
    this._addSolidBox(6.2, 0.16, 0.56, 0, 3.05, -12.0, this.mats.hazard, 'metal', { noCollide: true });

    this._addWallWithOpeningX({ z: -12.0, xStart: -12.0, xEnd: 0, yBase: 3.6, height: 3.4, thickness: 0.45, mat: this.mats.concreteWall, openX1: -8.8, openX2: -3.4, sillH: 0.96, headY: 6.2 });
    this._addWallWithOpeningX({ z: -12.0, xStart: 0, xEnd: 12.0, yBase: 3.6, height: 3.4, thickness: 0.45, mat: this.mats.concreteWall, openX1: 3.4, openX2: 8.8, sillH: 0.96, headY: 6.2 });

    this._addSolidBox(4.3, 0.25, 4.2, -9.65, 3.35, -21.7, this.mats.roofDeck, 'metal');
    this._addSolidBox(19.3, 0.25, 5.8, 2.15, 3.35, -15.1, this.mats.roofDeck, 'metal');
    this._addSolidBox(4.3, 0.25, 1.6, -9.65, 3.35, -18.8, this.mats.roofDeck, 'metal');
    this._addStaircase({ x: -9.9, width: 2.8, zStart: -12.8, zEnd: -19.4, yStart: 0.1, yEnd: 3.6, steps: 14, railLeft: false, railRight: true });

    this._addSolidBox(18.8, 0.1, 0.1, 2.05, 4.5, -17.95, this.mats.hazard, 'metal', { noCollide: true, castShadow: false });
    this.colliders.push({ minX: -7.4, maxX: 11.5, minY: 3.6, maxY: 4.6, minZ: -18.05, maxZ: -17.85, surface: 'metal' });
    this._addSolidBox(24.4, 0.25, 5.2, 0, 7.0, -21.4, this.mats.roofDeck, 'metal');
    this._addSolidBox(24.4, 0.25, 3.8, 0, 7.0, -13.9, this.mats.roofDeck, 'metal');
    for (let tx = -10; tx <= 10; tx += 5) {
      this._addSolidBox(0.28, 0.35, 12.2, tx, 6.72, -18.0, this.mats.steelBeam, 'metal', { noCollide: true, castShadow: false });
    }
    this._addSolidBox(0.75, 3.4, 0.75, -4.4, 0, -17.5, this.mats.concreteWall, 'concrete');
    this._addSolidBox(0.75, 3.4, 0.75, 4.4, 0, -17.5, this.mats.concreteWall, 'concrete');
    addCableSpool(this, 6.2, 0.12, -20.4);
    addOilDrum(this, 7.4, 0.12, -20.2, 0x3b4d3e);
    addSandbagWall(this, 2.4, -13.6, 2.4, Math.PI / 2, 3.6, 3);
    this._addCageLamp(-4.5, 6.4, -15.5, 12, true);
    this._addCageLamp(4.5, 6.4, -15.5, 12, false);
    this._addCageLamp(0, 3.1, -20.5, 10, false);
    this._addArmoryStation(-4.2, 0.12, -22.5, 0, 'alpha');

    // Bravo Overwatch (South z: +12..+23)
    const bPad = new THREE.Mesh(new THREE.BoxGeometry(22.2, 0.14, 11.2), this.mats.concreteFloor);
    bPad.position.set(0, 0.05, 17.5);
    bPad.receiveShadow = true;
    bPad.userData.surfaceType = 'concrete';
    this.mapGroup.add(bPad);
    this.shootables.push(bPad);

    this._addWallWithOpeningX({ z: 12.0, xStart: -11.0, xEnd: -2.4, yBase: 0, height: 3.6, thickness: 0.45, mat: this.mats.brickWall, surface: 'brick', openX1: -8.4, openX2: -5.2, sillH: 1.0, headY: 2.5 });
    this._addWallWithOpeningX({ z: 12.0, xStart: -2.4, xEnd: 2.4, yBase: 0, height: 3.6, thickness: 0.45, mat: this.mats.brickWall, surface: 'brick', openX1: -2.2, openX2: 2.2, sillH: 0, headY: 2.85 });
    this._addWallWithOpeningX({ z: 12.0, xStart: 2.4, xEnd: 11.0, yBase: 0, height: 3.6, thickness: 0.45, mat: this.mats.brickWall, surface: 'brick', openX1: 5.2, openX2: 8.4, sillH: 1.0, headY: 2.5 });

    this._addSolidBox(0.48, 3.6, 3.0, -11.0, 0, 13.5, this.mats.brickWall, 'brick');
    this._addSolidBox(0.48, 0.9, 2.5, -11.0, 2.7, 16.25, this.mats.brickWall, 'brick');
    this._addSolidBox(0.48, 3.6, 5.5, -11.0, 0, 20.25, this.mats.brickWall, 'brick');
    this._addSolidBox(0.48, 3.6, 3.0, 11.0, 0, 13.5, this.mats.brickWall, 'brick');
    this._addSolidBox(0.48, 0.9, 2.5, 11.0, 2.7, 16.25, this.mats.brickWall, 'brick');
    this._addSolidBox(0.48, 3.6, 5.5, 11.0, 0, 20.25, this.mats.brickWall, 'brick');
    this._addSolidBox(22.4, 4.75, 0.5, 0, 0, 23.0, this.mats.brickWall, 'brick');
    this._addSolidBox(22.2, 0.25, 11.2, 0, 3.35, 17.5, this.mats.concreteFloor, 'concrete');

    this._addSolidBox(6.8, 1.12, 0.35, -7.6, 3.6, 12.0, this.mats.concreteWall, 'concrete');
    this._addSolidBox(5.4, 0.95, 0.35, 0, 3.6, 12.0, this.mats.concreteWall, 'concrete');
    this._addSolidBox(6.8, 1.12, 0.35, 7.6, 3.6, 12.0, this.mats.concreteWall, 'concrete');
    this._addSolidBox(0.35, 1.12, 11.2, -11.0, 3.6, 17.5, this.mats.concreteWall, 'concrete');
    this._addSolidBox(0.35, 1.12, 7.8, 11.0, 3.6, 15.9, this.mats.concreteWall, 'concrete');
    this._addSolidBox(2.8, 0.24, 3.2, 12.4, 3.35, 21.4, this.mats.steelDark, 'metal');
    this._addStaircase({ x: 12.4, width: 2.5, zStart: 13.0, zEnd: 19.8, yStart: 0.08, yEnd: 3.6, steps: 14, railLeft: true, railRight: true });

    this._addSolidBox(2.6, 1.55, 2.2, -4.8, 3.6, 17.5, this.mats.steelDark, 'metal');
    addSandbagWall(this, 4.8, 16.5, 2.6, Math.PI / 2, 3.6, 3);
    addSandbagWall(this, -3.5, 16.2, 2.4, Math.PI / 2, 0.12, 3);
    addCableSpool(this, 3.5, 0.12, 16.2);
    this._addCageLamp(0, 3.0, 17.5, 11, true);
    this._addArmoryStation(4.2, 0.12, 21.5, Math.PI, 'bravo');

    // Realistic Non-Box Courtyard (Armored 4x4 Vehicles + Sandbags + Jersey Barriers + Pipes + Guard Bunker)
    this._addWalkThroughContainer(-12.0, 0, this.mats.containerOlive);
    this._addWalkThroughContainer(12.0, 0, this.mats.containerNavy);
    addConcretePipe(this, -14.6, 0, 1.8, 0.72, 2.8, Math.PI / 2);
    this._addSolidBox(1.8, 1.8, 1.8, -14.5, 0, -1.6, this.mats.woodCrate, 'wood');
    addConcretePipe(this, 14.6, 0, -1.8, 0.72, 2.8, Math.PI / 2);
    this._addSolidBox(1.8, 1.8, 1.8, 14.5, 0, 1.6, this.mats.woodCrate, 'wood');

    // Raised stepped octagonal/circular central objective platform
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.2, 0.32, 16), this.mats.concreteFloor);
    plinth.position.set(0, 0.16, 0);
    plinth.receiveShadow = true;
    plinth.userData.surfaceType = 'concrete';
    this.mapGroup.add(plinth);
    this.shootables.push(plinth);
    this.colliders.push({ minX: -3.6, maxX: 3.6, minY: 0, maxY: 0.32, minZ: -3.6, maxZ: 3.6, surface: 'concrete' });

    // Trapezoidal Jersey Barriers & Curved Sandbag Walls
    addJerseyBarrier(this, -3.8, -6.2, 3.4, 0.22);
    addJerseyBarrier(this, 3.8, -6.2, 3.4, -0.22);
    addJerseyBarrier(this, -3.8, 6.2, 3.4, -0.22);
    addJerseyBarrier(this, 3.8, 6.2, 3.4, 0.22);

    // Tactical Armored Vehicles flanking center courtyard instead of square crates
    addTacticalVehicle(this, -6.8, -1.2, 0.32, 'olive');
    addTacticalVehicle(this, 6.8, 1.2, -2.82, 'olive');
    addSandbagWall(this, 0, -2.8, 2.4, Math.PI / 2, 0.32, 3);
    addSandbagWall(this, 0, 2.8, 2.4, Math.PI / 2, 0.32, 3);

    addOilDrum(this, -8.8, 0, -7.2, 0x7c3626);
    addOilDrum(this, -8.0, 0, -7.8, 0x3b4d3e);
    addOilDrum(this, 8.8, 0, 7.2, 0x7c3626);
    addOilDrum(this, 8.0, 0, 7.8, 0x3b4d3e);

    // West Flank Covered Concrete Loading Canopy + Sandbags
    this._addSolidBox(4.4, 0.14, 6.4, -18.5, 0, 0, this.mats.concreteFloor, 'concrete', { castShadow: false });
    this._addSolidBox(4.6, 0.22, 6.6, -18.5, 3.25, 0, this.mats.roofDeck, 'metal');
    for (const pz of [-2.9, 2.9]) {
      this._addSolidBox(0.32, 3.25, 0.32, -16.5, 0, pz, this.mats.steelBeam, 'metal');
      this._addSolidBox(0.32, 3.25, 0.32, -20.5, 0, pz, this.mats.steelBeam, 'metal');
    }
    addSandbagWall(this, -16.5, -1.7, 2.2, 0, 0, 4);
    addSandbagWall(this, -16.5, 1.7, 2.2, 0, 0, 4);
    addCableSpool(this, -19.2, 0, 0);
    const westLamp = new THREE.PointLight(0xffb566, 9, 13, 1.7);
    westLamp.position.set(-18.5, 2.9, 0);
    this.mapGroup.add(westLamp);

    // East Flank Generator & Overhead Industrial Pipeline Yard
    this._addSolidBox(2.2, 1.55, 3.4, 19.2, 0, 0, this.mats.containerOlive, 'metal');
    this._addSolidBox(2.4, 0.16, 3.6, 19.2, 1.55, 0, this.mats.steelBeam, 'metal', { castShadow: false });
    for (const pz of [-3.5, 3.5]) this._addSolidBox(0.35, 3.4, 0.35, 17.5, 0, pz, this.mats.steelBeam, 'metal');
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 8.2, 12), this.mats.steelDark);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(17.5, 3.2, 0);
    pipe.castShadow = true;
    this.mapGroup.add(pipe);

    this._buildStandardNavGraph();
  }

  // =========================================================================
  // MAP 2: MONSOON CARGO PORT (Overcast Harbor Quonset Hangar + Dock Cranes)
  // =========================================================================
  _buildRustyardArena() {
    this.radarFeatures = [
      [-11, 11, -23.5, -12, 'rgba(62, 102, 128, 0.50)'],
      [-11, 11, 12, 23, 'rgba(130, 68, 52, 0.50)'],
      [-13.5, -10.5, -4.5, 4.5, 'rgba(106, 52, 39, 0.75)'],
      [10.5, 13.5, -4.5, 4.5, 'rgba(48, 63, 79, 0.75)'],
      [-4.2, 4.2, -3.5, 3.5, 'rgba(210, 160, 70, 0.28)'],
    ];

    // North Customs Port Tower (Alpha z: -23.5..-12)
    this._addSolidBox(22.2, 0.14, 11.4, 0, 0, -17.8, this.mats.concreteFloor, 'concrete', { castShadow: false });
    this._addSolidBox(22.4, 7.0, 0.5, 0, 0, -23.6, this.mats.steelDark, 'metal');
    this._addSolidBox(0.5, 7.0, 8.0, -11.2, 0, -19.6, this.mats.steelDark, 'metal');
    this._addSolidBox(0.5, 4.0, 3.0, -11.2, 3.0, -14.1, this.mats.steelDark, 'metal');
    this._addSolidBox(0.5, 7.0, 8.0, 11.2, 0, -19.6, this.mats.steelDark, 'metal');
    this._addSolidBox(0.5, 4.0, 3.0, 11.2, 3.0, -14.1, this.mats.steelDark, 'metal');

    this._addWallWithOpeningX({ z: -12.0, xStart: -11.2, xEnd: -3.0, yBase: 0, height: 3.6, thickness: 0.42, mat: this.mats.steelDark, surface: 'metal', openX1: -8.6, openX2: -5.2, sillH: 1.0, headY: 2.6 });
    this._addWallWithOpeningX({ z: -12.0, xStart: -3.0, xEnd: 3.0, yBase: 0, height: 3.6, thickness: 0.42, mat: this.mats.steelDark, surface: 'metal', openX1: -2.8, openX2: 2.8, sillH: 0, headY: 3.1 });
    this._addWallWithOpeningX({ z: -12.0, xStart: 3.0, xEnd: 11.2, yBase: 0, height: 3.6, thickness: 0.42, mat: this.mats.steelDark, surface: 'metal', openX1: 5.2, openX2: 8.6, sillH: 1.0, headY: 2.6 });

    // Port 2nd-floor Glass Observation Gallery + Staircase
    this._addSolidBox(18.0, 0.24, 5.4, 2.0, 3.35, -14.9, this.mats.roofDeck, 'metal');
    this._addSolidBox(4.4, 0.24, 5.0, -9.0, 3.35, -21.0, this.mats.roofDeck, 'metal');
    this._addStaircase({ x: -9.8, width: 2.6, zStart: -12.8, zEnd: -19.2, yStart: 0.1, yEnd: 3.6, steps: 14, railLeft: false, railRight: true });
    this._addSolidBox(22.4, 0.95, 0.35, 0, 3.6, -12.0, this.mats.concreteWall, 'concrete');
    this._addCageLamp(0, 6.2, -16.5, 13, false);
    this._addArmoryStation(-4.2, 0.12, -22.5, 0, 'alpha');

    // South Quonset Drydock Hangar (Bravo z: +12..+23) with Curved Semicircular Steel Arch Roof!
    this._addSolidBox(22.2, 0.14, 11.2, 0, 0, 17.5, this.mats.concreteFloor, 'concrete', { castShadow: false });
    this._addWallWithOpeningX({ z: 12.0, xStart: -11.0, xEnd: 11.0, yBase: 0, height: 3.5, thickness: 0.45, mat: this.mats.concreteWall, openX1: -3.2, openX2: 3.2, sillH: 0, headY: 3.1 });
    this._addSolidBox(0.5, 3.6, 5.0, -11.0, 0, 20.4, this.mats.concreteWall, 'concrete');
    this._addSolidBox(0.5, 3.6, 5.0, 11.0, 0, 20.4, this.mats.concreteWall, 'concrete');
    this._addSolidBox(22.4, 3.6, 0.5, 0, 0, 23.0, this.mats.concreteWall, 'concrete');
    addQuonsetArchRoof(this, 0, 3.4, 17.5, 22.0, 3.6, 11.0, this.mats.containerNavy, this.mats.steelBeam);
    // Exterior East Dock Staircase -> Rooftop Drydock Catwalk
    this._addSolidBox(5.5, 0.22, 10.6, 8.2, 3.4, 17.5, this.mats.steelDark, 'metal');
    this._addStaircase({ x: 12.4, width: 2.5, zStart: 13.0, zEnd: 19.8, yStart: 0.08, yEnd: 3.6, steps: 14, railLeft: true, railRight: true });
    addSandbagWall(this, 8.2, 12.2, 5.0, Math.PI / 2, 3.6, 3);
    this._addCageLamp(0, 5.8, 17.5, 12, true);
    this._addArmoryStation(4.2, 0.12, 21.5, Math.PI, 'bravo');

    // Dockyard Yard Courtyard (Containers + Culvert Pipes + Tactical Truck + Spools)
    this._addWalkThroughContainer(-12.0, 0, this.mats.containerRust);
    this._addWalkThroughContainer(12.0, 0, this.mats.containerNavy);
    addTacticalVehicle(this, -6.5, 2.0, -0.45, 'olive');
    addTacticalVehicle(this, 6.5, -2.0, 2.65, 'olive');
    addConcretePipe(this, -17.5, 0, -2.0, 0.85, 4.4, 0.2);
    addConcretePipe(this, 17.5, 0, 2.0, 0.85, 4.4, -0.2);
    addJerseyBarrier(this, -3.4, -6.5, 3.4, 0.15);
    addJerseyBarrier(this, 3.4, -6.5, 3.4, -0.15);
    addJerseyBarrier(this, -3.4, 6.5, 3.4, -0.15);
    addJerseyBarrier(this, 3.4, 6.5, 3.4, 0.15);
    addCableSpool(this, -17.2, 0, 5.5);
    addCableSpool(this, 17.2, 0, -5.5);
    addOilDrum(this, 0, 0.32, -2.7, 0x993524);
    addOilDrum(this, 0, 0.32, 2.7, 0x35536b);

    const dockPlinth = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.2, 0.32, 16), this.mats.concreteFloor);
    dockPlinth.position.set(0, 0.16, 0);
    dockPlinth.receiveShadow = true;
    this.mapGroup.add(dockPlinth);
    this.colliders.push({ minX: -3.6, maxX: 3.6, minY: 0, maxY: 0.32, minZ: -3.6, maxZ: 3.6, surface: 'concrete' });

    this._buildStandardNavGraph();
  }

  // =========================================================================
  // MAP 3: AL-QADIM OUTPOST (Sunlit Desert Kasbah Fort & Solar Station)
  // =========================================================================
  _buildSandstormArena() {
    this.radarFeatures = [
      [-12, 12, -24, -12, 'rgba(182, 146, 98, 0.48)'],
      [-11, 11, 12, 23, 'rgba(176, 126, 78, 0.48)'],
      [-13.5, -10.5, -4.5, 4.5, 'rgba(128, 108, 72, 0.70)'],
      [10.5, 13.5, -4.5, 4.5, 'rgba(84, 104, 120, 0.70)'],
      [-3.5, 3.5, -3.5, 3.5, 'rgba(210, 160, 70, 0.30)'],
    ];

    // North Sandstone Kasbah Fort (Alpha z: -24..-12)
    this._addSolidBox(24.0, 0.14, 12.0, 0, 0, -18.0, this.mats.sandstoneWall, 'concrete', { castShadow: false });
    this._addSolidBox(24.2, 6.8, 0.5, 0, 0, -24.0, this.mats.sandstoneWall, 'concrete');
    this._addSolidBox(0.5, 6.8, 8.0, -12.0, 0, -20.0, this.mats.sandstoneWall, 'concrete');
    this._addSolidBox(0.5, 6.8, 8.0, 12.0, 0, -20.0, this.mats.sandstoneWall, 'concrete');
    this._addWallWithOpeningX({ z: -12.0, xStart: -12.0, xEnd: -3.0, yBase: 0, height: 3.6, thickness: 0.45, mat: this.mats.sandstoneWall, openX1: -8.6, openX2: -5.4, sillH: 1.0, headY: 2.6 });
    this._addWallWithOpeningX({ z: -12.0, xStart: -3.0, xEnd: 3.0, yBase: 0, height: 3.6, thickness: 0.45, mat: this.mats.sandstoneWall, openX1: -2.8, openX2: 2.8, sillH: 0, headY: 3.0 });
    this._addWallWithOpeningX({ z: -12.0, xStart: 3.0, xEnd: 12.0, yBase: 0, height: 3.6, thickness: 0.45, mat: this.mats.sandstoneWall, openX1: 5.4, openX2: 8.6, sillH: 1.0, headY: 2.6 });

    // Kasbah battlements & timber pergola beams overhead
    this._addSolidBox(19.0, 0.24, 5.6, 2.0, 3.35, -15.0, this.mats.sandstoneWall, 'concrete');
    this._addSolidBox(4.4, 0.24, 5.0, -9.5, 3.35, -21.2, this.mats.sandstoneWall, 'concrete');
    this._addStaircase({ x: -9.9, width: 2.8, zStart: -12.8, zEnd: -19.4, yStart: 0.1, yEnd: 3.6, steps: 14, railLeft: false, railRight: true });
    for (let bx = -10; bx <= 10; bx += 2.8) {
      this._addSolidBox(0.24, 0.28, 12.0, bx, 6.6, -18.0, this.mats.woodCrate, 'wood', { noCollide: true });
    }
    this._addSolidBox(24.0, 0.95, 0.35, 0, 3.6, -12.0, this.mats.sandstoneWall, 'concrete');
    this._addArmoryStation(-4.2, 0.12, -22.5, 0, 'alpha');

    // South Solar Relay Station (Bravo z: +12..+23)
    this._addSolidBox(22.2, 0.14, 11.2, 0, 0, 17.5, this.mats.sandstoneWall, 'concrete', { castShadow: false });
    this._addWallWithOpeningX({ z: 12.0, xStart: -11.0, xEnd: -2.4, yBase: 0, height: 3.6, thickness: 0.45, mat: this.mats.sandstoneWall, openX1: -8.2, openX2: -5.2, sillH: 1.0, headY: 2.6 });
    this._addWallWithOpeningX({ z: 12.0, xStart: -2.4, xEnd: 2.4, yBase: 0, height: 3.6, thickness: 0.45, mat: this.mats.sandstoneWall, openX1: -2.2, openX2: 2.2, sillH: 0, headY: 2.9 });
    this._addWallWithOpeningX({ z: 12.0, xStart: 2.4, xEnd: 11.0, yBase: 0, height: 3.6, thickness: 0.45, mat: this.mats.sandstoneWall, openX1: 5.2, openX2: 8.2, sillH: 1.0, headY: 2.6 });
    this._addSolidBox(0.48, 3.6, 5.2, -11.0, 0, 19.8, this.mats.sandstoneWall, 'concrete');
    this._addSolidBox(0.48, 3.6, 5.2, 11.0, 0, 19.8, this.mats.sandstoneWall, 'concrete');
    this._addSolidBox(22.4, 4.7, 0.5, 0, 0, 23.0, this.mats.sandstoneWall, 'concrete');
    this._addSolidBox(22.2, 0.25, 11.2, 0, 3.35, 17.5, this.mats.sandstoneWall, 'concrete');
    this._addSolidBox(19.0, 0.95, 0.35, 0, 3.6, 12.0, this.mats.sandstoneWall, 'concrete');
    // Slanted Rooftop Photovoltaic Solar Arrays on Bravo Roof
    for (const sx of [-6.5, -1.5, 4.5]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.10, 2.2), this.mats.solarPanelMat);
      panel.position.set(sx, 4.15, 17.2);
      panel.rotation.x = 0.32;
      panel.castShadow = true;
      this.mapGroup.add(panel);
    }
    this._addSolidBox(2.8, 0.24, 3.2, 12.4, 3.35, 21.4, this.mats.steelDark, 'metal');
    this._addStaircase({ x: 12.4, width: 2.5, zStart: 13.0, zEnd: 19.8, yStart: 0.08, yEnd: 3.6, steps: 14, railLeft: true, railRight: true });
    this._addArmoryStation(4.2, 0.12, 21.5, Math.PI, 'bravo');

    // Desert Oasis Courtyard (Desert MRAP Convoy + Layered Sandbag Bunkers + Palm Trees + Aqueduct Pipes)
    this._addWalkThroughContainer(-12.0, 0, this.mats.containerOlive);
    this._addWalkThroughContainer(12.0, 0, this.mats.containerTan);
    addTacticalVehicle(this, -6.4, -1.6, 0.42, 'tan');
    addTacticalVehicle(this, 6.4, 1.6, -2.72, 'tan');
    addSandbagWall(this, -3.6, -6.4, 3.4, 0.22, 0, 4);
    addSandbagWall(this, 3.6, -6.4, 3.4, -0.22, 0, 4);
    addSandbagWall(this, -3.6, 6.4, 3.4, -0.22, 0, 4);
    addSandbagWall(this, 3.6, 6.4, 3.4, 0.22, 0, 4);
    addSandbagWall(this, -17.5, -2.0, 3.2, 0.1, 0, 4);
    addSandbagWall(this, 17.5, 2.0, 3.2, -0.1, 0, 4);
    addConcretePipe(this, -17.5, 0, 3.0, 0.78, 3.4, 0.15);
    addConcretePipe(this, 17.5, 0, -3.0, 0.78, 3.4, -0.15);

    addPalmTree(this, -19.2, -9.2, 7.6);
    addPalmTree(this, 19.2, 9.2, 8.0);

    const fountainBase = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.2, 0.32, 16), this.mats.sandstoneWall);
    fountainBase.position.set(0, 0.16, 0);
    fountainBase.receiveShadow = true;
    this.mapGroup.add(fountainBase);
    this.colliders.push({ minX: -3.6, maxX: 3.6, minY: 0, maxY: 0.32, minZ: -3.6, maxZ: 3.6, surface: 'concrete' });

    this._buildStandardNavGraph();
  }

  /**
   * Builds a clean 3D waypoint graph shared across the symmetric 3-lane 1v1 arena bounds.
   */
  _buildStandardNavGraph() {
    const pts = [
      { x: 0, y: 0.14, z: -20.5, tag: 'alpha_spawn' },
      { x: -5.5, y: 0.14, z: -14.5, tag: 'alpha_west_ground' },
      { x: 5.5, y: 0.14, z: -14.5, tag: 'alpha_east_ground' },
      { x: 0, y: 0.14, z: -13.5, tag: 'alpha_bay_door' },
      { x: -13.5, y: 0, z: -14.7, tag: 'alpha_west_outside' },
      { x: -9.9, y: 0.15, z: -12.6, tag: 'alpha_stair_bottom' },
      { x: -9.9, y: 3.6, z: -20.5, tag: 'alpha_stair_top' },
      { x: -5.5, y: 3.6, z: -15.0, tag: 'alpha_catwalk_west' },
      { x: 0, y: 3.6, z: -15.0, tag: 'alpha_catwalk_mid' },
      { x: 6.2, y: 3.6, z: -15.0, tag: 'alpha_catwalk_east' },
      { x: -15.8, y: 0, z: -7.5, tag: 'nw_flank' },
      { x: -6.2, y: 0, z: -8.8, tag: 'north_left_lane' },
      { x: 0, y: 0, z: -8.5, tag: 'north_mid_lane' },
      { x: 6.2, y: 0, z: -8.8, tag: 'north_right_lane' },
      { x: 15.8, y: 0, z: -7.5, tag: 'ne_flank' },
      { x: -12.0, y: 0.12, z: -5.0, tag: 'west_cont_n' },
      { x: -12.0, y: 0.12, z: 0.0, tag: 'west_cont_in' },
      { x: -12.0, y: 0.12, z: 5.0, tag: 'west_cont_s' },
      { x: -2.8, y: 0.32, z: 0.0, tag: 'mid_west_cover' },
      { x: 0.0, y: 0.32, z: 0.0, tag: 'center_flag' },
      { x: 2.8, y: 0.32, z: 0.0, tag: 'mid_east_cover' },
      { x: 12.0, y: 0.12, z: -5.0, tag: 'east_cont_n' },
      { x: 12.0, y: 0.12, z: 0.0, tag: 'east_cont_in' },
      { x: 12.0, y: 0.12, z: 5.0, tag: 'east_cont_s' },
      { x: -15.8, y: 0, z: 7.5, tag: 'sw_flank' },
      { x: -6.2, y: 0, z: 8.8, tag: 'south_left_lane' },
      { x: 0, y: 0, z: 8.5, tag: 'south_mid_lane' },
      { x: 6.2, y: 0, z: 8.8, tag: 'south_right_lane' },
      { x: 15.8, y: 0, z: 7.5, tag: 'se_flank' },
      { x: 0, y: 0.14, z: 13.5, tag: 'bravo_arch' },
      { x: -5.5, y: 0.14, z: 15.0, tag: 'bravo_west_ground' },
      { x: 5.5, y: 0.14, z: 15.0, tag: 'bravo_east_ground' },
      { x: 0, y: 0.14, z: 20.0, tag: 'bravo_spawn' },
      { x: 12.4, y: 0.1, z: 12.2, tag: 'bravo_stair_bottom' },
      { x: 12.4, y: 3.6, z: 21.2, tag: 'bravo_stair_top' },
      { x: 8.0, y: 3.6, z: 15.5, tag: 'bravo_roof_east' },
    ];

    this._wireNavPoints(pts, [
      ['alpha_spawn', 'alpha_west_ground'],
      ['alpha_spawn', 'alpha_east_ground'],
      ['alpha_spawn', 'alpha_bay_door'],
      ['alpha_west_ground', 'alpha_bay_door'],
      ['alpha_east_ground', 'alpha_bay_door'],
      ['alpha_west_ground', 'alpha_stair_bottom'],
      ['alpha_west_ground', 'alpha_west_outside'],
      ['alpha_stair_bottom', 'alpha_stair_top'],
      ['alpha_stair_top', 'alpha_catwalk_west'],
      ['alpha_catwalk_west', 'alpha_catwalk_mid'],
      ['alpha_catwalk_mid', 'alpha_catwalk_east'],
      ['alpha_west_outside', 'nw_flank'],
      ['alpha_bay_door', 'north_mid_lane'],
      ['north_mid_lane', 'north_left_lane'],
      ['north_mid_lane', 'north_right_lane'],
      ['north_left_lane', 'nw_flank'],
      ['north_left_lane', 'west_cont_n'],
      ['north_right_lane', 'east_cont_n'],
      ['north_right_lane', 'ne_flank'],
      ['alpha_bay_door', 'north_left_lane'],
      ['alpha_bay_door', 'north_right_lane'],
      ['nw_flank', 'sw_flank'],
      ['nw_flank', 'west_cont_n'],
      ['west_cont_n', 'west_cont_in'],
      ['west_cont_in', 'west_cont_s'],
      ['west_cont_s', 'sw_flank'],
      ['north_left_lane', 'mid_west_cover'],
      ['mid_west_cover', 'center_flag'],
      ['mid_west_cover', 'south_left_lane'],
      ['north_mid_lane', 'center_flag'],
      ['center_flag', 'south_mid_lane'],
      ['north_right_lane', 'mid_east_cover'],
      ['mid_east_cover', 'center_flag'],
      ['mid_east_cover', 'south_right_lane'],
      ['east_cont_n', 'east_cont_in'],
      ['east_cont_in', 'east_cont_s'],
      ['east_cont_n', 'ne_flank'],
      ['ne_flank', 'se_flank'],
      ['east_cont_s', 'se_flank'],
      ['sw_flank', 'south_left_lane'],
      ['south_left_lane', 'south_mid_lane'],
      ['south_mid_lane', 'south_right_lane'],
      ['south_right_lane', 'se_flank'],
      ['south_mid_lane', 'bravo_arch'],
      ['south_left_lane', 'bravo_arch'],
      ['south_right_lane', 'bravo_arch'],
      ['se_flank', 'bravo_stair_bottom'],
      ['south_right_lane', 'bravo_stair_bottom'],
      ['bravo_arch', 'bravo_west_ground'],
      ['bravo_arch', 'bravo_east_ground'],
      ['bravo_arch', 'bravo_spawn'],
      ['bravo_west_ground', 'bravo_spawn'],
      ['bravo_east_ground', 'bravo_spawn'],
      ['bravo_stair_bottom', 'bravo_stair_top'],
      ['bravo_stair_top', 'bravo_roof_east'],
    ]);
  }

  addDynamicBarricade(barricade) {
    this.dynamicColliders.push(barricade.collider);
    this.shootables.push(...barricade.shootables);
  }

  removeDynamicBarricade(barricade) {
    this.dynamicColliders = this.dynamicColliders.filter((c) => c !== barricade.collider);
    this.shootables = this.shootables.filter((m) => !barricade.shootables.includes(m));
  }

  getFloorHeightAt(x, z, footY, stepUp = 0.45) {
    let bestY = 0;
    for (const r of this.ramps) {
      if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) {
        const coord = r.axis === 'z' ? z : x;
        const t = Math.max(0, Math.min(1, (coord - r.startCoord) / (r.endCoord - r.startCoord)));
        const ry = r.startY + (r.endY - r.startY) * t;
        if (ry <= footY + stepUp + 0.15 && ry > bestY) bestY = ry;
      }
    }
    const allBoxes = this.colliders.concat(this.dynamicColliders);
    for (const b of allBoxes) {
      if (x >= b.minX - 0.15 && x <= b.maxX + 0.15 && z >= b.minZ - 0.15 && z <= b.maxZ + 0.15) {
        if (b.maxY <= footY + stepUp && b.maxY > bestY) bestY = b.maxY;
      }
    }
    return bestY;
  }

  getSurfaceAt(x, z, footY) {
    for (const r of this.ramps) {
      if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) return r.surface;
    }
    let bestY = 0;
    let bestSurf = 'concrete';
    for (const b of this.colliders) {
      if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && b.maxY <= footY + 0.35) {
        if (b.maxY >= bestY) {
          bestY = b.maxY;
          bestSurf = b.surface;
        }
      }
    }
    return bestSurf;
  }

  resolveCapsuleMove(pos, radius, height, stepUp = 0.44) {
    let x = pos.x;
    let z = pos.z;
    const footY = pos.y;
    const headY = pos.y + height;

    const allBoxes = this.colliders.concat(this.dynamicColliders);
    for (let iter = 0; iter < 2; iter++) {
      for (const b of allBoxes) {
        if (b.maxY <= footY + stepUp || b.minY >= headY - 0.05) continue;
        const closestX = Math.max(b.minX, Math.min(x, b.maxX));
        const closestZ = Math.max(b.minZ, Math.min(z, b.maxZ));
        const dx = x - closestX;
        const dz = z - closestZ;
        const distSq = dx * dx + dz * dz;
        if (distSq < radius * radius) {
          if (distSq > 1e-8) {
            const dist = Math.sqrt(distSq);
            const push = radius - dist;
            x += (dx / dist) * push;
            z += (dz / dist) * push;
          } else {
            const left = Math.abs(x - b.minX);
            const right = Math.abs(b.maxX - x);
            const front = Math.abs(z - b.minZ);
            const back = Math.abs(b.maxZ - z);
            const m = Math.min(left, right, front, back);
            if (m === left) x = b.minX - radius;
            else if (m === right) x = b.maxX + radius;
            else if (m === front) z = b.minZ - radius;
            else z = b.maxZ + radius;
          }
        }
      }
    }

    x = Math.max(-21.8, Math.min(21.8, x));
    z = Math.max(-26.8, Math.min(26.8, z));

    let clampedHeadY = pos.y;
    for (const b of allBoxes) {
      if (x + radius * 0.7 > b.minX && x - radius * 0.7 < b.maxX && z + radius * 0.7 > b.minZ && z - radius * 0.7 < b.maxZ) {
        if (b.minY > footY + 0.5 && b.minY < footY + height) {
          clampedHeadY = Math.min(clampedHeadY, b.minY - height);
        }
      }
    }

    const supportY = this.getFloorHeightAt(x, z, footY, stepUp);
    return { x, y: clampedHeadY, z, supportY };
  }

  findMantleTarget(x, y, z, forwardX, forwardZ) {
    const probeX = x + forwardX * 0.9;
    const probeZ = z + forwardZ * 0.9;
    const allBoxes = this.colliders.concat(this.dynamicColliders);
    for (const b of allBoxes) {
      if (probeX >= b.minX - 0.15 && probeX <= b.maxX + 0.15 && probeZ >= b.minZ - 0.15 && probeZ <= b.maxZ + 0.15) {
        const ledgeH = b.maxY - y;
        if (ledgeH > 0.45 && ledgeH <= 1.38) {
          const blockedAbove = allBoxes.some(
            (c) =>
              c !== b &&
              probeX >= c.minX && probeX <= c.maxX &&
              probeZ >= c.minZ && probeZ <= c.maxZ &&
              c.minY < b.maxY + 1.6 && c.maxY > b.maxY
          );
          if (!blockedAbove) return { x: probeX, y: b.maxY, z: probeZ };
        }
      }
    }
    return null;
  }

  update(time, dt, overtimeActive) {
    for (const fl of this.flickerLights) {
      const flick = Math.sin(time * 27 + fl.phase) * Math.sin(time * 7.3 + fl.phase);
      fl.light.intensity = fl.base * (flick > 0.72 ? 0.55 : 1.0);
    }
    if (this.overtimeFlagMesh) {
      this.overtimeFlagMesh.rotation.y = Math.sin(time * 2.5) * 0.18;
    }
    if (this.overtimeRingMesh) {
      this.overtimeRingMesh.material.opacity = overtimeActive ? 0.55 + Math.sin(time * 6) * 0.25 : 0.18;
      this.overtimeRingMesh.material.color.setHex(overtimeActive ? 0xff4422 : 0xd9922b);
    }
  }
}
