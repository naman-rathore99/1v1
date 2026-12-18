import {
  DEFAULT_TOUCH_LAYOUT,
  LEFTY_TOUCH_LAYOUT,
  isTouchDevice,
  saveControlsConfig,
} from '../core/controlsConfig.js';

/**
 * Multi-Touch Virtual Controls + Live Drag-and-Drop HUD Customizer for phones & tablets.
 * Supports:
 * - Analog left thumbstick with sprint-push zone & radial deadzone
 * - Multi-touch right-screen camera look + "drag while firing" aim tracking
 * - Toggle or Hold ADS, Slide/Crouch, Jump/Mantle, Reload, Swap, Melee, Gadgets, Cover
 * - Contextual Armory Rack quick-tap bar + top-right Pause button
 * - Interactive layout editor to drag/reposition and resize every touch button
 */
export class TouchControls {
  constructor({ controls, player, onPause, onArmoryAction }) {
    this.controls = controls;
    this.player = player;
    this.onPause = onPause;
    this.onArmoryAction = onArmoryAction;

    this.root = document.getElementById('touch-controls');
    this.lookSurface = document.getElementById('tc-look-surface');
    this.movePad = document.getElementById('tc-move');
    this.moveNub = document.getElementById('tc-move-nub');
    this.armoryBar = document.getElementById('tc-armory-bar');
    this.customizerBar = document.getElementById('tc-customizer-bar');

    this.buttons = {
      movePad: this.movePad,
      fireBtn: document.getElementById('tc-fire'),
      adsBtn: document.getElementById('tc-ads'),
      jumpBtn: document.getElementById('tc-jump'),
      crouchBtn: document.getElementById('tc-crouch'),
      reloadBtn: document.getElementById('tc-reload'),
      swapBtn: document.getElementById('tc-swap'),
      meleeBtn: document.getElementById('tc-melee'),
      fragBtn: document.getElementById('tc-frag'),
      flashBtn: document.getElementById('tc-flash'),
      coverBtn: document.getElementById('tc-cover'),
    };

    this.pauseBtn = document.getElementById('tc-pause');
    this.customizeMode = false;
    this.screenPlaying = false;

    this.movePointerId = null;
    this.moveOrigin = { x: 0, y: 0 };
    this.lookPointerId = null;
    this.lookLast = { x: 0, y: 0 };
    this.firePointerId = null;
    this.fireLast = { x: 0, y: 0 };
    this.dragTargetKey = null;
    this.dragPointerId = null;

    this._bindEvents();
    this.applyLayout();
    this.syncVisibility();
  }

  isActive() {
    if (this.controls.controlMode === 'touch') return true;
    if (this.controls.controlMode === 'pc') return false;
    return isTouchDevice();
  }

  setPlaying(playing) {
    this.screenPlaying = playing;
    if (!playing && !this.customizeMode) {
      this._releaseInputs();
    }
    this.syncVisibility();
  }

  setCustomizeMode(active, onExit) {
    this.customizeMode = active;
    this.onCustomizeExit = onExit || null;
    this._releaseInputs();
    this.root.classList.toggle('customizing', active);
    this.customizerBar.classList.toggle('hidden', !active);
    this.syncVisibility();
  }

  syncVisibility() {
    const show = this.customizeMode || (this.screenPlaying && this.isActive());
    this.root.classList.toggle('hidden', !show);
    if (show && document.pointerLockElement) {
      document.exitPointerLock?.();
    }
  }

  applyLayout() {
    const scale = this.controls.touchScale || 1.0;
    this.root.style.setProperty('--tc-scale', String(scale));
    for (const [key, el] of Object.entries(this.buttons)) {
      const pos = this.controls.touchLayout[key] || DEFAULT_TOUCH_LAYOUT[key];
      if (!el || !pos) continue;
      el.style.left = `${pos.x}%`;
      el.style.top = `${pos.y}%`;
    }
  }

  updateHUD(player) {
    if (!this.isActive() && !this.customizeMode) return;
    if (this.buttons.adsBtn) {
      this.buttons.adsBtn.classList.toggle('active', Boolean(player.touchAds));
    }
    if (this.buttons.crouchBtn) {
      this.buttons.crouchBtn.classList.toggle('active', Boolean(player.crouching));
    }
    if (this.buttons.coverBtn) {
      this.buttons.coverBtn.classList.toggle('active', Boolean(player.barricadeMode));
    }
    if (this.armoryBar) {
      this.armoryBar.classList.toggle('hidden', !player.nearbyArmory || this.customizeMode);
    }
  }

