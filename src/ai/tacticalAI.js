import * as THREE from 'three';
import { WEAPONS, sampleDiscSpread } from '../core/weaponData.js';
import { buildTacticalOperative } from '../world/soldierModel.js';

/**
 * Admissible 3D Euclidean A* over the MapWorld navigation graph.
 * Exported standalone so automated tests can verify A* == Dijkstra (h=0).
 */
export function findPathAStar(navNodes, startId, goalId, useHeuristic = true) {
  if (startId === goalId) return [startId];
  const goal = navNodes[goalId];
  if (!goal) return [];

  const open = new Set([startId]);
  const cameFrom = new Map();
  const gScore = new Map([[startId, 0]]);
  const fScore = new Map();

  const h = (id) => {
    if (!useHeuristic) return 0;
    const n = navNodes[id];
    return Math.hypot(n.x - goal.x, n.y - goal.y, n.z - goal.z);
  };
  fScore.set(startId, h(startId));

  while (open.size > 0) {
    let current = -1;
    let bestF = Infinity;
    for (const id of open) {
      const f = fScore.get(id) ?? Infinity;
      if (f < bestF) {
        bestF = f;
        current = id;
      }
    }
    if (current === goalId) {
      const path = [current];
      while (cameFrom.has(current)) {
        current = cameFrom.get(current);
        path.push(current);
      }
      path.reverse();
      return path;
    }

    open.delete(current);
    const curNode = navNodes[current];
    for (const edge of curNode.neighbors) {
      const tentativeG = (gScore.get(current) ?? Infinity) + edge.cost;
      if (tentativeG < (gScore.get(edge.id) ?? Infinity)) {
        cameFrom.set(edge.id, current);
        gScore.set(edge.id, tentativeG);
        fScore.set(edge.id, tentativeG + h(edge.id));
        open.add(edge.id);
      }
    }
  }
  return [];
}

export function nearestNavNode(navNodes, pos) {
  let bestId = 0;
  let bestDist = Infinity;
  for (const n of navNodes) {
    const dy = (n.y - pos.y) * 2.2; // Penalize wrong floor
    const d = (n.x - pos.x) ** 2 + dy * dy + (n.z - pos.z) ** 2;
    if (d < bestDist) {
      bestDist = d;
      bestId = n.id;
    }
  }
  return bestId;
}

const DIFFICULTY = {
  recruit: { reaction: 0.58, aimLerp: 4.5, spreadMult: 5.5, firstShotScatter: 0.14, burstLen: 3, burstPause: 0.85, speedMult: 0.84, dmgMult: 0.45 },
  hardened: { reaction: 0.36, aimLerp: 7.5, spreadMult: 3.4, firstShotScatter: 0.09, burstLen: 4, burstPause: 0.58, speedMult: 0.96, dmgMult: 0.58 },
  veteran: { reaction: 0.22, aimLerp: 11.0, spreadMult: 2.1, firstShotScatter: 0.05, burstLen: 5, burstPause: 0.36, speedMult: 1.04, dmgMult: 0.72 },
};

/**
 * Layered Tactical AI Duelist (Perceive -> Decide -> Path -> Steer -> Animate)
 */
