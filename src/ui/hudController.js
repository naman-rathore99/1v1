import { WEAPONS } from '../core/weaponData.js';
import { formatKeyCode } from '../core/controlsConfig.js';

/**
 * Manages the CoD tactical HUD, canvas UAV mini-radar, compass strip,
 * hitmarkers, directional damage arcs, killfeed, and menu state.
 */
export class HUDController {
  constructor() {
    this.el = {
      hud: document.getElementById('hud'),
      lobby: document.getElementById('lobby-overlay'),
      pause: document.getElementById('pause-overlay'),
      settings: document.getElementById('settings-overlay'),
      debrief: document.getElementById('debrief-overlay'),
      roundBanner: document.getElementById('round-banner'),
      roundBannerTitle: document.getElementById('round-banner-title'),
      roundBannerSub: document.getElementById('round-banner-sub'),

      radarCanvas: document.getElementById('radar-canvas'),
      radarLabel: document.querySelector('.radar-label'),
      compassTrack: document.getElementById('compass-track'),
      pipsYou: document.getElementById('pips-you'),
      pipsEnemy: document.getElementById('pips-enemy'),
      scoreYou: document.getElementById('score-you'),
      scoreEnemy: document.getElementById('score-enemy'),
      enemyName: document.getElementById('enemy-name'),
      roundLabel: document.getElementById('round-label'),
      roundTimer: document.getElementById('round-timer'),
      overtimeBanner: document.getElementById('overtime-banner'),
      killfeed: document.getElementById('killfeed'),

      crosshair: document.getElementById('crosshair'),
      chLines: document.querySelectorAll('#crosshair .ch-line'),
      hitmarker: document.getElementById('hitmarker'),
      dmgArc: document.getElementById('dmg-arc'),
      dmgVignette: document.getElementById('damage-vignette'),
      flashOverlay: document.getElementById('flash-overlay'),
      scopeVignette: document.getElementById('scope-vignette'),
      reloadWrap: document.getElementById('reload-bar-wrap'),
      reloadFill: document.getElementById('reload-fill'),
      actionHint: document.getElementById('action-hint'),

      hpValue: document.getElementById('hp-value'),
      hpBarFill: document.getElementById('hp-bar-fill'),
      armorValue: document.getElementById('armor-value'),
      armorBarFill: document.getElementById('armor-bar-fill'),
      stanceTag: document.getElementById('stance-tag'),

      weaponName: document.getElementById('weapon-name'),
      weaponMode: document.getElementById('weapon-mode'),
      ammoMag: document.getElementById('ammo-mag'),
      ammoRes: document.getElementById('ammo-res'),
      fragChip: document.getElementById('gadget-frag'),
      fragCount: document.getElementById('frag-count'),
      flashChip: document.getElementById('gadget-flash'),
      flashCount: document.getElementById('flash-count'),
      barricadeChip: document.getElementById('gadget-barricade'),
      barricadeCd: document.getElementById('barricade-cd'),
      meleeChip: document.getElementById('gadget-melee'),
      controlsMiniHint: document.getElementById('controls-mini-hint'),

      debriefTitle: document.getElementById('debrief-title'),
      debriefSub: document.getElementById('debrief-sub'),
      statKills: document.getElementById('stat-kills'),
      statDeaths: document.getElementById('stat-deaths'),
      statHs: document.getElementById('stat-hs'),
      statAcc: document.getElementById('stat-acc'),
      statDmg: document.getElementById('stat-dmg'),
    };

    this.radarCtx = this.el.radarCanvas.getContext('2d');
    this.hitmarkerTimer = 0;
    this.dmgArcTimer = 0;
    this.dmgSourceWorld = null;
    this.enemyPingPos = null;
    this.enemyPingTimer = 0;
    this.reduceFlashes = false;
    this._buildCompassStrip();
  }

