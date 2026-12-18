import * as THREE from 'three';

/**
 * Manages tracers, surface decals, impact sparks/dust, brass casings,
 * grenades, flashbangs, deployable ballistic barricades, and ambient dust motes.
 */
export class FXManager {
  constructor(scene, mapWorld, mats) {
    this.scene = scene;
    this.mapWorld = mapWorld;
    this.mats = mats;

    this.tracers = [];
    this.particles = [];
    this.decals = [];
    this.casings = [];
    this.projectiles = [];
    this.barricades = [];
    this.scorchRings = [];

    // Pre-allocated reusable explosion light so explosions never trigger Three.js PBR shader recompilation
    this.explosionLight = new THREE.PointLight(0xff7b29, 0, 22, 1.5);
    this.scene.add(this.explosionLight);
    this.explosionLightTimer = 0;

    this._buildDustMotes();
    this._buildBarricadePreview();
  }

  _buildDustMotes() {
    const count = 180;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 42;
      positions[i * 3 + 1] = 0.5 + Math.random() * 5.2;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 52;
    }
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const ctx = c.getContext('2d');
    const grad = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
    grad.addColorStop(0, 'rgba(255, 224, 175, 0.9)');
    grad.addColorStop(1, 'rgba(255, 224, 175, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 32, 32);
    const dustTex = new THREE.CanvasTexture(c);
    dustTex.colorSpace = THREE.SRGBColorSpace;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      map: dustTex,
      size: 0.14,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.dustPoints = new THREE.Points(geo, mat);
    this.scene.add(this.dustPoints);
  }

