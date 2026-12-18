import * as THREE from 'three';
import { WEAPONS, computeAdsSensitivityScale, sampleDiscSpread } from './weaponData.js';
import { buildWeaponViewmodel } from './weaponModels.js';
import { createDefaultConfig } from './controlsConfig.js';

/**
 * Call of Duty-inspired First-Person Player Controller:
 * - Scheduled fire clock, learnable recoil offset, disc spread
 * - Smooth ADS with exact FOV-proportional sensitivity scaling
 * - Sprint, Crouch, Slide, Jump, Ledge Mantle
 * - Primary / Secondary / Quick Melee / Frag / Flashbang / Deployable Barricade
 * - Rebindable keyboard + mouse AND mobile multi-touch virtual sticks/actions
 */
export class PlayerController {
  constructor({ camera, scene, mapWorld, fx, audio, mats, controls, onShoot, onMelee, onThrow, onDeployBarricade }) {
    this.camera = camera;
    this.scene = scene;
    this.mapWorld = mapWorld;
    this.fx = fx;
    this.audio = audio;
    this.mats = mats;
    this.controls = controls || createDefaultConfig();

    this.onShoot = onShoot;
    this.onMelee = onMelee;
    this.onThrow = onThrow;
    this.onDeployBarricade = onDeployBarricade;

    // Camera view rig: weaponRig attaches directly to camera
    this.weaponRig = new THREE.Group();
    this.camera.add(this.weaponRig);
    this.muzzleLight = new THREE.PointLight(0xffb55e, 0, 7, 2);
    this.weaponRig.add(this.muzzleLight);

    // Pre-build all 4 viewmodels once so switching weapons is instantaneous
    this.viewmodels = {};
    for (const id of Object.keys(WEAPONS)) {
      const vm = buildWeaponViewmodel(id, mats);
      vm.root.visible = false;
      this.weaponRig.add(vm.root);
      this.viewmodels[id] = vm;
    }

    // Input & settings
    this.keys = new Set();
    this.mouseButtons = { left: false, right: false };
    this.touchMove = { x: 0, y: 0 };
    this.touchSprint = false;
    this.touchFire = false;
    this.touchAds = false;
    this.rebindCapture = false;
    this.pointerLocked = false;
    this.canControl = false;
    this.sensitivity = 0.0021;
    this.hipFov = 88;
    this.shakeScale = 1.0;

    // Combat & movement state
    this.pos = new THREE.Vector3(0, 0, -21);
    this.vel = new THREE.Vector3();
    this.yaw = Math.PI;
    this.pitch = 0;
    this.grounded = true;
    this.crouching = false;
    this.sprinting = false;
    this.slideTimer = 0;
    this.slideDir = new THREE.Vector3();
    this.mantleTimer = 0;
    this.mantleTarget = null;
    this.stepDist = 0;
    this.bobTime = 0;

    // Weapon state
    this.loadout = { primary: 'm4a1', secondary: 'x16' };
    this.activeSlot = 'primary';
    this.slots = {
      primary: { id: 'm4a1', mag: 30, reserve: 150 },
      secondary: { id: 'x16', mag: 15, reserve: 60 },
    };
    this.adsAmount = 0;
    this.reloading = false;
    this.reloadTimer = 0;
    this.reloadStagesPlayed = { out: false, in: false, bolt: false };
    this.equipTimer = 0;
    this.meleeTimer = 0;
    this.meleeCooldown = 0;
    this.inspectTimer = 0;

    // Ballistics state
    this.nextShotTime = 0;
    this.lastShotTime = -999;
    this.semiTriggerConsumed = false;
    this.shotIndex = 0;
    this.currentSpread = 0;
    this.recoilOffsetPitch = 0;
    this.recoilOffsetYaw = 0;
    this.boltKick = 0;
    this.muzzleFlashTimer = 0;
    this.weaponKickZ = 0;
    this.swayX = 0;
    this.swayY = 0;

    // Trauma & hit-damage juice
    this.trauma = 0;
    this.traumaTime = 0;
    this.flashBlindness = 0;

    // Equipment counts / cooldowns
    this.frags = 1;
    this.flashes = 1;
    this.barricadeCooldown = 0;
    this.barricadeMode = false;

    // Player vitals & tactical armor vest
    this.hp = 100;
    this.maxHp = 100;
    this.armor = 50;
    this.maxArmor = 50;
    this.nearbyArmory = null;
    this.alive = true;
    this.regenDelay = 0;

    this._bindEvents();
  }