  _buildCompassStrip() {
    const labels = [
      'N', '015', '030', 'NE', '060', '075', 'E', '105', '120', 'SE', '150', '165',
      'S', '195', '210', 'SW', '240', '255', 'W', '285', '300', 'NW', '330', '345',
    ];
    // Repeat twice for seamless wrap
    const all = labels.concat(labels, labels);
    this.el.compassTrack.textContent = all.join('  ·  ');
  }

  setScreen(screen) {
    // screen: 'lobby' | 'playing' | 'paused' | 'debrief'
    this.el.lobby.classList.toggle('hidden', screen !== 'lobby');
    this.el.hud.classList.toggle('hidden', screen !== 'playing' && screen !== 'paused');
    this.el.pause.classList.toggle('hidden', screen !== 'paused');
    this.el.debrief.classList.toggle('hidden', screen !== 'debrief');
  }

  showSettings(show) {
    this.el.settings.classList.toggle('hidden', !show);
  }

  refreshControlLabels(controls) {
    const kb = controls.keybinds;
    const setChip = (chip, key, tailHtml) => {
      if (!chip) return;
      const b = chip.querySelector('b');
      if (b) b.textContent = `[${formatKeyCode(key)}]`;
      if (tailHtml !== undefined) {
        // Leave span counts intact; b text update is clean and non-destructive
      }
    };
    setChip(this.el.fragChip, kb.frag);
    setChip(this.el.flashChip, kb.flash);
    setChip(this.el.barricadeChip, kb.barricade);
    setChip(this.el.meleeChip, kb.melee);

    if (this.el.controlsMiniHint) {
      this.el.controlsMiniHint.textContent =
        `${formatKeyCode(kb.moveForward)}${formatKeyCode(kb.moveLeft)}${formatKeyCode(kb.moveBack)}${formatKeyCode(kb.moveRight)} Move` +
        ` · ${formatKeyCode(kb.sprint)} Sprint · ${formatKeyCode(kb.crouch)} Slide` +
        ` · ${formatKeyCode(kb.jump)} Mantle · ${formatKeyCode(kb.reload)} Reload · [3/4/5/6] Armory`;
    }
  }

  showRoundBanner(show, title = '', sub = '', color = '#f5a623') {
    this.el.roundBanner.classList.toggle('hidden', !show);
    if (show) {
      this.el.roundBannerTitle.textContent = title;
      this.el.roundBannerTitle.style.color = color;
      this.el.roundBannerSub.textContent = sub;
    }
  }

  triggerHitmarker(isHeadshot = false) {
    this.hitmarkerTimer = 0.14;
    this.el.hitmarker.classList.add('show');
    this.el.hitmarker.classList.toggle('headshot', isHeadshot);
  }

  triggerDamageArc(attackerPos) {
    this.dmgArcTimer = 1.0;
    this.dmgSourceWorld = attackerPos ? attackerPos.clone() : null;
  }

  triggerEnemyPing(pos) {
    this.enemyPingPos = pos.clone();
    this.enemyPingTimer = 2.6;
  }

  addKillfeed(killer, weaponName, victim, headshot = false) {
    const item = document.createElement('div');
    item.className = 'kf-item';
    item.innerHTML = `${killer} <span class="${headshot ? 'kf-hs' : ''}">${headshot ? '[HEADSHOT]' : ''}</span> [${weaponName}] ▸ ${victim}`;
    this.el.killfeed.prepend(item);
    while (this.el.killfeed.children.length > 4) {
      this.el.killfeed.lastChild.remove();
    }
    setTimeout(() => item.remove(), 5500);
  }