export class TacticalAI {
  constructor({ scene, mapWorld, fx, audio, camoMap = null, onShoot, onThrow }) {
    this.scene = scene;
    this.mapWorld = mapWorld;
    this.fx = fx;
    this.audio = audio;
    this.onShoot = onShoot;
    this.onThrow = onThrow;

    this.rig = buildTacticalOperative('enemy', 0xff4b3a, camoMap);
    this.scene.add(this.rig.root);

    this.difficultyKey = 'hardened';
    this.weaponId = 'm4a1';
    this.pos = new THREE.Vector3(0, 0, 20);
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.aimPitch = 0;
    this.hp = 100;
    this.maxHp = 100;
    this.alive = true;
    this.crouching = false;

    this.mag = 30;
    this.reloading = false;
    this.reloadTimer = 0;
    this.fragCount = 1;
    this.stunTimer = 0;

    // Blackboard (updated at ~8 Hz)
    this.bb = {
      canSeePlayer: false,
      lastKnownPos: null,
      heardPos: null,
      timeSinceSeen: 99,
      reactionTimer: 0,
      engagedShots: 0,
    };
    this.perceptionTimer = 0;
    this.state = 'ADVANCE'; // ADVANCE | ENGAGE | SEARCH | RELOAD_COVER | OVERTIME
    this.stateTime = 0;

    // Pathing
    this.path = [];
    this.pathIndex = 0;
    this.repathTimer = 0;
    this.strafeDir = 1;
    this.strafeTimer = 0;
    this.nextShotTime = 0;
    this.burstCount = 0;
    this.burstPauseTimer = 0;
    this.stepDist = 0;
    this.fragCooldown = 3.0;
    this.raycaster = new THREE.Raycaster();
  }

  setDifficulty(key) {
    this.difficultyKey = DIFFICULTY[key] ? key : 'hardened';
  }

  resetForRound(spawnVec, yawAngle, weaponId = 'm4a1') {
    this.weaponId = WEAPONS[weaponId] ? weaponId : 'm4a1';
    const w = WEAPONS[this.weaponId];
    this.pos.copy(spawnVec);
    this.vel.set(0, 0, 0);
    this.yaw = yawAngle;
    this.aimPitch = 0;
    this.hp = this.maxHp;
    this.alive = true;
    this.crouching = false;
    this.mag = w.magSize;
    this.reloading = false;
    this.reloadTimer = 0;
    this.fragCount = 1;
    this.stunTimer = 0;
    this.fragCooldown = 4.0;

    this.bb = {
      canSeePlayer: false,
      lastKnownPos: null,
      heardPos: null,
      timeSinceSeen: 99,
      reactionTimer: 0,
      engagedShots: 0,
    };
    this.state = 'ADVANCE';
    this.stateTime = 0;
    this.path = [];
    this.pathIndex = 0;
    this.repathTimer = 0;
    this.burstCount = 0;
    this.burstPauseTimer = 0;

    this.rig.resetPose();
    this.rig.root.position.copy(this.pos);
    this.rig.root.rotation.y = this.yaw;
  }

  notifyPlayerNoise(noisePos, suppressed = false) {
    if (!this.alive) return;
    const dist = this.pos.distanceTo(noisePos);
    const maxHear = suppressed ? 9 : 34;
    if (dist <= maxHear) {
      this.bb.heardPos = noisePos.clone();
      if (!this.bb.lastKnownPos) {
        this.bb.lastKnownPos = noisePos.clone();
      }
    }
  }

  applyStun(duration = 2.3) {
    if (!this.alive) return;
    this.stunTimer = Math.max(this.stunTimer, duration);
  }

  takeDamage(amount, attackerPos = null) {
    if (!this.alive) return false;
    this.hp = Math.max(0, this.hp - amount);
    this.rig.triggerFlinch();
    if (attackerPos && !this.bb.canSeePlayer) {
      this.bb.lastKnownPos = attackerPos.clone();
      this.bb.timeSinceSeen = 0.5;
      // Turn toward unseen attacker with short delay
      this.bb.reactionTimer = Math.max(this.bb.reactionTimer, 0.12);
    }
    if (this.hp <= 0) {
      this.alive = false;
      return true;
    }
    return false;
  }