  _releaseInputs() {
    this.movePointerId = null;
    this.lookPointerId = null;
    this.firePointerId = null;
    this.dragTargetKey = null;
    this.dragPointerId = null;
    this.player.setTouchMove(0, 0, false);
    this.player.touchFire = false;
    this.player.touchAds = false;
    if (this.moveNub) this.moveNub.style.transform = 'translate(-50%, -50%)';
    this.movePad?.classList.remove('sprinting');
  }

  _captureSafe(el, pointerId) {
    try {
      el?.setPointerCapture?.(pointerId);
    } catch {
      // Synthetic PointerEvents in automated tests or cancelled OS touches have no native capture ID
    }
  }

  _bindEvents() {
    window.addEventListener(
      'touchstart',
      () => {
        if (this.controls.controlMode === 'auto') this.syncVisibility();
      },
      { passive: true }
    );

    // Pause & Armory quick-tap bars
    this.pauseBtn?.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (this.customizeMode) return;
      this.onPause?.();
    });

    this.armoryBar?.querySelectorAll('[data-armory]').forEach((btn) => {
      btn.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        this.onArmoryAction?.(btn.dataset.armory);
      });
    });

    // Customizer bar actions
    document.getElementById('tc-preset-right')?.addEventListener('click', () => {
      this.controls.touchLayout = structuredClone(DEFAULT_TOUCH_LAYOUT);
      saveControlsConfig(this.controls);
      this.applyLayout();
    });
    document.getElementById('tc-preset-left')?.addEventListener('click', () => {
      this.controls.touchLayout = structuredClone(LEFTY_TOUCH_LAYOUT);
      saveControlsConfig(this.controls);
      this.applyLayout();
    });
    document.getElementById('tc-reset-layout')?.addEventListener('click', () => {
      this.controls.touchLayout = structuredClone(DEFAULT_TOUCH_LAYOUT);
      this.controls.touchScale = 1.0;
      const scaleInput = document.getElementById('tc-scale-slider');
      if (scaleInput) scaleInput.value = '1.0';
      saveControlsConfig(this.controls);
      this.applyLayout();
    });
    document.getElementById('tc-scale-slider')?.addEventListener('input', (e) => {
      this.controls.touchScale = Number(e.target.value);
      saveControlsConfig(this.controls);
      this.applyLayout();
    });
    document.getElementById('tc-save-layout')?.addEventListener('click', () => {
      saveControlsConfig(this.controls);
      this.setCustomizeMode(false);
      this.onCustomizeExit?.();
    });

    // Drag handlers for HUD customizer OR gameplay actions
    for (const [key, el] of Object.entries(this.buttons)) {
      if (!el) continue;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.customizeMode) {
          this.dragTargetKey = key;
          this.dragPointerId = e.pointerId;
          this._captureSafe(el, e.pointerId);
          return;
        }
        this._handleButtonDown(key, e);
      });

      el.addEventListener('pointermove', (e) => {
        if (this.customizeMode && this.dragTargetKey === key && this.dragPointerId === e.pointerId) {
          const xPct = Math.max(6, Math.min(94, (e.clientX / window.innerWidth) * 100));
          const yPct = Math.max(14, Math.min(92, (e.clientY / window.innerHeight) * 100));
          this.controls.touchLayout[key] = { x: Math.round(xPct * 10) / 10, y: Math.round(yPct * 10) / 10 };
          el.style.left = `${xPct}%`;
          el.style.top = `${yPct}%`;
          return;
        }
        if (key === 'movePad' && this.movePointerId === e.pointerId) {
          this._updateJoystick(e.clientX, e.clientY);
        } else if (key === 'fireBtn' && this.firePointerId === e.pointerId) {
          this._applyLook(e.clientX - this.fireLast.x, e.clientY - this.fireLast.y);
          this.fireLast = { x: e.clientX, y: e.clientY };
        }
      });

      const endButton = (e) => {
        if (this.customizeMode && this.dragTargetKey === key && this.dragPointerId === e.pointerId) {
          saveControlsConfig(this.controls);
          this.dragTargetKey = null;
          this.dragPointerId = null;
          return;
        }
        if (key === 'movePad' && this.movePointerId === e.pointerId) {
          this.movePointerId = null;
          this.player.setTouchMove(0, 0, false);
          this.movePad.classList.remove('sprinting');
          if (this.moveNub) this.moveNub.style.transform = 'translate(-50%, -50%)';
        } else if (key === 'fireBtn' && this.firePointerId === e.pointerId) {
          this.firePointerId = null;
          this.player.touchFire = false;
          this.player.semiTriggerConsumed = false;
        } else if (key === 'adsBtn' && !this.controls.touchAdsToggle) {
          this.player.touchAds = false;
        }
      };
      el.addEventListener('pointerup', endButton);
      el.addEventListener('pointercancel', endButton);
    }

    // Free-area camera look surface (supports dragging anywhere not covered by buttons)
    this.lookSurface.addEventListener('pointerdown', (e) => {
      if (this.customizeMode || !this.isActive() || !this.screenPlaying) return;
      if (this.lookPointerId !== null) return;
      this.lookPointerId = e.pointerId;
      this.lookLast = { x: e.clientX, y: e.clientY };
      this.lookSurface.setPointerCapture && this._captureSafe(this.lookSurface, e.pointerId);
      this.player.audio.unlock();
    });
    this.lookSurface.addEventListener('pointermove', (e) => {
      if (this.lookPointerId !== e.pointerId) return;
      const dx = e.clientX - this.lookLast.x;
      const dy = e.clientY - this.lookLast.y;
      this.lookLast = { x: e.clientX, y: e.clientY };
      this._applyLook(dx, dy);
    });
    const endLook = (e) => {
      if (this.lookPointerId === e.pointerId) {
        this.lookPointerId = null;
      }
    };
    this.lookSurface.addEventListener('pointerup', endLook);
    this.lookSurface.addEventListener('pointercancel', endLook);
  }

  _handleButtonDown(key, e) {
    this.player.audio.unlock();
    if (!this.player.canControl || !this.player.alive) return;

    if (key === 'movePad') {
      this.movePointerId = e.pointerId;
      const rect = this.movePad.getBoundingClientRect();
      this.moveOrigin = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      this._captureSafe(this.movePad, e.pointerId);
      this._updateJoystick(e.clientX, e.clientY);
      return;
    }

    if (key === 'fireBtn') {
      if (this.player.barricadeMode) {
        this.player.triggerBarricadeConfirm();
        return;
      }
      this.firePointerId = e.pointerId;
      this.fireLast = { x: e.clientX, y: e.clientY };
      this.player.touchFire = true;
      this.player.semiTriggerConsumed = false;
      this._captureSafe(this.buttons.fireBtn, e.pointerId);
      return;
    }

    if (key === 'adsBtn') {
      if (this.player.barricadeMode) {
        this.player.barricadeMode = false;
        return;
      }
      this.player.touchAds = this.controls.touchAdsToggle ? !this.player.touchAds : true;
      return;
    }

    if (key === 'jumpBtn') this.player.triggerJumpOrMantle();
    else if (key === 'crouchBtn') this.player.triggerCrouchOrSlide();
    else if (key === 'reloadBtn') this.player.startReload();
    else if (key === 'swapBtn') this.player.switchSlot(this.player.activeSlot === 'primary' ? 'secondary' : 'primary');
    else if (key === 'meleeBtn') this.player.triggerMelee();
    else if (key === 'fragBtn') this.player.throwEquipment('frag');
    else if (key === 'flashBtn') this.player.throwEquipment('flash');
    else if (key === 'coverBtn') this.player.toggleBarricadeMode();
  }

  _updateJoystick(clientX, clientY) {
    const maxR = 46 * (this.controls.touchScale || 1.0);
    let dx = clientX - this.moveOrigin.x;
    let dy = clientY - this.moveOrigin.y;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    if (this.moveNub) {
      this.moveNub.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    }

    const nx = dx / maxR;
    const ny = -dy / maxR; // up is positive forward
    const mag = Math.hypot(nx, ny);
    const dead = 0.14;
    if (mag <= dead) {
      this.player.setTouchMove(0, 0, false);
      this.movePad.classList.remove('sprinting');
      return;
    }
    const scaled = Math.min(1, (mag - dead) / (1 - dead));
    const vx = (nx / mag) * scaled;
    const vy = (ny / mag) * scaled;
    const sprint = Boolean(this.controls.autoSprintPush && vy > 0.78);
    this.movePad.classList.toggle('sprinting', sprint);
    this.player.setTouchMove(vx, vy, sprint);
  }

  _applyLook(dx, dy) {
    const touchMult = 0.0044 * (this.controls.touchSens || 1.0);
    this.player.addLookDelta(dx, dy, touchMult);
  }
}