  _bindEvents() {
    this._onKeyDown = (e) => {
      if (e.repeat || this.rebindCapture) return;
      this.keys.add(e.code);
      if (!this.canControl || !this.alive) return;

      const kb = this.controls.keybinds;
      if (e.code === kb.reload) this.startReload();
      if (e.code === kb.primary) this.switchSlot('primary');
      if (e.code === kb.secondary) this.switchSlot('secondary');
      if (this.nearbyArmory) {
        if (e.code === 'Digit3') this.swapPrimaryWeapon('m4a1');
        if (e.code === 'Digit4') this.swapPrimaryWeapon('mp5sd');
        if (e.code === 'Digit5') this.swapPrimaryWeapon('ax50');
        if (e.code === 'Digit6') this.refillVestAndAmmo();
      }
      if (e.code === kb.swap) this.switchSlot(this.activeSlot === 'primary' ? 'secondary' : 'primary');
      if (e.code === kb.inspect) this.inspectTimer = 1.4;
      if (e.code === kb.melee) this.triggerMelee();
      if (e.code === kb.frag) this.throwEquipment('frag');
      if (e.code === kb.flash) this.throwEquipment('flash');
      if (e.code === kb.barricade) this.toggleBarricadeMode();

      if (e.code === kb.crouch || (kb.crouch !== 'ControlLeft' && e.code === 'ControlLeft')) {
        this.triggerCrouchOrSlide();
      }

      if (e.code === kb.jump) {
        e.preventDefault();
        this.triggerJumpOrMantle();
      }
    };

    this._onKeyUp = (e) => {
      this.keys.delete(e.code);
    };

    this._onMouseMove = (e) => {
      if (!this.canControl || !this.alive) return;
      if (!this.pointerLocked && !this.mouseButtons.left) return;
      const dx = e.movementX || 0;
      const dy = e.movementY || 0;
      this.addLookDelta(dx, dy, this.sensitivity);
    };

    this._onMouseDown = (e) => {
      if (!this.canControl || !this.alive) return;
      this.audio.unlock();
      if (e.button === 0) {
        if (this.barricadeMode) {
          this._tryConfirmBarricade();
          return;
        }
        this.mouseButtons.left = true;
        this.semiTriggerConsumed = false;
      } else if (e.button === 2) {
        if (this.barricadeMode) {
          this.barricadeMode = false;
          return;
        }
        this.mouseButtons.right = true;
      }
    };

    this._onMouseUp = (e) => {
      if (e.button === 0) {
        this.mouseButtons.left = false;
        this.semiTriggerConsumed = false;
      } else if (e.button === 2) {
        this.mouseButtons.right = false;
      }
    };

    this._onWheel = (e) => {
      if (!this.canControl || !this.alive) return;
      if (Math.abs(e.deltaY) > 5) {
        this.switchSlot(this.activeSlot === 'primary' ? 'secondary' : 'primary');
      }
    };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('wheel', this._onWheel, { passive: true });
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('mousemove', this._onMouseMove);
    window.removeEventListener('mousedown', this._onMouseDown);
    window.removeEventListener('mouseup', this._onMouseUp);
    window.removeEventListener('wheel', this._onWheel);
  }

  setLoadout(primaryId) {
    this.loadout.primary = WEAPONS[primaryId] ? primaryId : 'm4a1';
    this.loadout.secondary = 'x16';
  }