  updateScoreboard({ scoreYou, scoreEnemy, targetWins, roundNum, timeRemaining, overtimeActive, enemyLabel, isPractice = false }) {
    this.el.scoreYou.textContent = String(scoreYou);
    this.el.scoreEnemy.textContent = String(scoreEnemy);
    this.el.enemyName.textContent = enemyLabel;
    this.el.roundLabel.textContent = isPractice ? 'SECTOR-7 // RANGE' : `ROUND ${roundNum} · FT${targetWins}`;

    if (isPractice) {
      this.el.roundTimer.textContent = 'FREE ROAM';
    } else {
      const sec = Math.max(0, Math.ceil(timeRemaining));
      const mm = String(Math.floor(sec / 60)).padStart(2, '0');
      const ss = String(sec % 60).padStart(2, '0');
      this.el.roundTimer.textContent = `${mm}:${ss}`;
    }
    this.el.overtimeBanner.classList.toggle('hidden', !overtimeActive);

    const renderPips = (el, count, cls) => {
      if (el.children.length !== targetWins) {
        el.innerHTML = '';
        for (let i = 0; i < targetWins; i++) {
          const d = document.createElement('div');
          d.className = 'pip';
          el.appendChild(d);
        }
      }
      for (let i = 0; i < targetWins; i++) {
        el.children[i].className = i < count ? `pip ${cls}` : 'pip';
      }
    };
    renderPips(this.el.pipsYou, scoreYou, 'on-you');
    renderPips(this.el.pipsEnemy, scoreEnemy, 'on-enemy');
  }

  updateDebrief({ won, scoreYou, scoreEnemy, stats }) {
    this.el.debriefTitle.textContent = won ? 'VICTORY // OPERATIVE ELIMINATED' : 'DEFEAT // MISSION FAILED';
    this.el.debriefTitle.style.color = won ? '#3ee8ff' : '#e83e35';
    this.el.debriefSub.textContent = `FINAL MATCH SCORE: ${scoreYou} - ${scoreEnemy}`;
    this.el.statKills.textContent = String(stats.kills);
    this.el.statDeaths.textContent = String(stats.deaths);
    this.el.statHs.textContent = String(stats.headshots);
    const acc = stats.shotsFired > 0 ? Math.round((stats.shotsHit / stats.shotsFired) * 100) : 0;
    this.el.statAcc.textContent = `${acc}%`;
    this.el.statDmg.textContent = String(Math.round(stats.damageDealt));
  }

  setMapLabel(label) {
    if (this.el.radarLabel) {
      this.el.radarLabel.textContent = `${label} // UAV`;
    }
  }

