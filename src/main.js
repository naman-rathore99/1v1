import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createMaterialLibrary } from './core/textures.js';
import { WEAPONS, computeShotDamage } from './core/weaponData.js';
import { AudioEngine } from './core/audioEngine.js';
import { PlayerController } from './core/playerController.js';
import { MapWorld } from './world/mapBuilder.js';
import { FXManager } from './world/fxManager.js';
import { TacticalAI } from './ai/tacticalAI.js';
import { buildTacticalOperative } from './world/soldierModel.js';
import { HUDController } from './ui/hudController.js';
import { LANClient } from './net/lanClient.js';
import { TouchControls } from './ui/touchControls.js';
import {
  DEFAULT_TOUCH_LAYOUT,
  KEYBIND_LABELS,
  createDefaultConfig,
  formatKeyCode,
  loadControlsConfig,
  rebindAction,
  saveControlsConfig,
} from './core/controlsConfig.js';

/**
 * IRONFRONT 1v1 — Main Game Entry Point
 * Follows threejs-scene-setup (r187 Timer, capped DPR, context restore) and
 * threejs-materials-lighting (PMREM RoomEnvironment IBL, ACESFilmicToneMapping, PCFShadowMap).
 */
class IronfrontGame {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x6b6761, 0.0075);

    this.camera = new THREE.PerspectiveCamera(88, window.innerWidth / window.innerHeight, 0.06, 320);
    this.scene.add(this.camera);

    this._setupLightingAndIBL();

    this.mats = createMaterialLibrary();
    this.mapWorld = new MapWorld(this.scene, this.mats);
    this.fx = new FXManager(this.scene, this.mapWorld, this.mats);
    this.audio = new AudioEngine();
    this.hud = new HUDController();
    this.lan = new LANClient();

    this.raycaster = new THREE.Raycaster();
    this.timer = new THREE.Timer();
    this.timer.connect(document);

    this.controls = loadControlsConfig();

    // Player controller
    this.player = new PlayerController({
      camera: this.camera,
      scene: this.scene,
      mapWorld: this.mapWorld,
      fx: this.fx,
      audio: this.audio,
      mats: this.mats,
      controls: this.controls,
      onShoot: (info) => this._handlePlayerShot(info),
      onMelee: () => this._handlePlayerMelee(),
      onThrow: (kind, pos, vel) => this._handleThrow('player', kind, pos, vel),
      onDeployBarricade: (p) => this._handleDeployBarricade('player', p),
    });

    this.touchControls = new TouchControls({
      controls: this.controls,
      player: this.player,
      onPause: () => {
        if (this.screen === 'playing') {
          this.screen = 'paused';
          document.exitPointerLock?.();
          this.hud.setScreen('paused');
          this.touchControls.setPlaying(false);
        }
      },
      onArmoryAction: (act) => {
        if (!this.player.nearbyArmory || !this.player.alive) return;
        if (act === 'ar') this.player.swapPrimaryWeapon('m4a1');
        else if (act === 'smg') this.player.swapPrimaryWeapon('mp5sd');
        else if (act === 'sniper') this.player.swapPrimaryWeapon('ax50');
        else if (act === 'vest') this.player.refillVestAndAmmo();
      },
    });
    this.hud.refreshControlLabels(this.controls);

    // AI Opponent
    this.ai = new TacticalAI({
      scene: this.scene,
      mapWorld: this.mapWorld,
      fx: this.fx,
      audio: this.audio,
      camoMap: this.mats.camoMap,
      onShoot: (info) => this._handleAIShot(info),
      onThrow: (kind, pos, vel) => this._handleThrow('enemy', kind, pos, vel),
    });

    // LAN Remote Opponent Rig
    this.remoteRig = buildTacticalOperative('enemy', 0xff4b3a, this.mats.camoMap);
    this.remoteRig.root.visible = false;
    this.scene.add(this.remoteRig.root);
    this.remoteState = {
      pos: new THREE.Vector3(0, 0, 20),
      targetPos: new THREE.Vector3(0, 0, 20),
      yaw: 0,
      pitch: 0,
      crouching: false,
      hp: 100,
      alive: true,
    };

    // Match State
    this.screen = 'lobby'; // 'lobby' | 'playing' | 'paused' | 'debrief'
    this.mode = 'ai';      // 'ai' | 'practice' | 'lan'
    this.difficulty = 'hardened';
    this.selectedWeapon = 'm4a1';
    this.selectedMap = 'sector7';
    this.scoreYou = 0;
    this.scoreEnemy = 0;
    this.targetWins = 4;
    this.roundNum = 1;
    this.roundPhase = 'LOBBY'; // 'LOBBY' | 'COUNTDOWN' | 'ACTIVE' | 'ROUND_END' | 'MATCH_END'
    this.roundTimer = 90;
    this.overtimeActive = false;
    this.overtimePlayerHold = 0;
    this.overtimeEnemyHold = 0;
    this.roundBannerTimer = 0;
    this.uavSweepTimer = 5.0;
    this.lanNetTick = 0;
    this.stats = { kills: 0, deaths: 0, headshots: 0, shotsFired: 0, shotsHit: 0, damageDealt: 0 };

    this._bindUI();
    this._bindContextAndResize();
    this._exposeDebugHooks();

    this.hud.setScreen('lobby');
    this.ai.rig.root.visible = false;
    this.renderer.setAnimationLoop(() => this._tick());
  }

  _setupLightingAndIBL() {
    // Procedural IBL via PMREM + RoomEnvironment (threejs-materials-lighting)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.scene.environment = pmrem.fromScene(roomEnv, 0.04).texture;
    this.scene.environmentIntensity = 0.42;
    roomEnv.dispose();
    pmrem.dispose();

    // Cool sky / warm bounced earth hemisphere fill
    const hemi = new THREE.HemisphereLight(0xb2cff0, 0x6b5744, 1.05);
    this.scene.add(hemi);

    // Golden-hour key directional sunlight with tightly fitted shadow frustum
    const sun = new THREE.DirectionalLight(0xffe1bd, 3.2);
    sun.position.set(24, 34, -18);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.025;
    const sc = sun.shadow.camera;
    sc.near = 4;
    sc.far = 96;
    sc.left = -32;
    sc.right = 32;
    sc.top = 34;
    sc.bottom = -34;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sunLight = sun;
  }

  _bindContextAndResize() {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.renderer.shadowMap.needsUpdate = true;
    });

    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.canvas;
      this.player.pointerLocked = locked;
      if (!locked && this.screen === 'playing' && !this.touchControls?.isActive()) {
        this.screen = 'paused';
        this.hud.setScreen('paused');
        this.touchControls?.setPlaying(false);
      } else if (locked && this.screen === 'paused') {
        this.screen = 'playing';
        this.hud.setScreen('playing');
        this.touchControls?.setPlaying(true);
      }
    });
  }

  _bindUI() {
    // Mode buttons
    document.querySelectorAll('.mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playUIClick();
        document.querySelectorAll('.mode-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.mode = btn.dataset.mode;
        document.getElementById('ai-diff-panel').classList.toggle('hidden', this.mode !== 'ai');
        document.getElementById('lan-panel').classList.toggle('hidden', this.mode !== 'lan');
      });
    });

    // Difficulty buttons
    document.querySelectorAll('.seg-btn[data-diff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playUIClick();
        document.querySelectorAll('.seg-btn[data-diff]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.difficulty = btn.dataset.diff;
        this.ai.setDifficulty(this.difficulty);
      });
    });

    // Weapon cards
    document.querySelectorAll('.weapon-card').forEach((card) => {
      card.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playUIClick();
        document.querySelectorAll('.weapon-card').forEach((c) => c.classList.remove('active'));
        card.classList.add('active');
        this.selectedWeapon = card.dataset.weapon;
      });
    });

    // Map cards (select Sector-7, Monsoon Cargo Port, or Al-Qadim Outpost live!)
    document.querySelectorAll('.map-card').forEach((card) => {
      card.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playUIClick();
        this.selectMap(card.dataset.map, true);
      });
    });

    // LAN join
    document.getElementById('btn-lan-connect').addEventListener('click', async () => {
      this.audio.unlock();
      const code = document.getElementById('lan-room-input').value.trim();
      const status = document.getElementById('lan-status');
      status.textContent = 'Connecting to room...';
      try {
        const res = await this.lan.connect(code);
        status.textContent = `Joined ${res.room} as ${res.role.toUpperCase()} (${res.playerCount}/2 players). Click Deploy!`;
        this._setupLANHandlers();
      } catch (err) {
        status.textContent = err.message;
      }
    });

    // Deploy button
    document.getElementById('btn-deploy').addEventListener('click', async () => {
      this.audio.unlock();
      this.audio.playUIClick();
      if (this.mode === 'lan' && !this.lan.connected) {
        const code = document.getElementById('lan-room-input').value.trim();
        const status = document.getElementById('lan-status');
        try {
          const res = await this.lan.connect(code);
          status.textContent = `Joined ${res.room} as ${res.role.toUpperCase()} (${res.playerCount}/2 players).`;
          this._setupLANHandlers();
        } catch (err) {
          status.textContent = err.message;
          return;
        }
      }
      this.startMatch();
    });

    // Pause / Resume / Abort + In-Match Gun Section switcher
    document.querySelectorAll('.pause-gun-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.unlock();
        const wid = btn.dataset.weapon;
        this.selectedWeapon = wid;
        this.player.swapPrimaryWeapon(wid);
        document.querySelectorAll('.pause-gun-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.hud.addKillfeed('ARMORY', WEAPONS[wid].name, 'EQUIPPED', false);
      });
    });
    document.getElementById('btn-resume').addEventListener('click', () => {
      this.audio.unlock();
      this.screen = 'playing';
      this.hud.setScreen('playing');
      this.touchControls.setPlaying(true);
      this._requestPointerLockSafe();
    });
    document.getElementById('btn-abort-match').addEventListener('click', () => {
      this.lan.disconnect();
      this.roundPhase = 'LOBBY';
      this.screen = 'lobby';
      this.hud.setScreen('lobby');
      this.touchControls.setPlaying(false);
      this.hud.showRoundBanner(false);
    });

    // Settings + Customizer + Keybinds
    const syncSettingsUI = () => {
      document.getElementById('set-control-mode').value = this.controls.controlMode;
      document.getElementById('set-touch-sens').value = String(this.controls.touchSens);
      document.getElementById('val-touch-sens').textContent = `${this.controls.touchSens.toFixed(2)}x`;
      document.getElementById('set-touch-ads-toggle').checked = this.controls.touchAdsToggle;
      document.getElementById('set-touch-sprint').checked = this.controls.autoSprintPush;
      document.getElementById('tc-scale-slider').value = String(this.controls.touchScale);
    };

    const renderRebindGrid = (listeningAction = null) => {
      const grid = document.getElementById('rebind-grid');
      if (!grid) return;
      grid.innerHTML = '';
      for (const [action, label] of Object.entries(KEYBIND_LABELS)) {
        const row = document.createElement('div');
        row.className = 'rebind-row';
        const span = document.createElement('span');
        span.textContent = label;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'rebind-key-btn' + (listeningAction === action ? ' listening' : '');
        btn.textContent = listeningAction === action ? 'PRESS KEY...' : formatKeyCode(this.controls.keybinds[action]);
        btn.addEventListener('click', () => {
          this.audio.playUIClick();
          this.player.rebindCapture = true;
          renderRebindGrid(action);
          const onCapture = (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            window.removeEventListener('keydown', onCapture, true);
            this.player.rebindCapture = false;
            if (ev.code !== 'Escape') {
              rebindAction(this.controls, action, ev.code);
              this.hud.refreshControlLabels(this.controls);
            }
            renderRebindGrid(null);
          };
          window.addEventListener('keydown', onCapture, true);
        });
        row.append(span, btn);
        grid.appendChild(row);
      }
    };
    syncSettingsUI();
    renderRebindGrid();

    const openSettings = () => {
      this.audio.unlock();
      this.audio.playUIClick();
      syncSettingsUI();
      renderRebindGrid();
      this.hud.showSettings(true);
    };
    document.getElementById('btn-open-settings').addEventListener('click', openSettings);
    document.getElementById('btn-open-settings-pause').addEventListener('click', openSettings);
    document.getElementById('btn-close-settings').addEventListener('click', () => {
      this.audio.playUIClick();
      this.player.rebindCapture = false;
      this.hud.showSettings(false);
      this.touchControls.syncVisibility();
    });

    const launchCustomizer = () => {
      this.audio.playUIClick();
      this.hud.showSettings(false);
      const scaleSlider = document.getElementById('tc-scale-slider');
      if (scaleSlider) scaleSlider.value = String(this.controls.touchScale);
      this.touchControls.setCustomizeMode(true, () => {
        if (this.screen === 'playing') this.touchControls.setPlaying(true);
      });
    };
    document.getElementById('btn-customize-hud')?.addEventListener('click', launchCustomizer);
    document.getElementById('btn-customize-pause')?.addEventListener('click', launchCustomizer);

    document.getElementById('btn-reset-controls')?.addEventListener('click', () => {
      this.audio.playUIClick();
      const fresh = createDefaultConfig();
      this.controls.keybinds = fresh.keybinds;
      this.controls.touchLayout = structuredClone(DEFAULT_TOUCH_LAYOUT);
      this.controls.controlMode = fresh.controlMode;
      this.controls.touchSens = fresh.touchSens;
      this.controls.touchScale = fresh.touchScale;
      this.controls.autoSprintPush = fresh.autoSprintPush;
      this.controls.touchAdsToggle = fresh.touchAdsToggle;
      saveControlsConfig(this.controls);
      this.touchControls.applyLayout();
      this.touchControls.syncVisibility();
      this.hud.refreshControlLabels(this.controls);
      syncSettingsUI();
      renderRebindGrid();
    });

    document.getElementById('set-control-mode')?.addEventListener('change', (e) => {
      this.controls.controlMode = e.target.value;
      saveControlsConfig(this.controls);
      this.touchControls.syncVisibility();
    });
    document.getElementById('set-touch-sens')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      this.controls.touchSens = val;
      document.getElementById('val-touch-sens').textContent = `${val.toFixed(2)}x`;
      saveControlsConfig(this.controls);
    });
    document.getElementById('set-touch-ads-toggle')?.addEventListener('change', (e) => {
      this.controls.touchAdsToggle = e.target.checked;
      saveControlsConfig(this.controls);
    });
    document.getElementById('set-touch-sprint')?.addEventListener('change', (e) => {
      this.controls.autoSprintPush = e.target.checked;
      saveControlsConfig(this.controls);
    });

    document.getElementById('set-sens').addEventListener('input', (e) => {
      const val = Number(e.target.value);
      document.getElementById('val-sens').textContent = `${val.toFixed(2)}x`;
      this.player.sensitivity = 0.0021 * val;
    });
    document.getElementById('set-fov').addEventListener('input', (e) => {
      const val = Number(e.target.value);
      document.getElementById('val-fov').textContent = `${val}°`;
      this.player.hipFov = val;
    });
    document.getElementById('set-vol').addEventListener('input', (e) => {
      const val = Number(e.target.value);
      document.getElementById('val-vol').textContent = `${Math.round(val * 100)}%`;
      this.audio.setVolume('master', val);
    });
    document.getElementById('set-gfx').addEventListener('change', (e) => {
      const high = e.target.value === 'high';
      this.renderer.setPixelRatio(high ? Math.min(window.devicePixelRatio, 1.5) : 1.0);
      this.renderer.shadowMap.enabled = high;
      this.sunLight.castShadow = high;
    });
    document.getElementById('set-reduce-shake').addEventListener('change', (e) => {
      this.player.shakeScale = e.target.checked ? 0.2 : 1.0;
    });
    document.getElementById('set-reduce-flash').addEventListener('change', (e) => {
      this.hud.reduceFlashes = e.target.checked;
    });

    // Debrief actions
    document.getElementById('btn-rematch').addEventListener('click', () => {
      this.audio.unlock();
      this.startMatch();
    });
    document.getElementById('btn-debrief-lobby').addEventListener('click', () => {
      this.roundPhase = 'LOBBY';
      this.screen = 'lobby';
      this.hud.setScreen('lobby');
      this.touchControls.setPlaying(false);
    });

    // Prevent context menu on right-click ADS
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // Clicking canvas during active desktop gameplay locks pointer if lost
    this.canvas.addEventListener('mousedown', (e) => {
      if (this.screen === 'playing' && !this.player.pointerLocked && !this.touchControls.isActive()) {
        this._requestPointerLockSafe();
      }
    });
  }

  _requestPointerLockSafe() {
    if (this.touchControls?.isActive()) return;
    try {
      const p = this.canvas.requestPointerLock?.();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      // Headless / sandbox browsers may reject pointer lock gracefully
    }
  }

  selectMap(mapId, notifyLan = false) {
    const cfg = this.mapWorld.loadMap(mapId);
    this.selectedMap = cfg.id;
    this.fx.clearDynamicRoundObjects();
    this.ai.path = [];
    if (this.sunLight) {
      this.sunLight.color.setHex(cfg.sunColor);
      this.sunLight.intensity = cfg.sunIntensity;
    }
    this.hud.setMapLabel(cfg.name.split(' ')[0]);
    document.querySelectorAll('.map-card').forEach((c) => {
      c.classList.toggle('active', c.dataset.map === cfg.id);
    });
    const noteEl = document.getElementById('map-desc-note');
    if (noteEl) noteEl.textContent = cfg.desc;
    if (notifyLan && this.lan.connected && this.lan.role === 'alpha') {
      this.lan.send({ type: 'select_map', mapId: cfg.id });
    }
  }

  _setupLANHandlers() {
    this.lan.on('room_state', (msg) => {
      if (msg.mapId && msg.mapId !== this.selectedMap) {
        this.selectMap(msg.mapId, false);
      }
      const status = document.getElementById('lan-status');
      if (status) {
        status.textContent = `Room ${this.lan.roomCode}: ${msg.playerCount}/2 players connected (${this.lan.role?.toUpperCase()} · ${this.selectedMap.toUpperCase()}).`;
      }
      if (msg.playerCount === 2 && this.screen === 'playing') {
        this.hud.addKillfeed('SYSTEM', 'LINK', 'RIVAL-2 JOINED', false);
      }
    });
    this.lan.on('opponent_left', () => {
      this.hud.addKillfeed('SYSTEM', 'LINK', 'RIVAL-2 DISCONNECTED', false);
      // If local player died just as opponent disconnected, revive cleanly so player isn't stuck down
      if (!this.player.alive && this.roundPhase === 'ROUND_END') {
        this._beginRound();
      }
    });
    this.lan.on('match_sync', (msg) => {
      if (this.screen !== 'playing') return;
      if (msg.mapId && msg.mapId !== this.selectedMap) {
        this.selectMap(msg.mapId, false);
      }
      this.scoreYou = 0;
      this.scoreEnemy = 0;
      this.roundNum = msg.roundNum || 1;
      this._beginRound();
      this.hud.addKillfeed('SYSTEM', 'MATCH', '1v1 DUEL LIVE', false);
    });
    this.lan.on('state', (msg) => {
      if (typeof msg.roundNum === 'number' && msg.roundNum !== this.roundNum) return;
      this.remoteState.targetPos.set(msg.x, msg.y, msg.z);
      this.remoteState.yaw = msg.yaw;
      this.remoteState.pitch = msg.pitch;
      this.remoteState.crouching = msg.crouching;
      this.remoteState.alive = msg.alive;
    });
    this.lan.on('shot', (msg) => {
      const start = new THREE.Vector3(msg.mx, msg.my, msg.mz);
      const end = new THREE.Vector3(msg.hx, msg.hy, msg.hz);
      this.fx.spawnTracer(start, end);
      this.remoteRig.triggerFlash();
      this.audio.playGunshot(msg.weaponId || 'm4a1', this.player.pos.distanceTo(start));
      if (!WEAPONS[msg.weaponId]?.suppressed) {
        this.hud.triggerEnemyPing(this.remoteState.pos);
      }
    });
    this.lan.on('damage', (msg) => {
      if (this.roundPhase !== 'ACTIVE') return;
      this.hud.triggerDamageArc(this.remoteState.pos);
      const died = this.player.takeDamage(msg.amount);
      if (died) {
        this.stats.deaths++;
        this.lan.send({ type: 'eliminated', weaponId: msg.weaponId, headshot: msg.headshot });
        this._endRound(false, msg.headshot ? 'HEADSHOT BY OPPONENT' : 'ELIMINATED BY OPPONENT');
      }
    });
    this.lan.on('eliminated', (msg) => {
      if (this.roundPhase !== 'ACTIVE') return;
      this.stats.kills++;
      if (msg.headshot) this.stats.headshots++;
      const wName = WEAPONS[msg.weaponId]?.name || msg.weaponId || 'RIFLE';
      this.hud.addKillfeed('YOU', wName, 'RIVAL-2', msg.headshot);
      this._endRound(true, msg.headshot ? 'HEADSHOT ELIMINATION' : 'HOSTILE ELIMINATED');
    });
    this.lan.on('overtime_win', () => {
      if (this.roundPhase !== 'ACTIVE') return;
      this._endRound(false, 'RIVAL-2 CAPTURED OVERTIME FLAG');
    });
    this.lan.on('barricade', (msg) => {
      this.fx.spawnBarricade(msg.x, msg.y, msg.z, msg.yaw, 'enemy');
    });
    this.lan.on('throw', (msg) => {
      this._handleThrow('enemy', msg.kind, new THREE.Vector3(msg.x, msg.y, msg.z), new THREE.Vector3(msg.vx, msg.vy, msg.vz), true);
    });
    this.lan.on('round_reset', (msg) => {
      if (this.screen !== 'playing') return;
      if (this.scoreYou >= this.targetWins || this.scoreEnemy >= this.targetWins) return;
      if (typeof msg.roundNum === 'number') this.roundNum = msg.roundNum;
      this._beginRound();
    });
  }

  startMatch() {
    this.scoreYou = 0;
    this.scoreEnemy = 0;
    this.roundNum = 1;
    this.stats = { kills: 0, deaths: 0, headshots: 0, shotsFired: 0, shotsHit: 0, damageDealt: 0 };
    this.player.setLoadout(this.selectedWeapon);
    this.ai.setDifficulty(this.difficulty);

    this.screen = 'playing';
    this.hud.setScreen('playing');
    this.touchControls.setPlaying(true);
    this._requestPointerLockSafe();
    this._beginRound();
    if (this.mode === 'lan') {
      this.lan.send({ type: 'player_ready', weaponId: this.selectedWeapon, mapId: this.selectedMap });
    }
  }

  _beginRound() {
    this.fx.clearDynamicRoundObjects();
    this.overtimeActive = false;
    this.overtimePlayerHold = 0;
    this.overtimeEnemyHold = 0;
    this.roundTimer = this.mode === 'practice' ? 999 : 90;
    this.uavSweepTimer = 4.0;
    this.roundPhase = 'ACTIVE';
    this.hud.showRoundBanner(false);

    const isLanBravo = this.mode === 'lan' && this.lan.role === 'bravo';
    const swapSides = this.roundNum % 2 === 0;
    const playerAtBravo = isLanBravo !== swapSides;

    if (playerAtBravo) {
      this.player.resetForRound(this.mapWorld.spawns.bravo, 0);
    } else {
      this.player.resetForRound(this.mapWorld.spawns.alpha, Math.PI);
    }

    if (this.mode === 'ai') {
      this.ai.rig.root.visible = true;
      this.remoteRig.root.visible = false;
      const aiWeapon = ['m4a1', 'mp5sd', 'mk14'][(this.roundNum - 1) % 3];
      if (playerAtBravo) {
        this.ai.resetForRound(this.mapWorld.spawns.alpha, Math.PI, aiWeapon);
      } else {
        this.ai.resetForRound(this.mapWorld.spawns.bravo, 0, aiWeapon);
      }
      this.hud.triggerEnemyPing(this.ai.pos);
    } else if (this.mode === 'lan') {
      this.ai.rig.root.visible = false;
      this.remoteRig.root.visible = true;
      this.remoteRig.resetPose();
      this.remoteState.alive = true;
      // Place remote rig at opposite spawn immediately until live state packets arrive
      const oppSpawn = playerAtBravo ? this.mapWorld.spawns.alpha : this.mapWorld.spawns.bravo;
      const oppYaw = playerAtBravo ? Math.PI : 0;
      this.remoteState.pos.copy(oppSpawn);
      this.remoteState.targetPos.copy(oppSpawn);
      this.remoteState.yaw = oppYaw;
      this.remoteRig.root.position.copy(oppSpawn);
      this.remoteRig.root.rotation.y = oppYaw;
    } else {
      // Practice range: spawn stationary tactical dummy in courtyard for target testing
      this.ai.rig.root.visible = true;
      this.remoteRig.root.visible = false;
      this.ai.resetForRound(new THREE.Vector3(0, 0.34, 0), Math.PI, 'm4a1');
    }
  }

  _endRound(playerWon, reason) {
    if (this.roundPhase !== 'ACTIVE') return;
    this.roundPhase = 'ROUND_END';
    if (playerWon) this.scoreYou++;
    else this.scoreEnemy++;

    this.audio.playRoundStinger(playerWon);
    this.hud.showRoundBanner(
      true,
      playerWon ? 'ROUND WON' : 'ROUND LOST',
      reason,
      playerWon ? '#3ee8ff' : '#e83e35'
    );
    this.roundBannerTimer = 2.6;
  }

  _getEnemyHitboxes() {
    if (this.mode === 'lan') return this.remoteState.alive ? this.remoteRig.hitboxes : [];
    return this.ai.alive ? this.ai.rig.hitboxes : [];
  }

  _handlePlayerShot({ weapon, origin, dir, muzzleWorld }) {
    this.stats.shotsFired++;
    if (this.mode === 'ai') {
      this.ai.notifyPlayerNoise(this.player.pos, weapon.suppressed);
    }

    this.raycaster.set(origin, dir);
    this.raycaster.far = 140;

    // Intersect both world architecture/barricades and enemy hitbox meshes (fps-shooter: single ray, nearest hit wins!)
    const targets = this.mapWorld.shootables.concat(this._getEnemyHitboxes());
    const hits = this.raycaster.intersectObjects(targets, false);

    let endPoint = origin.clone().addScaledVector(dir, 90);
    if (hits.length > 0) {
      const hit = hits[0];
      endPoint = hit.point;
      const obj = hit.object;

      if (obj.userData.hitboxZone) {
        const zone = obj.userData.hitboxZone;
        const dmg = computeShotDamage(weapon, hit.distance, zone);
        const isHead = zone === 'head';
        this.stats.shotsHit++;
        this.stats.damageDealt += dmg;
        this.fx.spawnImpact(hit.point, hit.face?.normal || new THREE.Vector3(0, 1, 0), 'flesh');

        if (this.mode === 'lan') {
          this.hud.triggerHitmarker(isHead);
          this.audio.playHitmarker(isHead, false);
          this.lan.send({ type: 'damage', amount: dmg, headshot: isHead, weaponId: weapon.id });
        } else {
          const killed = this.ai.takeDamage(dmg, this.player.pos);
          this.hud.triggerHitmarker(isHead);
          this.audio.playHitmarker(isHead, killed);
          if (killed) {
            if (this.mode === 'practice') {
              this.hud.addKillfeed('YOU', weapon.name, 'TARGET', isHead);
              setTimeout(() => {
                if (this.mode === 'practice' && this.screen === 'playing') {
                  this.ai.resetForRound(new THREE.Vector3((Math.random() - 0.5) * 14, 0, (Math.random() - 0.5) * 14), 0);
                }
              }, 1400);
            } else {
              this.stats.kills++;
              if (isHead) this.stats.headshots++;
              this.hud.addKillfeed('YOU', weapon.name, 'GHOST-1', isHead);
              this._endRound(true, isHead ? 'HEADSHOT ELIMINATION' : 'HOSTILE ELIMINATED');
            }
          }
        }
      } else {
        // World geometry or deployable barricade
        const norm = hit.face ? hit.face.normal.clone().transformDirection(obj.matrixWorld) : new THREE.Vector3(0, 1, 0);
        this.fx.spawnImpact(hit.point, norm, obj.userData.surfaceType || 'concrete');
        if (obj.userData.barricade) {
          this.fx.damageBarricade(obj.userData.barricade, weapon.damage);
        }
      }
    }

    this.fx.spawnTracer(muzzleWorld, endPoint, weapon.suppressed ? 0x9de8ff : 0xffe29a);
    if (this.mode === 'lan') {
      this.lan.send({
        type: 'shot',
        weaponId: weapon.id,
        mx: muzzleWorld.x,
        my: muzzleWorld.y,
        mz: muzzleWorld.z,
        hx: endPoint.x,
        hy: endPoint.y,
        hz: endPoint.z,
      });
    }
  }

  _handleAIShot({ weapon, origin, dir, muzzleWorld }) {
    if (!weapon.suppressed) {
      this.hud.triggerEnemyPing(this.ai.pos);
    }

    this.raycaster.set(origin, dir);
    this.raycaster.far = 120;

    // Test against world shootables first; also compare ray distance to player capsule!
    const hits = this.raycaster.intersectObjects(this.mapWorld.shootables, false);
    const worldDist = hits.length > 0 ? hits[0].distance : 120;

    // Analytical ray-vs-player-cylinder hit test
    const playerCenter = new THREE.Vector3(
      this.player.pos.x,
      this.player.pos.y + (this.player.crouching ? 0.55 : 0.9),
      this.player.pos.z
    );
    const toP = new THREE.Vector3().subVectors(playerCenter, origin);
    const proj = toP.dot(dir);
    let hitPlayer = false;
    let playerHitDist = Infinity;
    if (proj > 0 && proj < worldDist) {
      const closest = origin.clone().addScaledVector(dir, proj);
      const radial = Math.hypot(closest.x - this.player.pos.x, closest.z - this.player.pos.z);
      const topY = this.player.pos.y + (this.player.crouching ? 1.1 : 1.75);
      if (radial <= 0.42 && closest.y >= this.player.pos.y && closest.y <= topY) {
        hitPlayer = true;
        playerHitDist = proj;
      }
    }

    let endPoint;
    if (hitPlayer && this.player.alive) {
      endPoint = origin.clone().addScaledVector(dir, playerHitDist);
      const isHead = endPoint.y > this.player.pos.y + (this.player.crouching ? 0.88 : 1.44);
      const aiDmgMult = { recruit: 0.45, hardened: 0.58, veteran: 0.72 }[this.difficulty] ?? 0.58;
      const dmg = computeShotDamage(weapon, playerHitDist, isHead ? 'head' : 'body') * aiDmgMult;
      this.hud.triggerDamageArc(this.ai.pos);
      const died = this.player.takeDamage(dmg);
      if (died) {
        this.stats.deaths++;
        this.hud.addKillfeed('GHOST-1', weapon.name, 'YOU', isHead);
        this._endRound(false, isHead ? 'HEADSHOT BY GHOST-1' : 'ELIMINATED BY GHOST-1');
      }
    } else if (hits.length > 0) {
      endPoint = hits[0].point;
      const obj = hits[0].object;
      const norm = hits[0].face ? hits[0].face.normal.clone().transformDirection(obj.matrixWorld) : new THREE.Vector3(0, 1, 0);
      this.fx.spawnImpact(endPoint, norm, obj.userData.surfaceType || 'concrete');
      if (obj.userData.barricade) {
        this.fx.damageBarricade(obj.userData.barricade, weapon.damage * 0.8);
      }
    } else {
      endPoint = origin.clone().addScaledVector(dir, 80);
    }

    this.fx.spawnTracer(muzzleWorld, endPoint, 0xffaa66);
  }

  _handlePlayerMelee() {
    if (this.mode === 'lan') {
      if (!this.remoteState.alive) return;
      const dist = this.player.pos.distanceTo(this.remoteState.pos);
      if (dist < 2.35) {
        const fwd = new THREE.Vector3(-Math.sin(this.player.yaw), 0, -Math.cos(this.player.yaw));
        const toEnemy = new THREE.Vector3().subVectors(this.remoteState.pos, this.player.pos).setY(0).normalize();
        if (fwd.dot(toEnemy) > 0.45) {
          this.hud.triggerHitmarker(false);
          this.audio.playHitmarker(false, false);
          this.lan.send({ type: 'damage', amount: 75, headshot: false, weaponId: 'COMBAT KNIFE' });
        }
      }
      return;
    }
    if (this.mode !== 'ai' || !this.ai.alive) return;
    const dist = this.player.pos.distanceTo(this.ai.pos);
    if (dist < 2.35) {
      const fwd = new THREE.Vector3(-Math.sin(this.player.yaw), 0, -Math.cos(this.player.yaw));
      const toEnemy = new THREE.Vector3().subVectors(this.ai.pos, this.player.pos).setY(0).normalize();
      if (fwd.dot(toEnemy) > 0.45) {
        const killed = this.ai.takeDamage(75, this.player.pos);
        this.hud.triggerHitmarker(false);
        this.audio.playHitmarker(false, killed);
        this.fx.spawnImpact(this.ai.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), new THREE.Vector3(0, 1, 0), 'flesh');
        if (killed && this.mode === 'ai') {
          this.stats.kills++;
          this.hud.addKillfeed('YOU', 'COMBAT KNIFE', 'GHOST-1', false);
          this._endRound(true, 'TACTICAL MELEE TAKEDOWN');
        }
      }
    }
  }

  _handleThrow(ownerId, kind, pos, vel, fromRemote = false) {
    if (this.mode === 'lan' && !fromRemote && ownerId === 'player') {
      this.lan.send({ type: 'throw', kind, x: pos.x, y: pos.y, z: pos.z, vx: vel.x, vy: vel.y, vz: vel.z });
    }
    this.fx.spawnGrenade({
      kind,
      position: pos,
      velocity: vel,
      ownerId,
      fuse: kind === 'frag' ? 1.85 : 1.35,
      onDetonate: (g) => {
        const dPlayer = g.pos.distanceTo(this.player.pos);
        this.audio.playExplosion(dPlayer, kind === 'flash');
        this.player.addTrauma(Math.max(0, 0.85 - dPlayer * 0.07));

        if (kind === 'frag') {
          // Frag damage with radial falloff
          if (dPlayer < 6.5 && this.player.alive) {
            const dmg = Math.max(12, 115 * (1 - dPlayer / 6.5));
            this.hud.triggerDamageArc(g.pos);
            if (this.player.takeDamage(dmg)) {
              this.stats.deaths++;
              if (this.mode === 'lan') {
                this.lan.send({ type: 'eliminated', weaponId: 'M67 FRAG', headshot: false });
              }
              this._endRound(false, 'KILLED BY FRAG GRENADE');
            }
          }
          if (this.mode === 'ai' && this.ai.alive) {
            const dAI = g.pos.distanceTo(this.ai.pos);
            if (dAI < 6.8) {
              const dmg = Math.max(18, 120 * (1 - dAI / 6.8));
              this.stats.damageDealt += dmg;
              this.hud.triggerHitmarker(false);
              if (this.ai.takeDamage(dmg, g.pos)) {
                this.stats.kills++;
                this.hud.addKillfeed(ownerId === 'player' ? 'YOU' : 'GHOST-1', 'M67 FRAG', 'GHOST-1', false);
                this._endRound(true, 'FRAG GRENADE ELIMINATION');
              }
            }
          }
        } else {
          // Flashbang blind/stun
          if (dPlayer < 12) {
            this.player.applyFlash(Math.max(0.25, 1.0 - dPlayer / 13));
          }
          if (this.mode === 'ai' && this.ai.alive) {
            const dAI = g.pos.distanceTo(this.ai.pos);
            if (dAI < 13) {
              this.ai.applyStun(2.6);
              this.hud.triggerHitmarker(false);
            }
          }
        }
      },
    });
  }

  _handleDeployBarricade(ownerId, placement) {
    this.fx.spawnBarricade(placement.x, placement.y, placement.z, placement.yaw, ownerId);
    if (this.mode === 'lan' && ownerId === 'player') {
      this.lan.send({ type: 'barricade', x: placement.x, y: placement.y, z: placement.z, yaw: placement.yaw });
    }
  }

  _tick() {
    this.timer.update();
    const dt = Math.min(Math.max(this.timer.getDelta(), 0), 0.1);
    const now = this.timer.getElapsed();

    this.mapWorld.update(now, dt, this.overtimeActive);
    this.fx.update(dt, now);

    if (this.screen === 'lobby' || this.screen === 'debrief') {
      // Dramatic sweeping cinematic camera over Sector-7 Compound
      const angle = now * 0.16;
      this.camera.position.set(Math.sin(angle) * 20, 9.5 + Math.sin(now * 0.4) * 1.2, Math.cos(angle) * 23);
      this.camera.lookAt(0, 1.8, 0);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    const allowControl = this.screen === 'playing' && this.roundPhase === 'ACTIVE';
    this.player.update(dt, now, allowControl);

    // Periodic UAV radar sweep every 5.5s
    if (this.roundPhase === 'ACTIVE') {
      this.uavSweepTimer -= dt;
      if (this.uavSweepTimer <= 0) {
        this.uavSweepTimer = 5.5;
        if (this.mode === 'ai' && this.ai.alive) {
          this.hud.triggerEnemyPing(this.ai.pos);
        } else if (this.mode === 'lan' && this.remoteState.alive) {
          this.hud.triggerEnemyPing(this.remoteState.pos);
        }
      }
    }

    // Update opponent
    let enemyPos = null;
    if (this.mode === 'ai') {
      if (this.roundPhase === 'ACTIVE') {
        this.ai.update(dt, now, this.player.pos, this.player.alive, this.player.crouching, this.overtimeActive);
      } else if (!this.ai.alive) {
        this.ai.rig.update(dt, { alive: false });
      }
      enemyPos = this.ai.pos;
    } else if (this.mode === 'practice') {
      // Stationary target in practice mode
      this.ai.rig.root.position.copy(this.ai.pos);
      this.ai.rig.update(dt, { alive: this.ai.alive, speed: 0 });
      enemyPos = this.ai.pos;
    } else if (this.mode === 'lan') {
      this.remoteState.pos.lerp(this.remoteState.targetPos, Math.min(1, dt * 15));
      this.remoteRig.root.position.copy(this.remoteState.pos);
      this.remoteRig.root.rotation.y = this.remoteState.yaw;
      this.remoteRig.update(dt, {
        alive: this.remoteState.alive,
        isCrouching: this.remoteState.crouching,
        aimPitch: this.remoteState.pitch,
        speed: this.remoteState.pos.distanceTo(this.remoteState.targetPos) * 10,
      });
      enemyPos = this.remoteState.pos;

      this.lanNetTick -= dt;
      if (this.lanNetTick <= 0) {
        this.lanNetTick = 0.05;
        this.lan.send({
          type: 'state',
          roundNum: this.roundNum,
          x: this.player.pos.x,
          y: this.player.pos.y,
          z: this.player.pos.z,
          yaw: this.player.yaw,
          pitch: this.player.pitch,
          crouching: this.player.crouching,
          alive: this.player.alive,
        });
      }
    }

    // Round timer & Overtime Capture Flag logic (CoD Gunfight style)
    if (this.roundPhase === 'ACTIVE' && this.mode !== 'practice') {
      this.roundTimer -= dt;
      if (this.roundTimer <= 18 && !this.overtimeActive) {
        this.overtimeActive = true;
      }
      if (this.overtimeActive) {
        const oz = this.mapWorld.overtimeZone;
        const pIn = Math.hypot(this.player.pos.x - oz.x, this.player.pos.z - oz.z) <= oz.radius && this.player.alive;
        if (pIn) {
          this.overtimePlayerHold += dt;
          if (this.overtimePlayerHold >= 3.0) {
            if (this.mode === 'lan') this.lan.send({ type: 'overtime_win' });
            this._endRound(true, 'OVERTIME FLAG CAPTURED');
          }
        } else {
          this.overtimePlayerHold = Math.max(0, this.overtimePlayerHold - dt * 0.5);
        }

        if (this.mode === 'ai' && this.ai.alive) {
          const aIn = Math.hypot(this.ai.pos.x - oz.x, this.ai.pos.z - oz.z) <= oz.radius;
          if (aIn && !pIn) {
            this.overtimeEnemyHold += dt;
            if (this.overtimeEnemyHold >= 3.0) {
              this._endRound(false, 'GHOST-1 CAPTURED OVERTIME FLAG');
            }
          }
        }
      }
      if (this.roundTimer <= 0) {
        // Tiebreak by remaining HP
        const enemyHp = this.mode === 'ai' ? this.ai.hp : 100;
        const won = this.player.hp >= enemyHp;
        if (this.mode === 'lan' && this.lan.role === 'alpha') {
          this.lan.send({ type: 'round_timeout' });
        }
        this._endRound(won, 'TIME EXPIRED // HEALTH TIEBREAKER');
      }
    } else if (this.roundPhase === 'ROUND_END') {
      this.roundBannerTimer -= dt;
      if (this.roundBannerTimer <= 0) {
        this.hud.showRoundBanner(false);
        if (this.scoreYou >= this.targetWins || this.scoreEnemy >= this.targetWins) {
          this.roundPhase = 'MATCH_END';
          this.screen = 'debrief';
          this.touchControls.setPlaying(false);
          document.exitPointerLock?.();
          this.hud.setScreen('debrief');
          this.hud.updateDebrief({
            won: this.scoreYou >= this.targetWins,
            scoreYou: this.scoreYou,
            scoreEnemy: this.scoreEnemy,
            stats: this.stats,
          });
        } else if (this.mode !== 'lan') {
          this.roundNum++;
          this._beginRound();
        } else if (this.roundBannerTimer <= -1.8) {
          // Safety fallback if server round_reset was missed (e.g. opponent left): revive cleanly
          this.roundNum++;
          this._beginRound();
        }
      }
    }

    // Update HUD
    this.hud.updateScoreboard({
      scoreYou: this.scoreYou,
      scoreEnemy: this.scoreEnemy,
      targetWins: this.targetWins,
      roundNum: this.roundNum,
      timeRemaining: this.roundTimer,
      overtimeActive: this.overtimeActive,
      enemyLabel: this.mode === 'lan' ? 'RIVAL-2' : this.mode === 'practice' ? 'TARGET' : 'GHOST-1',
      isPractice: this.mode === 'practice',
    });
    this.hud.updateFrame(dt, this.player, enemyPos, this.overtimeActive, this.mapWorld.radarFeatures);
    this.touchControls.updateHUD(this.player);

    this.renderer.render(this.scene, this.camera);
  }

  _exposeDebugHooks() {
    Object.assign(window, {
      renderer: this.renderer,
      scene: this.scene,
      game: this,
      render_game_to_text: () =>
        JSON.stringify({
          screen: this.screen,
          mode: this.mode,
          phase: this.roundPhase,
          round: this.roundNum,
          scoreYou: this.scoreYou,
          scoreEnemy: this.scoreEnemy,
          weapon: this.player.getActiveSlotData().id,
          mag: this.player.getActiveSlotData().mag,
          hp: Math.round(this.player.hp),
          armor: Math.round(this.player.armor),
          enemyHp: Math.round(this.ai.hp),
          barricades: this.fx.barricades.length,
          pos: {
            x: Math.round(this.player.pos.x * 100) / 100,
            y: Math.round(this.player.pos.y * 100) / 100,
            z: Math.round(this.player.pos.z * 100) / 100,
          },
          ads: Math.round(this.player.adsAmount * 100) / 100,
        }),
    });
  }
}

new IronfrontGame();