  resetForRound(spawnVec, yawAngle) {
    this.pos.copy(spawnVec);
    this.vel.set(0, 0, 0);
    this.yaw = yawAngle;
    this.pitch = 0;
    this.grounded = true;
    this.crouching = false;
    this.sprinting = false;
    this.slideTimer = 0;
    this.mantleTimer = 0;
    this.hp = this.maxHp;
    this.armor = this.maxArmor;
    this.alive = true;
    this.regenDelay = 0;
    this.frags = 1;
    this.flashes = 1;
    this.barricadeCooldown = 0;
    this.barricadeMode = false;
    this.trauma = 0;
    this.flashBlindness = 0;

    const pW = WEAPONS[this.loadout.primary];
    const sW = WEAPONS[this.loadout.secondary];
    this.slots.primary = { id: pW.id, mag: pW.magSize, reserve: pW.reserveMax };
    this.slots.secondary = { id: sW.id, mag: sW.magSize, reserve: sW.reserveMax };
    this.activeSlot = 'primary';
    this.reloading = false;
    this.reloadTimer = 0;
    this.equipTimer = 0.25;
    this.recoilOffsetPitch = 0;
    this.recoilOffsetYaw = 0;
    this.currentSpread = pW.baseSpread;
    this.shotIndex = 0;
    this.mouseButtons.left = false;
    this.mouseButtons.right = false;
    this.touchFire = false;
    this.touchAds = false;
    this.setTouchMove(0, 0, false);
    this._syncVisibleViewmodel();
    this.fx.updateBarricadePreview(false);

    // Immediately snap camera back upright on respawn so death tilt clears even before next frame
    this.camera.position.set(this.pos.x, this.pos.y + 1.62, this.pos.z);
    this.camera.rotation.set(0, this.yaw, 0, 'YXZ');
  }

  getActiveSlotData() {
    return this.slots[this.activeSlot];
  }

  getActiveWeapon() {
    return WEAPONS[this.slots[this.activeSlot].id];
  }

  _syncVisibleViewmodel() {
    const activeId = this.getActiveSlotData().id;
    for (const [id, vm] of Object.entries(this.viewmodels)) {
      vm.root.visible = id === activeId && this.alive;
    }
  }

  switchSlot(slotName) {
    if (slotName === this.activeSlot || !this.slots[slotName]) return;
    this.activeSlot = slotName;
    this.reloading = false;
    this.reloadTimer = 0;
    this.inspectTimer = 0;
    this.barricadeMode = false;
    const w = this.getActiveWeapon();
    this.equipTimer = w.equipTime;
    this.currentSpread = w.baseSpread;
    this.audio.playMechanical('click');
    this._syncVisibleViewmodel();
  }

  swapPrimaryWeapon(weaponId) {
    const w = WEAPONS[weaponId];
    if (!w || w.slot !== 'primary') return;
    this.loadout.primary = weaponId;
    this.slots.primary = { id: w.id, mag: w.magSize, reserve: w.reserveMax };
    this.activeSlot = 'primary';
    this.reloading = false;
    this.reloadTimer = 0;
    this.equipTimer = w.equipTime;
    this.currentSpread = w.baseSpread;
    this.audio.playMechanical('bolt');
    this._syncVisibleViewmodel();
  }

  refillVestAndAmmo() {
    this.armor = this.maxArmor;
    const pW = WEAPONS[this.slots.primary.id];
    const sW = WEAPONS[this.slots.secondary.id];
    this.slots.primary.mag = pW.magSize;
    this.slots.primary.reserve = pW.reserveMax;
    this.slots.secondary.mag = sW.magSize;
    this.slots.secondary.reserve = sW.reserveMax;
    this.frags = 1;
    this.flashes = 1;
    this.audio.playMechanical('magIn');
  }

  startReload() {
    const slot = this.getActiveSlotData();
    const w = this.getActiveWeapon();
    if (this.reloading || slot.mag >= w.magSize || slot.reserve <= 0) return;
    this.reloading = true;
    this.reloadTimer = w.reloadTime;
    this.reloadStagesPlayed = { out: false, in: false, bolt: false };
    this.inspectTimer = 0;
    this.mouseButtons.right = false;
  }

  triggerMelee() {
    if (this.meleeCooldown > 0 || !this.alive) return;
    this.meleeTimer = 0.26;
    this.meleeCooldown = 0.65;
    this.reloading = false;
    this.audio.playSlide();
    if (this.onMelee) this.onMelee();
  }

  throwEquipment(kind) {
    if (!this.alive) return;
    if (kind === 'frag' && this.frags <= 0) return;
    if (kind === 'flash' && this.flashes <= 0) return;

    if (kind === 'frag') this.frags--;
    else this.flashes--;

    this.audio.playMechanical('click');
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    const spawnPos = this.camera.position.clone().addScaledVector(dir, 0.55).add(new THREE.Vector3(0, -0.1, 0));
    const throwVel = dir.multiplyScalar(17.5).add(new THREE.Vector3(0, 4.2, 0));
    if (this.onThrow) {
      this.onThrow(kind, spawnPos, throwVel);
    }
  }