  updateFrame(dt, player, enemyPos = null, overtimeActive = false, radarFeatures = null) {
    // Hitmarker decay
    if (this.hitmarkerTimer > 0) {
      this.hitmarkerTimer -= dt;
      if (this.hitmarkerTimer <= 0) {
        this.el.hitmarker.classList.remove('show', 'headshot');
      }
    }

    // Directional damage indicator
    if (this.dmgArcTimer > 0 && this.dmgSourceWorld) {
      this.dmgArcTimer -= dt * 1.1;
      const dx = this.dmgSourceWorld.x - player.pos.x;
      const dz = this.dmgSourceWorld.z - player.pos.z;
      const worldAngle = Math.atan2(-dx, -dz);
      const rel = player.yaw - worldAngle;
      this.el.dmgArc.style.opacity = String(Math.max(0, this.dmgArcTimer));
      this.el.dmgArc.style.transform = `rotate(${rel}rad)`;
    } else {
      this.el.dmgArc.style.opacity = '0';
    }

    if (this.enemyPingTimer > 0) this.enemyPingTimer -= dt;

    // Low HP crimson vignette
    const hpRatio = Math.max(0, player.hp / player.maxHp);
    this.el.dmgVignette.style.opacity = hpRatio < 0.65 ? String((0.65 - hpRatio) * 1.45) : '0';

    // Flashbang overlay
    if (player.flashBlindness > 0.01) {
      this.el.flashOverlay.style.background = this.reduceFlashes ? '#33404f' : '#ffffff';
      this.el.flashOverlay.style.opacity = String(Math.min(0.95, player.flashBlindness));
    } else {
      this.el.flashOverlay.style.opacity = '0';
    }

    // Vitals, Kevlar Armor Vest & stance
    const armorRatio = Math.max(0, player.armor / player.maxArmor);
    this.el.armorValue.textContent = String(Math.ceil(player.armor));
    this.el.armorBarFill.style.width = `${Math.round(armorRatio * 100)}%`;

    this.el.hpValue.textContent = String(Math.ceil(player.hp));
    this.el.hpBarFill.style.width = `${Math.round(hpRatio * 100)}%`;
    this.el.hpBarFill.style.background =
      hpRatio < 0.3 ? 'linear-gradient(90deg, #b8211b, #ff5447)' : 'linear-gradient(90deg, #27b9e6, #65f3ff)';
    this.el.stanceTag.textContent =
      player.slideTimer > 0 ? 'SLIDE' : player.crouching ? 'CROUCH' : player.sprinting ? 'SPRINT' : 'STAND';

    // Weapon & ammo readout
    const w = player.getActiveWeapon();
    if (this.el.scopeVignette) {
      const sniperZoom = w.id === 'ax50' && player.adsAmount > 0.65 ? (player.adsAmount - 0.65) / 0.35 : 0;
      this.el.scopeVignette.style.opacity = String(Math.max(0, Math.min(1, sniperZoom)));
    }
    const slot = player.getActiveSlotData();
    const otherSlot = player.slots[player.activeSlot === 'primary' ? 'secondary' : 'primary'];
    const otherName = WEAPONS[otherSlot.id].name.split(' ')[0];
    this.el.weaponName.textContent = w.name;
    this.el.weaponMode.textContent = `${w.fireMode} // [Q] SWAP: ${otherName}`;
    this.el.ammoMag.textContent = String(slot.mag);
    this.el.ammoMag.classList.toggle('low', slot.mag <= Math.ceil(w.magSize * 0.25));
    this.el.ammoRes.textContent = `/ ${slot.reserve}`;

    // Gadgets
    this.el.fragCount.textContent = String(player.frags);
    this.el.fragChip.classList.toggle('depleted', player.frags <= 0);
    this.el.flashCount.textContent = String(player.flashes);
    this.el.flashChip.classList.toggle('depleted', player.flashes <= 0);
    this.el.barricadeCd.textContent =
      player.barricadeMode ? 'AIM' : player.barricadeCooldown > 0 ? `${Math.ceil(player.barricadeCooldown)}s` : 'RDY';
    this.el.barricadeChip.classList.toggle('depleted', player.barricadeCooldown > 0);

    // Reload bar & barricade placement hint
    if (player.reloading) {
      this.el.reloadWrap.classList.remove('hidden');
      const pct = Math.min(100, Math.round((1 - player.reloadTimer / w.reloadTime) * 100));
      this.el.reloadFill.style.width = `${pct}%`;
    } else {
      this.el.reloadWrap.classList.add('hidden');
    }

    if (player.barricadeMode) {
      this.el.actionHint.classList.remove('hidden');
      this.el.actionHint.textContent = '[LMB] PLACE BALLISTIC COVER  ·  [RMB] CANCEL';
    } else if (player.nearbyArmory) {
      this.el.actionHint.classList.remove('hidden');
      this.el.actionHint.textContent = 'ARMORY // [3] AR  ·  [4] SMG  ·  [5] SNIPER  ·  [6] +50 VEST & AMMO';
    } else {
      this.el.actionHint.classList.add('hidden');
    }

    // Dynamic crosshair spread gap & ADS fade
    const pxGap = Math.round(6 + player.currentSpread * 780);
    this.el.crosshair.style.opacity = String(Math.max(0, 1 - player.adsAmount * 1.8));
    this.el.chLines[0].style.transform = `translateY(${-pxGap - 9}px)`; // top
    this.el.chLines[1].style.transform = `translateY(${pxGap}px)`;     // bottom
    this.el.chLines[2].style.transform = `translateX(${-pxGap - 9}px)`; // left
    this.el.chLines[3].style.transform = `translateX(${pxGap}px)`;     // right

    // Compass bearing track
    let deg = ((-player.yaw * 180) / Math.PI) % 360;
    if (deg < 0) deg += 360;
    const trackW = this.el.compassTrack.scrollWidth / 3;
    const offset = (deg / 360) * trackW;
    this.el.compassTrack.style.transform = `translateX(${170 - trackW - offset}px)`;

    // Mini-Radar
    this._drawRadar(player, enemyPos, overtimeActive, radarFeatures);
  }

