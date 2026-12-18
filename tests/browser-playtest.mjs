import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const OUT_DIR = resolve('playtest-out');
const URL = 'http://127.0.0.1:4173/';

async function waitForServer(url, timeoutMs = 12000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Preview server did not respond at ${url}`);
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  const server = spawn('node', ['./node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const errors = [];
  let browser;

  try {
    await waitForServer(URL);

    try {
      browser = await chromium.launch({
        channel: 'chrome',
        headless: true,
        args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
      });
    } catch {
      browser = await chromium.launch({
        channel: 'msedge',
        headless: true,
        args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
      });
    }

    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();

    page.on('pageerror', (err) => errors.push(`PAGEERROR: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`CONSOLE_ERROR: ${msg.text()}`);
    });
    page.on('requestfailed', (req) => errors.push(`REQ_FAILED: ${req.url()} (${req.failure()?.errorText})`));

    await page.goto(URL, { waitUntil: 'networkidle' });

    const waitFrames = async (count) => {
      const start = await page.evaluate(() => window.renderer.info.render.frame);
      await page.waitForFunction((target) => window.renderer.info.render.frame >= target, start + count, { timeout: 75000 });
    };

    // 1. Lighting & PBR Material Audit
    await waitFrames(4);
    const lightingAudit = await page.evaluate(() => {
      const lights = [];
      const casters = [];
      const srgbMissing = [];
      window.scene.traverse((o) => {
        if (o.isLight) lights.push(`${o.type}:${o.intensity.toFixed(2)}${o.castShadow ? ':shadow' : ''}`);
        if (o.isMesh && o.castShadow) casters.push(o.name || o.type);
        for (const m of [].concat(o.material ?? [])) {
          if (m.map && m.map.colorSpace !== 'srgb') srgbMissing.push(m.name || m.type);
        }
      });
      return {
        lights,
        environment: !!window.scene.environment,
        shadowMap: window.renderer.shadowMap.enabled,
        shadowCasters: casters.length,
        toneMapping: window.renderer.toneMapping,
        colorMapsNotSRGB: srgbMissing,
      };
    });
    console.log('LIGHTING_AUDIT:', JSON.stringify(lightingAudit, null, 2));
    if (!lightingAudit.environment || !lightingAudit.shadowMap || lightingAudit.shadowCasters === 0 || lightingAudit.colorMapsNotSRGB.length > 0) {
      throw new Error('Lighting audit failed: ' + JSON.stringify(lightingAudit));
    }

    await page.screenshot({ path: resolve(OUT_DIR, '01-lobby.png') });

    // 2. Test Free Roam / Range mechanics (movement, ADS, firing, deployable cover, weapon swap, reload, frag)
    await page.click('.mode-btn[data-mode="practice"]');
    await page.click('.weapon-card[data-weapon="m4a1"]');
    await page.click('#btn-deploy');
    await page.waitForFunction(() => JSON.parse(window.render_game_to_text()).screen === 'playing', null, { timeout: 5000 });
    await waitFrames(4);
    await page.screenshot({ path: resolve(OUT_DIR, '02-spawn-alpha.png') });

    const stateStart = JSON.parse(await page.evaluate(() => window.render_game_to_text()));

    // Walk over to Alpha Gun Section Armory (-4.2, -21.0) & verify [5] AX-50 Sniper + [6] Armor Vest
    await page.evaluate(() => {
      window.game.player.pos.set(-4.2, 0.14, -20.6);
      window.game.player.yaw = 0; // face north at the Armory gun rack
      window.game.player.pitch = -0.1;
    });
    await waitFrames(3);
    await page.screenshot({ path: resolve(OUT_DIR, '10-alpha-armory-rack.png') });
    await page.keyboard.press('Digit5'); // equip AX-50 Sniper at Armory
    await page.keyboard.press('Digit6'); // equip/refill Vest & Ammo
    await waitFrames(3);
    const stateSniper = JSON.parse(await page.evaluate(() => window.render_game_to_text()));
    if (stateSniper.weapon !== 'ax50' || stateSniper.armor !== 50) {
      throw new Error('Expected Armory [5] ax50 + [6] 50 armor: ' + JSON.stringify(stateSniper));
    }
    // ADS with AX-50 Sniper facing courtyard
    await page.evaluate(() => {
      window.game.player.pos.set(0, 0, -21.0);
      window.game.player.yaw = Math.PI;
      window.game.player.pitch = 0;
    });
    await page.mouse.down({ button: 'right' });
    await waitFrames(6);
    await page.screenshot({ path: resolve(OUT_DIR, '11-ax50-sniper-scope.png') });
    await page.mouse.up({ button: 'right' });
    // Swap back to M4A1 AR via Armory [3] for remaining tests
    await page.evaluate(() => {
      window.game.player.pos.set(-4.2, 0.14, -20.6);
    });
    await waitFrames(2);
    await page.keyboard.press('Digit3');
    await page.evaluate(() => {
      window.game.player.pos.set(0, 0, -21.0);
      window.game.player.yaw = Math.PI;
    });
    await waitFrames(3);

    // Sprint forward out of Alpha Warehouse into Central Courtyard
    await page.keyboard.down('ShiftLeft');
    await page.keyboard.down('KeyW');
    await waitFrames(18);
    await page.keyboard.up('KeyW');
    await page.keyboard.up('ShiftLeft');
    await waitFrames(2);

    const stateMoved = JSON.parse(await page.evaluate(() => window.render_game_to_text()));
    console.log('STATE_MOVED:', stateMoved);
    if (Math.abs(stateMoved.pos.z - stateStart.pos.z) < 4.0) {
      throw new Error(`Player failed to move forward! Start=${stateStart.pos.z}, Moved=${stateMoved.pos.z}`);
    }
    await page.screenshot({ path: resolve(OUT_DIR, '03-courtyard.png') });

    // ADS + Burst fire directly down center lane toward target dummy
    await page.mouse.down({ button: 'right' });
    await waitFrames(5);
    await page.keyboard.down('KeyF');
    await waitFrames(6);
    await page.screenshot({ path: resolve(OUT_DIR, '04-ads-fire.png') });
    await page.keyboard.up('KeyF');
    await page.mouse.up({ button: 'right' });

    const stateFired = JSON.parse(await page.evaluate(() => window.render_game_to_text()));
    console.log('STATE_FIRED:', stateFired);
    if (stateFired.mag >= 30) {
      throw new Error(`Expected ammo to decrease after firing, got mag=${stateFired.mag}`);
    }

    // Deploy Tactical Ballistic Barricade (B -> LMB)
    await page.keyboard.press('KeyB');
    await waitFrames(3);
    await page.mouse.click(640, 360, { button: 'left' });
    await waitFrames(4);
    const stateBarricade = JSON.parse(await page.evaluate(() => window.render_game_to_text()));
    console.log('STATE_BARRICADE:', stateBarricade);
    if (stateBarricade.barricades < 1) {
      throw new Error('Expected deployable ballistic barricade to spawn');
    }
    await page.screenshot({ path: resolve(OUT_DIR, '05-barricade.png') });

    // Weapon Swap (KeyQ -> X16) & Frag
    await page.keyboard.press('KeyQ');
    await waitFrames(5);
    const stateSwap = JSON.parse(await page.evaluate(() => window.render_game_to_text()));
    console.log('STATE_SWAP:', stateSwap);
    if (stateSwap.weapon !== 'x16') {
      throw new Error(`Expected weapon swap to x16, got ${stateSwap.weapon}`);
    }
    await page.keyboard.press('KeyG');
    await waitFrames(4);

    // Climb Alpha Warehouse interior steel staircase onto 2nd-floor catwalk
    await page.evaluate(() => {
      window.game.player.pos.set(-9.9, 0.1, -12.4);
      window.game.player.yaw = 0; // face -Z up the stairs
      window.game.player.pitch = 0;
    });
    await page.keyboard.down('KeyW');
    await waitFrames(18);
    await page.keyboard.up('KeyW');
    const stateStairs = JSON.parse(await page.evaluate(() => window.render_game_to_text()));
    console.log('STATE_STAIRS:', stateStairs);
    if (stateStairs.pos.y < 2.5) {
      throw new Error(`Expected player to climb staircase to 2nd floor, got y=${stateStairs.pos.y}`);
    }
    await page.evaluate(() => {
      window.game.player.pos.set(-5.8, 3.6, -13.0);
      window.game.player.yaw = Math.PI; // look out 2nd-floor sniper window over courtyard
      window.game.player.pitch = -0.14;
    });
    await waitFrames(3);
    await page.screenshot({ path: resolve(OUT_DIR, '09-second-floor-overlook.png') });

    // Capture upgraded West Flank concrete loading shelter & guard post
    await page.evaluate(() => {
      window.game.player.pos.set(-18.5, 0, -8.5);
      window.game.player.yaw = Math.PI;
      window.game.player.pitch = -0.04;
    });
    await waitFrames(3);
    await page.screenshot({ path: resolve(OUT_DIR, '12-west-flank-shelter.png') });

    // Close-up of sculpted 3D Soldier Character Rig (facing North away from flagpole so front carrier & gear show)
    await page.evaluate(() => {
      window.game.ai.pos.set(0.5, 0.34, -1.65);
      window.game.ai.rig.root.position.set(0.5, 0.34, -1.65);
      window.game.ai.rig.root.rotation.y = 0;
      window.game.player.pos.set(0.45, 0.34, -3.75);
      window.game.player.yaw = Math.PI;
      window.game.player.pitch = -0.05;
    });
    await waitFrames(3);
    await page.screenshot({ path: resolve(OUT_DIR, '14-refined-soldier-operator.png') });

    // Switch through all 3 selectable maps in-engine and capture screenshots
    for (const [mId, shotName] of [
      ['rustyard', '15-map-monsoon-port.png'],
      ['sandstorm', '16-map-desert-outpost.png'],
    ]) {
      const mInfo = await page.evaluate((id) => {
        window.game.selectMap(id, false);
        window.game.player.pos.set(0, 0, -9.8);
        window.game.player.yaw = Math.PI;
        window.game.player.pitch = 0.04;
        return {
          mapId: window.game.mapWorld.mapId,
          armoryCount: window.game.mapWorld.armoryStations.length,
          navCount: window.game.mapWorld.navNodes.length,
        };
      }, mId);
      console.log('MAP_CHECK:', mInfo);
      if (mInfo.mapId !== mId || mInfo.armoryCount !== 2 || mInfo.navCount < 30) {
        throw new Error('Map load verification failed: ' + JSON.stringify(mInfo));
      }
      await waitFrames(4);
      await page.screenshot({ path: resolve(OUT_DIR, shotName) });
    }
    await page.evaluate(() => window.game.selectMap('sector7', false));

    // 3. Test 1v1 AI Combat Match (abort back to lobby -> switch map card + AI Hardened -> MK14 EBR -> fight!)
    await page.evaluate(() => {
      document.exitPointerLock?.();
      window.game.screen = 'paused';
      window.game.hud.setScreen('paused');
    });
    await page.click('#btn-abort-match');
    await page.click('.map-card[data-map="rustyard"]');
    const pickedMap = await page.evaluate(() => window.game.selectedMap);
    if (pickedMap !== 'rustyard') throw new Error('Expected lobby map click to select rustyard, got ' + pickedMap);
    await page.click('.map-card[data-map="sector7"]');
    await page.click('.mode-btn[data-mode="ai"]');
    await page.click('.weapon-card[data-weapon="mk14"]');
    await page.click('#btn-deploy');
    await waitFrames(5);
    await page.keyboard.down('KeyW');
    await waitFrames(16);
    await page.keyboard.up('KeyW');
    await page.mouse.down({ button: 'right' });
    await waitFrames(6);
    await page.screenshot({ path: resolve(OUT_DIR, '06-mk14-acog-1v1.png') });
    await page.mouse.up({ button: 'right' });
    const stateAI = JSON.parse(await page.evaluate(() => window.render_game_to_text()));
    console.log('STATE_1V1_AI:', stateAI);

    // Verify dying in 1v1 AI respawns cleanly into Round 2 (standing upright at hp 100)
    await page.evaluate(() => {
      window.game.player.takeDamage(250);
      window.game._endRound(false, 'TEST ELIMINATION');
    });
    const deadAI = await page.evaluate(() => ({
      alive: window.game.player.alive,
      hp: window.game.player.hp,
      phase: window.game.roundPhase,
    }));
    if (deadAI.alive || deadAI.phase !== 'ROUND_END') {
      throw new Error('Expected dead state in ROUND_END: ' + JSON.stringify(deadAI));
    }
    // Wait until round 2 activates (after 2.6s round banner timer; allow extra wall time under SwiftShader)
    await page.waitForFunction(() => JSON.parse(window.render_game_to_text()).round === 2 && JSON.parse(window.render_game_to_text()).phase === 'ACTIVE', null, { timeout: 45000 });
    await waitFrames(3);
    const respawnAI = await page.evaluate(() => ({
      ...JSON.parse(window.render_game_to_text()),
      alive: window.game.player.alive,
      camY: window.game.camera.position.y,
    }));
    console.log('RESPAWN_1V1_AI:', respawnAI);
    if (!respawnAI.alive || respawnAI.hp !== 100 || respawnAI.camY < 1.4) {
      throw new Error('Player failed to stand back up after death in 1v1 AI: ' + JSON.stringify(respawnAI));
    }

    // 4. Test Mobile Phone Landscape Viewport (844x390) + Real Touch Events + Keybind Customizer
    await page.setViewportSize({ width: 844, height: 390 });
    await page.evaluate(() => {
      window.game.controls.controlMode = 'touch';
      window.game.touchControls.syncVisibility();
      window.game.player.setTouchMove(0, 1, true);
    });
    // Tap Scope (#tc-ads) and Fire (#tc-fire) with real PointerEvents
    const beforeTouchMag = await page.evaluate(() => window.game.player.getActiveSlotData().mag);
    await page.dispatchEvent('#tc-ads', 'pointerdown', { pointerId: 11, clientX: 600, clientY: 200 });
    await page.dispatchEvent('#tc-ads', 'pointerup', { pointerId: 11, clientX: 600, clientY: 200 });
    await page.dispatchEvent('#tc-fire', 'pointerdown', { pointerId: 12, clientX: 720, clientY: 260 });
    await waitFrames(4);
    await page.screenshot({ path: resolve(OUT_DIR, '13-mobile-touch-hud.png') });
    await page.dispatchEvent('#tc-fire', 'pointerup', { pointerId: 12, clientX: 720, clientY: 260 });

    const mobileCheck = await page.evaluate(() => ({
      touchVisible: !document.getElementById('touch-controls').classList.contains('hidden'),
      adsActive: window.game.player.touchAds,
      magAfter: window.game.player.getActiveSlotData().mag,
    }));
    console.log('MOBILE_TOUCH_CHECK:', mobileCheck);
    if (!mobileCheck.touchVisible || !mobileCheck.adsActive || mobileCheck.magAfter >= beforeTouchMag) {
      throw new Error('Mobile touch controls check failed: ' + JSON.stringify({ beforeTouchMag, ...mobileCheck }));
    }

    // Test Pause -> Customize Touch HUD drag + Save -> Keybind Rebind -> Reset
    await page.dispatchEvent('#tc-pause', 'pointerdown', { pointerId: 13 });
    await page.waitForSelector('#pause-overlay:not(.hidden)');
    await page.click('#btn-customize-pause');
    const custOpen = await page.evaluate(() => document.getElementById('touch-controls').classList.contains('customizing'));
    if (!custOpen) throw new Error('Touch HUD customizer did not open');
    await page.click('#tc-save-layout');
    await page.click('#btn-open-settings-pause');
    await page.click('#rebind-grid .rebind-key-btn');
    await page.keyboard.press('KeyU');
    const reboundFwd = await page.evaluate(() => window.game.controls.keybinds.moveForward);
    if (reboundFwd !== 'KeyU') throw new Error('Keybind rebind failed: got ' + reboundFwd);
    await page.click('#btn-reset-controls');
    await page.click('#btn-close-settings');
    await page.click('#btn-resume');
    await page.evaluate(() => {
      window.game.player.setTouchMove(0, 0, false);
      window.game.player.touchAds = false;
      window.game.controls.controlMode = 'auto';
      window.game.touchControls.syncVisibility();
    });

    // 4b. Test compact laptop viewport (1024x600)
    await page.setViewportSize({ width: 1024, height: 600 });
    await waitFrames(3);
    await page.screenshot({ path: resolve(OUT_DIR, '07-compact-1024x600.png') });

    // 5. WebGL context loss & restoration check
    await page.evaluate(async () => {
      const r = window.renderer;
      const ext = r.getContext().getExtension('WEBGL_lose_context');
      if (!ext) throw new Error('WEBGL_lose_context extension unavailable');
      const once = (name) =>
        new Promise((res, rej) => {
          const t = setTimeout(() => rej(new Error('Missing ' + name)), 5000);
          r.domElement.addEventListener(name, () => { clearTimeout(t); res(); }, { once: true });
        });
      const lost = once('webglcontextlost');
      ext.loseContext();
      await lost;
      const restored = once('webglcontextrestored');
      setTimeout(() => ext.restoreContext(), 0);
      await restored;
    });
    await waitFrames(4);
    await page.screenshot({ path: resolve(OUT_DIR, '08-context-restored.png') });

    await writeFile(
      resolve(OUT_DIR, 'report.json'),
      JSON.stringify({ errors, lightingAudit, stateStart, stateMoved, stateFired, stateBarricade, stateSwap, stateAI }, null, 2)
    );

    if (errors.length > 0) {
      throw new Error('Browser errors detected:\n' + errors.join('\n'));
    }
    console.log('ALL BROWSER PLAYTEST CHECKS PASSED WITH 0 ERRORS!');
  } finally {
    if (browser) await browser.close();
    server.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