  _perceive(playerPos, playerAlive, playerCrouching) {
    if (!playerAlive) {
      this.bb.canSeePlayer = false;
      return;
    }
    const eyeOrigin = new THREE.Vector3(this.pos.x, this.pos.y + (this.crouching ? 1.0 : 1.54), this.pos.z);
    const targets = [
      new THREE.Vector3(playerPos.x, playerPos.y + (playerCrouching ? 0.95 : 1.56), playerPos.z),
      new THREE.Vector3(playerPos.x, playerPos.y + (playerCrouching ? 0.65 : 1.15), playerPos.z),
    ];

    let spotted = false;
    for (const tgt of targets) {
      const toTgt = new THREE.Vector3().subVectors(tgt, eyeOrigin);
      const dist = toTgt.length();
      if (dist > 55) continue;
      toTgt.normalize();

      // View cone check (~125 deg FOV when searching, 360 if close < 5m)
      const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      const dot = fwd.x * toTgt.x + fwd.z * toTgt.z;
      if (dist > 5 && dot < 0.28) continue;

      this.raycaster.set(eyeOrigin, toTgt);
      this.raycaster.far = dist;
      const hits = this.raycaster.intersectObjects(this.mapWorld.shootables, false);
      if (hits.length === 0 || hits[0].distance >= dist - 0.3) {
        spotted = true;
        break;
      }
    }

    if (spotted) {
      if (!this.bb.canSeePlayer) {
        this.bb.reactionTimer = DIFFICULTY[this.difficultyKey].reaction;
        this.bb.engagedShots = 0;
      }
      this.bb.canSeePlayer = true;
      this.bb.lastKnownPos = playerPos.clone();
      this.bb.timeSinceSeen = 0;
    } else {
      this.bb.canSeePlayer = false;
    }
  }

  _planPathTo(targetPos) {
    const startId = nearestNavNode(this.mapWorld.navNodes, this.pos);
    const goalId = nearestNavNode(this.mapWorld.navNodes, targetPos);
    const path = findPathAStar(this.mapWorld.navNodes, startId, goalId, true);
    if (path.length > 0) {
      this.path = path;
      this.pathIndex = path.length > 1 ? 1 : 0;
    }
  }

  update(dt, nowSeconds, playerPos, playerAlive, playerCrouching, overtimeActive) {
    if (!this.alive) {
      this.rig.update(dt, { alive: false });
      return;
    }

    const diff = DIFFICULTY[this.difficultyKey];
    const w = WEAPONS[this.weaponId];

    // Stunned by flashbang
    if (this.stunTimer > 0) {
      this.stunTimer -= dt;
      this.rig.update(dt, { speed: 0, isCrouching: true, aimPitch: -0.35, alive: true });
      return;
    }

    // Reload timer
    if (this.reloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.mag = w.magSize;
        this.reloading = false;
      }
    }

    this.stateTime += dt;
    this.bb.timeSinceSeen += dt;
    if (this.fragCooldown > 0) this.fragCooldown -= dt;
    if (this.bb.reactionTimer > 0) this.bb.reactionTimer = Math.max(0, this.bb.reactionTimer - dt);

    // 1. Perception at ~8 Hz
    this.perceptionTimer -= dt;
    if (this.perceptionTimer <= 0) {
      this.perceptionTimer = 0.125;
      this._perceive(playerPos, playerAlive, playerCrouching);
    }

    // 2. State Decision with hysteresis (minimum state hold 0.35s)
    if (this.stateTime > 0.35) {
      if (this.reloading && this.mag <= 0) {
        this.state = 'RELOAD_COVER';
      } else if (this.bb.canSeePlayer) {
        this.state = 'ENGAGE';
      } else if (overtimeActive && !this.bb.canSeePlayer) {
        this.state = 'OVERTIME';
      } else if (this.bb.lastKnownPos && this.bb.timeSinceSeen < 8.0) {
        this.state = 'SEARCH';
      } else {
        this.state = 'ADVANCE';
      }
    }

    // 3. Pathing & Steering
    this.repathTimer -= dt;
    let moveVec = new THREE.Vector3();
    let desiredYaw = this.yaw;
    let desiredPitch = 0;