  _drawRadar(player, enemyPos, overtimeActive, radarFeatures = null) {
    const ctx = this.radarCtx;
    const S = 168;
    const cx = S / 2;
    const cy = S / 2;
    const scale = 2.9;

    ctx.clearRect(0, 0, S, S);
    ctx.fillStyle = '#0d131a';
    ctx.fillRect(0, 0, S, S);

    ctx.save();
    ctx.translate(cx, cy);
    // Rotate radar so player's facing direction is always UP
    ctx.rotate(player.yaw);

    const toRadar = (wx, wz) => [(wx - player.pos.x) * scale, (wz - player.pos.z) * scale];
    const drawRectWorld = (minX, maxX, minZ, maxZ, color) => {
      const [x, y] = toRadar(minX, minZ);
      ctx.fillStyle = color;
      ctx.fillRect(x, y, (maxX - minX) * scale, (maxZ - minZ) * scale);
    };

    // Draw architectural map silhouette on radar (dynamic per selected map)
    const rects = radarFeatures && radarFeatures.length > 0
      ? radarFeatures
      : [
          [-12, 12, -24, -12, 'rgba(70, 96, 118, 0.45)'],
          [-11, 11, 12, 23, 'rgba(118, 76, 68, 0.45)'],
          [-13.5, -10.5, -4.5, 4.5, 'rgba(92, 110, 78, 0.72)'],
          [10.5, 13.5, -4.5, 4.5, 'rgba(66, 88, 112, 0.72)'],
          [-3.4, 3.4, -3.4, 3.4, 'rgba(210, 160, 70, 0.25)'],
        ];
    for (const [minX, maxX, minZ, maxZ, color] of rects) {
      drawRectWorld(minX, maxX, minZ, maxZ, color);
    }

    // Overtime Flag
    const [fx, fz] = toRadar(0, 0);
    ctx.strokeStyle = overtimeActive ? '#ff4d36' : '#f5a623';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(fx, fz, 5, 0, Math.PI * 2);
    ctx.stroke();

    // Enemy UAV ping dot
    const pingPos = this.enemyPingTimer > 0 ? this.enemyPingPos : null;
    if (pingPos && (!enemyPos || this.enemyPingTimer > 0)) {
      const [ex, ez] = toRadar(pingPos.x, pingPos.z);
      ctx.fillStyle = `rgba(255, 70, 56, ${Math.min(1, this.enemyPingTimer / 1.5)})`;
      ctx.beginPath();
      ctx.arc(ex, ez, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Radar sweep rings & player chevron (center, pointing up)
    ctx.strokeStyle = 'rgba(62, 232, 255, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, 35, 0, Math.PI * 2);
    ctx.arc(cx, cy, 66, 0, Math.PI * 2);
    ctx.stroke();

    // Player FOV cone
    ctx.fillStyle = 'rgba(62, 232, 255, 0.12)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx - 26, cy - 52);
    ctx.lineTo(cx + 26, cy - 52);
    ctx.closePath();
    ctx.fill();

    // Player arrow
    ctx.fillStyle = '#3ee8ff';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 6);
    ctx.lineTo(cx + 5, cy + 5);
    ctx.lineTo(cx, cy + 2);
    ctx.lineTo(cx - 5, cy + 5);
    ctx.closePath();
    ctx.fill();
  }
}