  _buildBarricadePreview() {
    const grp = new THREE.Group();
    const holoMat = new THREE.MeshBasicMaterial({
      color: 0x3ee8ff,
      transparent: true,
      opacity: 0.32,
      wireframe: false,
      depthWrite: false,
    });
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.92, 0.22), holoMat);
    base.position.y = 0.46;
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.42, 0.08), holoMat);
    top.position.y = 1.13;
    grp.add(base, top);
    grp.visible = false;
    this.scene.add(grp);
    this.barricadePreview = grp;
  }

  updateBarricadePreview(visible, x = 0, y = 0, z = 0, yaw = 0, valid = true) {
    this.barricadePreview.visible = visible;
    if (!visible) return;
    this.barricadePreview.position.set(x, y, z);
    this.barricadePreview.rotation.y = yaw;
    const col = valid ? 0x3ee8ff : 0xff4238;
    for (const c of this.barricadePreview.children) {
      c.material.color.setHex(col);
    }
  }

  /**
   * Deploys a physical ballistic steel + armored-glass cover barricade in the world.
   */
  spawnBarricade(x, y, z, yaw, ownerId = 'player') {
    const grp = new THREE.Group();
    grp.position.set(x, y, z);
    grp.rotation.y = yaw;

    const frameMat = new THREE.MeshStandardMaterial({ color: 0x313840, metalness: 0.78, roughness: 0.38 });
    const armorMat = this.mats.steelDark;

    const lowerShield = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.92, 0.22), armorMat);
    lowerShield.position.y = 0.46;
    lowerShield.castShadow = true;
    lowerShield.receiveShadow = true;
    lowerShield.userData.surfaceType = 'metal';

    const glassPlate = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.42, 0.06), this.mats.glassArmor);
    glassPlate.position.y = 1.13;
    glassPlate.userData.surfaceType = 'metal';

    const leftPost = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.38, 0.24), frameMat);
    leftPost.position.set(-1.0, 0.69, 0);
    leftPost.userData.surfaceType = 'metal';
    const rightPost = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.38, 0.24), frameMat);
    rightPost.position.set(1.0, 0.69, 0);
    rightPost.userData.surfaceType = 'metal';
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.08, 0.14), this.mats.hazard);
    topBar.position.y = 1.36;
    topBar.userData.surfaceType = 'metal';

    // Stabilizer feet
    const footL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.68), frameMat);
    footL.position.set(-0.85, 0.04, 0);
    const footR = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.68), frameMat);
    footR.position.set(0.85, 0.04, 0);

    grp.add(lowerShield, glassPlate, leftPost, rightPost, topBar, footL, footR);
    this.scene.add(grp);

    const absCos = Math.abs(Math.cos(yaw));
    const absSin = Math.abs(Math.sin(yaw));
    const bx = 2.1 * absCos + 0.26 * absSin;
    const bz = 2.1 * absSin + 0.26 * absCos;

    const barricade = {
      id: `bar_${Date.now()}_${Math.random()}`,
      ownerId,
      hp: 240,
      maxHp: 240,
      group: grp,
      shootables: [lowerShield, glassPlate, leftPost, rightPost, topBar],
      collider: {
        minX: x - bx * 0.5,
        maxX: x + bx * 0.5,
        minY: y,
        maxY: y + 1.38,
        minZ: z - bz * 0.5,
        maxZ: z + bz * 0.5,
        surface: 'metal',
      },
    };
    for (const s of barricade.shootables) {
      s.userData.barricade = barricade;
    }

    this.mapWorld.addDynamicBarricade(barricade);
    this.barricades.push(barricade);
    return barricade;
  }

  damageBarricade(barricade, dmg) {
    barricade.hp -= dmg;
    if (barricade.hp <= 0) {
      const pos = barricade.group.position.clone().add(new THREE.Vector3(0, 0.7, 0));
      this.spawnImpact(pos, new THREE.Vector3(0, 1, 0), 'metal', 18);
      this.mapWorld.removeDynamicBarricade(barricade);
      this.scene.remove(barricade.group);
      this.barricades = this.barricades.filter((b) => b !== barricade);
      return true;
    }
    return false;
  }

  clearDynamicRoundObjects() {
    for (const b of this.barricades) {
      this.mapWorld.removeDynamicBarricade(b);
      this.scene.remove(b.group);
    }
    this.barricades = [];
    for (const p of this.projectiles) this.scene.remove(p.mesh);
    this.projectiles = [];
    for (const d of this.decals) this.scene.remove(d);
    this.decals = [];
  }

  spawnTracer(startPos, endPos, color = 0xffe09a) {
    const dir = new THREE.Vector3().subVectors(endPos, startPos);
    const len = dir.length();
    if (len < 0.1) return;
    const beamLen = Math.min(len, 6.5);
    const geo = new THREE.CylinderGeometry(0.012, 0.006, beamLen, 6);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    const mid = new THREE.Vector3().lerpVectors(startPos, endPos, 0.35);
    mesh.position.copy(mid);
    mesh.lookAt(endPos);
    this.scene.add(mesh);
    this.tracers.push({ mesh, life: 0.075, maxLife: 0.075 });
  }

  spawnShellCasing(worldPos, rightDir, upDir) {
    const geo = new THREE.CylinderGeometry(0.0055, 0.0055, 0.024, 6);
    const mat = new THREE.MeshStandardMaterial({ color: 0xd4a948, metalness: 0.9, roughness: 0.25 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(worldPos);
    this.scene.add(mesh);

    const vel = rightDir
      .clone()
      .multiplyScalar(1.8 + Math.random() * 1.1)
      .addScaledVector(upDir, 1.3 + Math.random() * 0.7);
    this.casings.push({
      mesh,
      vel,
      spin: new THREE.Vector3(16 + Math.random() * 10, 12 + Math.random() * 10, 20),
      life: 1.6,
    });
    if (this.casings.length > 26) {
      const old = this.casings.shift();
      this.scene.remove(old.mesh);
    }
  }

  spawnImpact(point, normal, surface = 'concrete', countOverride = null) {
    // Crater decal on non-flesh surfaces
    if (surface !== 'flesh' && !countOverride) {
      const decalMat = new THREE.MeshBasicMaterial({
        map: this.mats.decalTex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      const decal = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), decalMat);
      decal.position.copy(point).addScaledVector(normal, 0.012);
      decal.lookAt(point.clone().add(normal));
      decal.rotateZ(Math.random() * Math.PI * 2);
      this.scene.add(decal);
      this.decals.push(decal);
      if (this.decals.length > 48) {
        const old = this.decals.shift();
        this.scene.remove(old);
      }
    }

    const count = countOverride ?? (surface === 'flesh' ? 10 : surface === 'metal' ? 9 : 7);
    const col =
      surface === 'flesh'
        ? 0x9b1818
        : surface === 'metal'
        ? 0xffb84d
        : surface === 'wood'
        ? 0xb58e54
        : 0xb7b0a3;

    for (let i = 0; i < count; i++) {
      const size = surface === 'metal' ? 0.025 : 0.055 + Math.random() * 0.05;
      const pMesh = new THREE.Mesh(
        new THREE.BoxGeometry(size, size, size),
        new THREE.MeshBasicMaterial({
          color: col,
          transparent: true,
          opacity: 0.9,
          depthWrite: false,
        })
      );
      pMesh.position.copy(point);
      this.scene.add(pMesh);

      const spread = surface === 'metal' ? 4.5 : 2.6;
      const vel = normal
        .clone()
        .multiplyScalar(1.5 + Math.random() * 2.5)
        .add(new THREE.Vector3((Math.random() - 0.5) * spread, Math.random() * spread * 0.8, (Math.random() - 0.5) * spread));
      this.particles.push({
        mesh: pMesh,
        vel,
        gravity: surface === 'flesh' ? 7 : surface === 'metal' ? 12 : 3.5,
        life: surface === 'metal' ? 0.28 : 0.42,
        maxLife: surface === 'metal' ? 0.28 : 0.42,
        grow: surface === 'concrete' || surface === 'sandbag',
      });
    }
  }

  /**
   * Throws a frag or flashbang grenade with real AABB collision bounces.
   */
  spawnGrenade({ kind = 'frag', position, velocity, ownerId, fuse = 1.9, onDetonate }) {
    const grp = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: kind === 'frag' ? 0x3b4d37 : 0x454c54,
      metalness: 0.55,
      roughness: 0.42,
    });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.14, 10), bodyMat);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.025, 0.005, 6, 12), this.mats.gunChrome);
    ring.position.set(0.04, 0.08, 0);
    const led = new THREE.Mesh(
      new THREE.SphereGeometry(0.02, 6, 6),
      new THREE.MeshBasicMaterial({ color: kind === 'frag' ? 0xff2c1a : 0x40e8ff })
    );
    led.position.set(0, 0.08, 0);
    grp.add(body, ring, led);
    grp.position.copy(position);
    this.scene.add(grp);

    this.projectiles.push({
      kind,
      ownerId,
      mesh: grp,
      led,
      pos: position.clone(),
      vel: velocity.clone(),
      fuse,
      age: 0,
      onDetonate,
    });
  }

  spawnExplosionFX(pos, kind = 'frag') {
    const isFrag = kind === 'frag';
    const ring = new THREE.Mesh(
      new THREE.SphereGeometry(isFrag ? 0.8 : 0.6, 16, 12),
      new THREE.MeshBasicMaterial({
        color: isFrag ? 0xff8a30 : 0xffffff,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    ring.position.copy(pos);
    this.scene.add(ring);

    this.explosionLight.color.setHex(isFrag ? 0xff7b29 : 0xeef9ff);
    this.explosionLight.position.copy(pos).add(new THREE.Vector3(0, 0.4, 0));
    this.explosionLight.intensity = isFrag ? 34 : 45;
    this.explosionLightTimer = isFrag ? 0.38 : 0.24;

    this.scorchRings.push({
      mesh: ring,
      life: isFrag ? 0.38 : 0.24,
      maxLife: isFrag ? 0.38 : 0.24,
      maxScale: isFrag ? 5.2 : 3.2,
    });

    if (isFrag) {
      this.spawnImpact(pos, new THREE.Vector3(0, 1, 0), 'metal', 26);
      this.spawnImpact(pos, new THREE.Vector3(0, 1, 0), 'concrete', 14);
    }
  }

  update(dt, time) {
    // Dust drift
    if (this.dustPoints) {
      this.dustPoints.rotation.y = time * 0.015;
    }

    // Tracers
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      t.mesh.material.opacity = Math.max(0, t.life / t.maxLife);
      if (t.life <= 0) {
        this.scene.remove(t.mesh);
        t.mesh.geometry.dispose();
        t.mesh.material.dispose();
        this.tracers.splice(i, 1);
      }
    }

    // Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.mesh.position.y < 0.02) {
        p.mesh.position.y = 0.02;
        p.vel.y *= -0.35;
        p.vel.x *= 0.6;
        p.vel.z *= 0.6;
      }
      if (p.grow) {
        const s = 1 + (1 - p.life / p.maxLife) * 2.2;
        p.mesh.scale.setScalar(s);
      }
      p.mesh.material.opacity = Math.max(0, (p.life / p.maxLife) * 0.9);
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        p.mesh.geometry.dispose();
        p.mesh.material.dispose();
        this.particles.splice(i, 1);
      }
    }

    // Brass shell casings
    for (let i = this.casings.length - 1; i >= 0; i--) {
      const c = this.casings[i];
      c.life -= dt;
      c.vel.y -= 14 * dt;
      c.mesh.position.addScaledVector(c.vel, dt);
      c.mesh.rotation.x += c.spin.x * dt;
      c.mesh.rotation.y += c.spin.y * dt;
      c.mesh.rotation.z += c.spin.z * dt;
      const fy = this.mapWorld.getFloorHeightAt(c.mesh.position.x, c.mesh.position.z, c.mesh.position.y);
      if (c.mesh.position.y < fy + 0.02) {
        c.mesh.position.y = fy + 0.02;
        c.vel.y *= -0.45;
        c.vel.x *= 0.55;
        c.vel.z *= 0.55;
        c.spin.multiplyScalar(0.5);
      }
      if (c.life <= 0) {
        this.scene.remove(c.mesh);
        this.casings.splice(i, 1);
      }
    }

    // Explosion shockwaves & reusable flash light decay
    if (this.explosionLightTimer > 0) {
      this.explosionLightTimer = Math.max(0, this.explosionLightTimer - dt);
      this.explosionLight.intensity = (this.explosionLightTimer / 0.38) * 38;
    } else if (this.explosionLight.intensity > 0) {
      this.explosionLight.intensity = 0;
    }
    for (let i = this.scorchRings.length - 1; i >= 0; i--) {
      const s = this.scorchRings[i];
      s.life -= dt;
      const t = 1 - Math.max(0, s.life / s.maxLife);
      s.mesh.scale.setScalar(1 + t * s.maxScale);
      s.mesh.material.opacity = Math.max(0, (1 - t) * 0.85);
      if (s.life <= 0) {
        this.scene.remove(s.mesh);
        this.scorchRings.splice(i, 1);
      }
    }

    // Grenade / flashbang physics
    const allBoxes = this.mapWorld.colliders.concat(this.mapWorld.dynamicColliders);
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const g = this.projectiles[i];
      g.age += dt;
      g.vel.y -= 17.5 * dt;

      const next = g.pos.clone().addScaledVector(g.vel, dt);
      // Simple AABB bounce checks
      for (const b of allBoxes) {
        if (next.x >= b.minX - 0.1 && next.x <= b.maxX + 0.1 && next.y >= b.minY - 0.1 && next.y <= b.maxY + 0.1 && next.z >= b.minZ - 0.1 && next.z <= b.maxZ + 0.1) {
          const prev = g.pos;
          if (prev.y >= b.maxY) {
            next.y = b.maxY + 0.08;
            g.vel.y = Math.abs(g.vel.y) * 0.42;
            g.vel.x *= 0.72;
            g.vel.z *= 0.72;
          } else if (prev.x < b.minX || prev.x > b.maxX) {
            g.vel.x *= -0.52;
            next.x = prev.x;
          } else {
            g.vel.z *= -0.52;
            next.z = prev.z;
          }
        }
      }
      if (next.y < 0.08) {
        next.y = 0.08;
        g.vel.y = Math.abs(g.vel.y) * 0.44;
        g.vel.x *= 0.74;
        g.vel.z *= 0.74;
      }

      g.pos.copy(next);
      g.mesh.position.copy(g.pos);
      g.mesh.rotation.x += 9 * dt;
      g.mesh.rotation.z += 7 * dt;
      g.led.visible = Math.floor(g.age * 14) % 2 === 0;

      if (g.age >= g.fuse) {
        this.scene.remove(g.mesh);
        this.projectiles.splice(i, 1);
        this.spawnExplosionFX(g.pos, g.kind);
        if (g.onDetonate) g.onDetonate(g);
      }
    }
  }
}