    if (this.state === 'ENGAGE' && playerAlive) {
      const toPlayer = new THREE.Vector3().subVectors(playerPos, this.pos);
      const dist = Math.hypot(toPlayer.x, toPlayer.z);
      desiredYaw = Math.atan2(-toPlayer.x, -toPlayer.z);
      const targetEyeY = playerPos.y + (playerCrouching ? 0.92 : 1.42);
      const myEyeY = this.pos.y + (this.crouching ? 1.0 : 1.54);
      desiredPitch = Math.atan2(targetEyeY - myEyeY, Math.max(0.5, dist));

      // Strafe & occasional crouch in gunfights
      this.strafeTimer -= dt;
      if (this.strafeTimer <= 0) {
        this.strafeTimer = 0.7 + Math.random() * 0.9;
        this.strafeDir = Math.random() < 0.5 ? -1 : 1;
        this.crouching = Math.random() < 0.25 && dist > 6;
      }

      const right = new THREE.Vector3(Math.cos(desiredYaw), 0, -Math.sin(desiredYaw));
      const fwd = new THREE.Vector3(-Math.sin(desiredYaw), 0, -Math.cos(desiredYaw));
      moveVec.addScaledVector(right, this.strafeDir * 0.85);
      if (dist > 14) moveVec.addScaledVector(fwd, 0.55);
      else if (dist < 5) moveVec.addScaledVector(fwd, -0.5);

      // Fire bursts once reaction delay expires
      if (this.bb.reactionTimer <= 0 && !this.reloading && this.mag > 0) {
        if (this.burstPauseTimer > 0) {
          this.burstPauseTimer -= dt;
        } else if (nowSeconds >= this.nextShotTime) {
          this._fireAtPlayer(w, diff, playerPos, playerCrouching, nowSeconds);
          this.burstCount++;
          if (this.burstCount >= diff.burstLen) {
            this.burstCount = 0;
            this.burstPauseTimer = diff.burstPause;
          }
        }
      } else if (this.mag <= 0 && !this.reloading) {
        this.reloading = true;
        this.reloadTimer = w.reloadTime;
      }
    } else {
      this.crouching = false;

      // Consider throwing a frag grenade if player was recently spotted behind cover
      if (
        this.state === 'SEARCH' &&
        this.fragCount > 0 &&
        this.fragCooldown <= 0 &&
        this.bb.lastKnownPos &&
        this.bb.timeSinceSeen > 1.0 &&
        this.bb.timeSinceSeen < 3.8
      ) {
        const d = this.pos.distanceTo(this.bb.lastKnownPos);
        if (d > 7 && d < 24) {
          this.fragCount--;
          this.fragCooldown = 10;
          const throwDir = new THREE.Vector3().subVectors(this.bb.lastKnownPos, this.pos);
          throwDir.y = 0;
          throwDir.normalize();
          const spawn = this.pos.clone().add(new THREE.Vector3(0, 1.5, 0)).addScaledVector(throwDir, 0.6);
          const vel = throwDir.multiplyScalar(Math.min(18, d * 0.9)).add(new THREE.Vector3(0, 5.2, 0));
          if (this.onThrow) this.onThrow('frag', spawn, vel);
        }
      }

      if (this.repathTimer <= 0 || this.path.length === 0) {
        this.repathTimer = 0.65;
        let goal = new THREE.Vector3(0, 0.34, 0);
        if (this.state === 'OVERTIME') {
          goal.set(0, 0.34, 0);
        } else if (this.state === 'SEARCH' && this.bb.lastKnownPos) {
          goal.copy(this.bb.lastKnownPos);
        } else {
          // Tactical route: pick center, container flank, or 2nd floor terrace/catwalk
          const tacticalSpots = [
            new THREE.Vector3(0, 0.34, 0),
            new THREE.Vector3(-12, 0.12, 0),
            new THREE.Vector3(12, 0.12, 0),
            new THREE.Vector3(0, 3.6, 14.5),
            new THREE.Vector3(-5.5, 0.14, -14.5),
          ];
          goal = tacticalSpots[Math.floor(Math.random() * tacticalSpots.length)];
        }
        this._planPathTo(goal);
      }

      if (this.path.length > 0 && this.pathIndex < this.path.length) {
        const wp = this.mapWorld.navNodes[this.path[this.pathIndex]];
        const dx = wp.x - this.pos.x;
        const dz = wp.z - this.pos.z;
        const dist2D = Math.hypot(dx, dz);
        if (dist2D < 0.9) {
          this.pathIndex++;
        } else {
          moveVec.set(dx / dist2D, 0, dz / dist2D);
          desiredYaw = Math.atan2(-dx, -dz);
        }
      }
    }