  _computeBarricadePlacement() {
    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const tx = this.pos.x + forward.x * 2.1;
    const tz = this.pos.z + forward.z * 2.1;
    const ty = this.mapWorld.getFloorHeightAt(tx, tz, this.pos.y + 0.5, 0.5);
    const blocked =
      Math.abs(tx) > 20.4 ||
      Math.abs(tz) > 25.4 ||
      Math.abs(ty - this.pos.y) > 0.7;
    return { x: tx, y: ty, z: tz, yaw: this.yaw, valid: !blocked };
  }

  setTouchMove(x, y, sprint) {
    this.touchMove.x = x;
    this.touchMove.y = y;
    this.touchSprint = sprint;
  }

  addLookDelta(dx, dy, baseSens = this.sensitivity) {
    if (!this.canControl || !this.alive) return;
    const w = this.getActiveWeapon();
    const adsScale = 1 + (computeAdsSensitivityScale(this.hipFov, w.adsFov) - 1) * this.adsAmount;
    const flashSlow = this.flashBlindness > 0.35 ? 0.55 : 1.0;
    const mult = baseSens * adsScale * flashSlow;

    this.yaw -= dx * mult;
    const maxPitch = (88 * Math.PI) / 180;
    this.pitch = Math.max(-maxPitch, Math.min(maxPitch, this.pitch - dy * mult));

    this.swayX = Math.max(-0.025, Math.min(0.025, this.swayX - dx * 0.00008));
    this.swayY = Math.max(-0.025, Math.min(0.025, this.swayY + dy * 0.00008));
  }

  toggleBarricadeMode() {
    if (this.barricadeCooldown <= 0) {
      this.barricadeMode = !this.barricadeMode;
      this.audio.playUIClick();
    }
  }

  triggerBarricadeConfirm() {
    this._tryConfirmBarricade();
  }

  triggerCrouchOrSlide() {
    if (this.sprinting && this.grounded && this.slideTimer <= 0 && !this.crouching) {
      this.slideTimer = 0.56;
      this.crouching = true;
      const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      this.slideDir.copy(forward);
      this.audio.playSlide();
    } else {
      this.crouching = !this.crouching;
    }
  }

  triggerJumpOrMantle() {
    this._handleJumpOrMantle();
  }

  _tryConfirmBarricade() {
    if (this.barricadeCooldown > 0) return;
    const p = this._computeBarricadePlacement();
    if (!p.valid) return;
    this.barricadeMode = false;
    this.barricadeCooldown = 14.0;
    this.fx.updateBarricadePreview(false);
    this.audio.playMechanical('bolt');
    if (this.onDeployBarricade) {
      this.onDeployBarricade(p);
    }
  }

  _handleJumpOrMantle() {
    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    if (this.mantleTimer <= 0) {
      const target = this.mapWorld.findMantleTarget(this.pos.x, this.pos.y, this.pos.z, fwdX, fwdZ);
      if (target) {
        this.mantleTarget = target;
        this.mantleTimer = 0.24;
        this.crouching = false;
        this.slideTimer = 0;
        this.audio.playFootstep('concrete', true);
        return;
      }
    }
    if (this.grounded) {
      this.vel.y = 6.35;
      this.grounded = false;
      this.crouching = false;
      this.slideTimer = 0;
    }
  }

  addTrauma(amount) {
    this.trauma = Math.min(1.0, this.trauma + Math.max(0, amount) * this.shakeScale);
  }

  applyFlash(amount) {
    this.flashBlindness = Math.min(1.0, Math.max(this.flashBlindness, amount));
  }

  takeDamage(amount) {
    if (!this.alive) return false;
    let remaining = amount;
    if (this.armor > 0) {
      const absorbed = Math.min(this.armor, remaining * 0.72);
      this.armor = Math.max(0, this.armor - absorbed);
      remaining -= absorbed;
    }
    this.hp = Math.max(0, this.hp - remaining);
    this.regenDelay = 4.2;
    this.addTrauma(0.28);
    this.audio.playDamageTaken();
    if (this.hp <= 0) {
      this.alive = false;
      this.mouseButtons.left = false;
      this.mouseButtons.right = false;
      this.touchFire = false;
      this.touchAds = false;
      this._syncVisibleViewmodel();
      return true;
    }
    return false;
  }