    // Smooth yaw & pitch turn
    let yawDiff = desiredYaw - this.yaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    this.yaw += yawDiff * Math.min(1, dt * diff.aimLerp);
    this.aimPitch += (desiredPitch - this.aimPitch) * Math.min(1, dt * 10);

    // Move & resolve collisions against MapWorld
    if (moveVec.lengthSq() > 0.001) moveVec.normalize();
    const moveSpeed = (this.crouching ? 2.9 : this.state === 'ENGAGE' ? 4.3 : 5.4) * diff.speedMult;
    this.vel.x += (moveVec.x * moveSpeed - this.vel.x) * Math.min(1, dt * 12);
    this.vel.z += (moveVec.z * moveSpeed - this.vel.z) * Math.min(1, dt * 12);

    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    const res = this.mapWorld.resolveCapsuleMove(this.pos, 0.38, this.crouching ? 1.1 : 1.78);
    this.pos.x = res.x;
    this.pos.z = res.z;
    this.pos.y += (res.supportY - this.pos.y) * Math.min(1, dt * 16);

    // Spatial footsteps
    const hSpeed = Math.hypot(this.vel.x, this.vel.z);
    if (hSpeed > 0.8) {
      this.stepDist += hSpeed * dt;
      if (this.stepDist > 1.75) {
        this.stepDist = 0;
        const surf = this.mapWorld.getSurfaceAt(this.pos.x, this.pos.z, this.pos.y);
        const distToPlayer = this.pos.distanceTo(playerPos);
        this.audio.playFootstep(surf, hSpeed > 4.8, distToPlayer);
      }
    }

    // Update 3D soldier visual rig
    this.rig.root.position.copy(this.pos);
    this.rig.root.rotation.y = this.yaw;
    this.rig.update(dt, {
      speed: hSpeed,
      isCrouching: this.crouching,
      aimPitch: this.aimPitch,
      alive: true,
    });
  }

  _fireAtPlayer(w, diff, playerPos, playerCrouching, nowSeconds) {
    this.mag -= 1;
    this.nextShotTime = nowSeconds + 1.0 / w.fireRate;
    this.rig.triggerFlash();

    const muzzleWorld = new THREE.Vector3();
    this.rig.muzzleAnchor.getWorldPosition(muzzleWorld);

    const aimTarget = new THREE.Vector3(
      playerPos.x,
      playerPos.y + (playerCrouching ? 0.82 : 1.32),
      playerPos.z
    );
    const dir = new THREE.Vector3().subVectors(aimTarget, muzzleWorld).normalize();

    // Fair early-shot scatter (first 2 shots deliberately miss wider so human can react)
    const earlyPenalty = this.bb.engagedShots < 2 ? diff.firstShotScatter : 0;
    this.bb.engagedShots++;
    const spread = w.baseSpread * diff.spreadMult + earlyPenalty;
    const { yaw: sy, pitch: sp } = sampleDiscSpread(spread);
    dir.applyEuler(new THREE.Euler(sp, sy, 0, 'YXZ')).normalize();

    const dist = this.pos.distanceTo(playerPos);
    this.audio.playGunshot(this.weaponId, dist);

    if (this.onShoot) {
      this.onShoot({ weapon: w, origin: muzzleWorld, dir, muzzleWorld });
    }
  }
}