  /**
   * Simulates movement, firing clock, recoil decay, ADS, and viewmodel kinematics.
   */
  update(dt, nowSeconds, allowControl = true) {
    // Cooldowns & trauma decay in real time
    if (this.barricadeCooldown > 0) this.barricadeCooldown = Math.max(0, this.barricadeCooldown - dt);
    if (this.meleeCooldown > 0) this.meleeCooldown = Math.max(0, this.meleeCooldown - dt);
    if (this.flashBlindness > 0) this.flashBlindness = Math.max(0, this.flashBlindness - dt * 0.42);
    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - 1.9 * dt);
      this.traumaTime += dt * 36;
    }

    // Regenerate HP after avoiding damage (CoD style!)
    if (this.alive && this.hp < this.maxHp) {
      if (this.regenDelay > 0) {
        this.regenDelay -= dt;
      } else {
        this.hp = Math.min(this.maxHp, this.hp + 20 * dt);
      }
    }

    const w = this.getActiveWeapon();
    const slot = this.getActiveSlotData();
    const vm = this.viewmodels[w.id];

    // Check proximity to Alpha / Bravo Gun Section Armory & Vest stations
    this.nearbyArmory = null;
    if (this.mapWorld.armoryStations) {
      for (const st of this.mapWorld.armoryStations) {
        const d = Math.hypot(this.pos.x - st.x, this.pos.z - st.z);
        if (d < 3.8 && Math.abs(this.pos.y - st.y) < 1.5) {
          this.nearbyArmory = st;
          break;
        }
      }
    }

    // Muzzle flash timer
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt;
      if (this.muzzleFlashTimer <= 0) {
        vm.flashGroup.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }

    if (!this.alive) {
      // Drop camera low on elimination
      this.camera.position.set(this.pos.x, this.pos.y + 0.35, this.pos.z);
      this.camera.rotation.set(0.35, this.yaw, 0.3, 'YXZ');
      this.fx.updateBarricadePreview(false);
      return;
    }

    // Movement input (keyboard custom binds + arrow keys + mobile thumbstick)
    this.canControl = allowControl;
    const kb = this.controls.keybinds;
    let moveForward = 0;
    let moveRight = 0;
    if (allowControl) {
      if (this.keys.has(kb.moveForward) || this.keys.has('ArrowUp')) moveForward += 1;
      if (this.keys.has(kb.moveBack) || this.keys.has('ArrowDown')) moveForward -= 1;
      if (this.keys.has(kb.moveRight) || this.keys.has('ArrowRight')) moveRight += 1;
      if (this.keys.has(kb.moveLeft) || this.keys.has('ArrowLeft')) moveRight -= 1;
      moveRight += this.touchMove.x;
      moveForward += this.touchMove.y;
    }

    const wantsADS = allowControl && (this.mouseButtons.right || this.touchAds) && !this.reloading && this.equipTimer <= 0;
    const wantsSprint =
      allowControl &&
      (this.keys.has(kb.sprint) || this.touchSprint) &&
      moveForward > 0.15 &&
      !wantsADS &&
      !this.crouching &&
      this.slideTimer <= 0;

    this.sprinting = wantsSprint;
    if (this.sprinting) this.inspectTimer = 0;

    // Ledge mantle override
    if (this.mantleTimer > 0 && this.mantleTarget) {
      this.mantleTimer -= dt;
      const t = 1 - Math.max(0, this.mantleTimer / 0.24);
      this.pos.x += (this.mantleTarget.x - this.pos.x) * Math.min(1, dt * 14);
      this.pos.z += (this.mantleTarget.z - this.pos.z) * Math.min(1, dt * 14);
      this.pos.y += (this.mantleTarget.y - this.pos.y) * Math.min(1, dt * 16);
      this.vel.y = 0;
      this.grounded = t >= 1;
    } else {
      // Standard grounded/air velocity
      const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      const wishDir = new THREE.Vector3()
        .addScaledVector(forward, moveForward)
        .addScaledVector(right, moveRight);
      if (wishDir.lengthSq() > 1.0) wishDir.normalize();

      if (this.slideTimer > 0) {
        this.slideTimer -= dt;
        const slideSpeed = 9.4 * (0.45 + 0.55 * (this.slideTimer / 0.56));
        this.vel.x = this.slideDir.x * slideSpeed;
        this.vel.z = this.slideDir.z * slideSpeed;
      } else {
        const baseSpeed = this.crouching ? 3.2 : this.sprinting ? 7.65 : 5.45;
        const adsFactor = 1 + (w.adsSpeedMult - 1) * this.adsAmount;
        const targetSpeed = baseSpeed * w.moveSpeedMult * adsFactor;
        const accel = this.grounded ? 16 : 6;
        const blend = 1 - Math.exp(-accel * dt);
        this.vel.x += (wishDir.x * targetSpeed - this.vel.x) * blend;
        this.vel.z += (wishDir.z * targetSpeed - this.vel.z) * blend;
      }

      // Gravity & vertical step
      if (!this.grounded) {
        this.vel.y -= 18.5 * dt;
      }
      this.pos.x += this.vel.x * dt;
      this.pos.z += this.vel.z * dt;
      this.pos.y += this.vel.y * dt;

      const capHeight = this.crouching ? 1.10 : 1.78;
      const res = this.mapWorld.resolveCapsuleMove(this.pos, 0.38, capHeight);
      this.pos.x = res.x;
      this.pos.z = res.z;
      this.pos.y = res.y;

      if (this.pos.y <= res.supportY + 0.02 && this.vel.y <= 0) {
        this.pos.y = res.supportY;
        this.vel.y = 0;
        this.grounded = true;
      } else if (this.pos.y > res.supportY + 0.08) {
        this.grounded = false;
      }
    }

    // Footstep cadence
    const horizSpeed = Math.hypot(this.vel.x, this.vel.z);
    if (this.grounded && horizSpeed > 0.6 && this.slideTimer <= 0) {
      this.stepDist += horizSpeed * dt;
      const stepStride = this.sprinting ? 1.85 : this.crouching ? 1.35 : 1.6;
      if (this.stepDist >= stepStride) {
        this.stepDist = 0;
        const surf = this.mapWorld.getSurfaceAt(this.pos.x, this.pos.z, this.pos.y);
        this.audio.playFootstep(surf, this.sprinting, 0);
      }
    }

    // ADS interpolation (frame-rate independent exponential smooth)
    const adsTarget = wantsADS ? 1 : 0;
    const adsRate = 1 / Math.max(0.05, w.adsTime);
    this.adsAmount += (adsTarget - this.adsAmount) * (1 - Math.exp(-adsRate * 2.2 * dt));

    // FOV smoothing (includes subtle sprint/slide boost)
    const targetFov =
      this.hipFov +
      (w.adsFov - this.hipFov) * this.adsAmount +
      (this.slideTimer > 0 ? 6 : this.sprinting ? 3.5 : 0);
    if (Math.abs(this.camera.fov - targetFov) > 0.02) {
      this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-16 * dt));
      this.camera.updateProjectionMatrix();
    }

    // Reload timeline
    if (this.equipTimer > 0) this.equipTimer = Math.max(0, this.equipTimer - dt);
    if (this.meleeTimer > 0) this.meleeTimer = Math.max(0, this.meleeTimer - dt);
    if (this.inspectTimer > 0) this.inspectTimer = Math.max(0, this.inspectTimer - dt);

    if (this.reloading) {
      this.reloadTimer -= dt;
      const prog = 1 - Math.max(0, this.reloadTimer / w.reloadTime);
      if (prog > 0.15 && !this.reloadStagesPlayed.out) {
        this.reloadStagesPlayed.out = true;
        this.audio.playMechanical('click');
      }
      if (prog > 0.55 && !this.reloadStagesPlayed.in) {
        this.reloadStagesPlayed.in = true;
        this.audio.playMechanical('magIn');
      }
      if (prog > 0.82 && !this.reloadStagesPlayed.bolt) {
        this.reloadStagesPlayed.bolt = true;
        this.audio.playMechanical('bolt');
      }
      if (this.reloadTimer <= 0) {
        const needed = w.magSize - slot.mag;
        const load = Math.min(needed, slot.reserve);
        slot.mag += load;
        slot.reserve -= load;
        this.reloading = false;
      }
    }

    // Recoil & spread recovery (fps-shooter refs §4)
    const baseMinSpread = w.baseSpread + (w.adsSpread - w.baseSpread) * this.adsAmount + (horizSpeed > 1.0 ? w.moveSpread * (1 - this.adsAmount * 0.65) : 0);
    this.currentSpread = Math.max(baseMinSpread, this.currentSpread - w.spreadRecover * dt);
    if (nowSeconds - this.lastShotTime > w.patternResetTime) {
      this.shotIndex = 0;
    }

    // Exponentially decay recoil offset toward zero without fighting mouse aim
    const pSign = Math.sign(this.recoilOffsetPitch);
    const pMag = Math.max(0, Math.abs(this.recoilOffsetPitch) - w.recoilRecover * dt);
    this.recoilOffsetPitch = pSign * pMag;
    const ySign = Math.sign(this.recoilOffsetYaw);
    const yMag = Math.max(0, Math.abs(this.recoilOffsetYaw) - w.recoilRecover * 0.7 * dt);
    this.recoilOffsetYaw = ySign * yMag;

    // Scheduled fire clock (fps-shooter Pattern 1)
    if (allowControl && !this.reloading && this.equipTimer <= 0 && this.meleeTimer <= 0) {
      const interval = 1.0 / w.fireRate;
      const fireHeld = this.mouseButtons.left || this.touchFire || this.keys.has('KeyF');
      const triggerDown = fireHeld && (w.fireMode === 'AUTO' || !this.semiTriggerConsumed);
      if (triggerDown) {
        if (slot.mag > 0) {
          if (this.nextShotTime < nowSeconds - interval) {
            this.nextShotTime = nowSeconds;
          }
          while (this.nextShotTime <= nowSeconds && slot.mag > 0) {
            this._fireOneRound(w, slot, vm, nowSeconds);
            this.nextShotTime += interval;
            if (w.fireMode === 'SEMI') {
              this.semiTriggerConsumed = true;
              break;
            }
          }
        } else {
          this.mouseButtons.left = false;
          this.audio.playMechanical('click');
          this.startReload();
        }
      }
    }

    // Camera position, eye height, and trauma shake
    const targetEye = this.slideTimer > 0 ? 0.68 : this.crouching ? 0.96 : 1.62;
    this.bobTime += dt * (horizSpeed > 0.4 && this.grounded ? (this.sprinting ? 11.5 : 8.5) : 1.6);
    const bobY = horizSpeed > 0.4 && this.grounded && this.slideTimer <= 0 ? Math.sin(this.bobTime * 2) * 0.03 * (1 - this.adsAmount * 0.8) : 0;

    const shakeAmp = this.trauma * this.trauma;
    const shakePitch = Math.sin(this.traumaTime * 1.7) * 0.024 * shakeAmp;
    const shakeYaw = Math.sin(this.traumaTime * 2.3) * 0.020 * shakeAmp;
    const shakeRoll = Math.sin(this.traumaTime * 1.3) * 0.03 * shakeAmp;
    const slideRoll = this.slideTimer > 0 ? -0.075 : 0;

    this.camera.position.set(this.pos.x, this.pos.y + targetEye + bobY, this.pos.z);
    const maxP = (88 * Math.PI) / 180;
    const totalPitch = Math.max(-maxP, Math.min(maxP, this.pitch + this.recoilOffsetPitch + shakePitch));
    const totalYaw = this.yaw + this.recoilOffsetYaw + shakeYaw;
    this.camera.rotation.set(totalPitch, totalYaw, shakeRoll + slideRoll, 'YXZ');

    // Viewmodel kinematics (hip -> ADS blend, sway, recoil kick, reload drop, melee lunge)
    this.swayX *= Math.max(0, 1 - dt * 11);
    this.swayY *= Math.max(0, 1 - dt * 11);
    this.weaponKickZ *= Math.max(0, 1 - dt * 16);
    this.boltKick *= Math.max(0, 1 - dt * 22);

    const posMix = vm.hipPos.clone().lerp(vm.adsPos, this.adsAmount);
    const swayScale = 1 - this.adsAmount * 0.85;
    const bobX = (horizSpeed > 0.4 && this.grounded ? Math.cos(this.bobTime) * 0.011 : Math.cos(this.bobTime) * 0.0015) * swayScale;
    const bobGunY = (horizSpeed > 0.4 && this.grounded ? Math.abs(Math.sin(this.bobTime)) * -0.012 : Math.sin(this.bobTime) * 0.0015) * swayScale;

    let extraY = 0;
    let extraZ = this.weaponKickZ;
    let extraRotX = this.recoilOffsetPitch * 0.65;
    let extraRotY = 0;
    let extraRotZ = 0;

    if (this.sprinting && this.adsAmount < 0.2) {
      extraRotX -= 0.14;
      extraRotY += 0.42;
      extraRotZ += 0.16;
      extraY -= 0.03;
    }
    if (this.equipTimer > 0) {
      extraY -= (this.equipTimer / w.equipTime) * 0.18;
      extraRotX -= 0.3;
    }
    if (this.reloading) {
      const p = 1 - Math.max(0, this.reloadTimer / w.reloadTime);
      const curve = Math.sin(p * Math.PI);
      extraY -= curve * 0.08;
      extraRotX += curve * 0.35;
      extraRotZ -= curve * 0.35;
      vm.magGroup.position.y = -Math.sin(Math.min(1, p * 1.4) * Math.PI) * 0.22;
    } else {
      vm.magGroup.position.y = 0;
    }
    if (this.meleeTimer > 0) {
      const m = Math.sin((1 - this.meleeTimer / 0.26) * Math.PI);
      extraZ -= m * 0.26;
      extraRotY += m * 0.55;
      extraRotZ += m * 0.45;
    }
    if (this.inspectTimer > 0) {
      const ins = Math.sin((1 - this.inspectTimer / 1.4) * Math.PI);
      extraRotY += ins * 0.72;
      extraRotZ -= ins * 0.25;
      extraY += ins * 0.04;
    }

    vm.root.position.set(
      posMix.x + this.swayX * swayScale + bobX,
      posMix.y + this.swayY * swayScale + bobGunY + extraY,
      posMix.z + extraZ
    );
    vm.root.rotation.set(extraRotX, extraRotY, extraRotZ);
    vm.boltGroup.position.z = this.boltKick;

    // Barricade preview hologram
    if (this.barricadeMode) {
      const p = this._computeBarricadePlacement();
      this.fx.updateBarricadePreview(true, p.x, p.y, p.z, p.yaw, p.valid);
    } else {
      this.fx.updateBarricadePreview(false);
    }
  }

  _fireOneRound(w, slot, vm, nowSeconds) {
    slot.mag -= 1;
    this.lastShotTime = nowSeconds;

    // Sample disc spread around true camera forward vector
    const spreadRad = this.currentSpread;
    const { yaw: spYaw, pitch: spPitch } = sampleDiscSpread(spreadRad);

    const shotQuat = this.camera.quaternion.clone();
    const spreadEuler = new THREE.Euler(spPitch, spYaw, 0, 'YXZ');
    shotQuat.multiply(new THREE.Quaternion().setFromEuler(spreadEuler));
    const shotDir = new THREE.Vector3(0, 0, -1).applyQuaternion(shotQuat).normalize();
    const shotOrigin = this.camera.position.clone();

    // Update learnable recoil pattern offset & spread bloom
    const pat = w.recoilPattern[Math.min(this.shotIndex, w.recoilPattern.length - 1)];
    const adsRecoilReduce = 1 - this.adsAmount * 0.28;
    this.recoilOffsetPitch += pat.p * adsRecoilReduce;
    this.recoilOffsetYaw += pat.y * adsRecoilReduce;
    this.shotIndex += 1;
    this.currentSpread = Math.min(w.maxSpread, this.currentSpread + w.spreadPerShot);

    // Muzzle flash, light, bolt blowback, brass casing, and audio
    vm.flashGroup.visible = true;
    vm.flashGroup.rotation.z = Math.random() * Math.PI * 2;
    this.muzzleFlashTimer = 0.045;
    this.muzzleLight.intensity = w.suppressed ? 1.5 : 6.0;
    this.muzzleLight.position.set(0.05, -0.05, -0.65);
    this.weaponKickZ = Math.min(0.06, this.weaponKickZ + 0.032);
    this.boltKick = 0.045;
    this.addTrauma(w.id === 'mk14' ? 0.14 : 0.065);
    this.audio.playGunshot(w.id, 0);

    const muzzleWorld = new THREE.Vector3();
    vm.muzzleAnchor.getWorldPosition(muzzleWorld);
    const ejectWorld = new THREE.Vector3();
    vm.ejectAnchor.getWorldPosition(ejectWorld);
    const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    this.fx.spawnShellCasing(ejectWorld, camRight, camUp);

    if (this.onShoot) {
      this.onShoot({ weapon: w, origin: shotOrigin, dir: shotDir, muzzleWorld });
    }
  }
}
