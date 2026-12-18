import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const TEST_PORT = 8799;
const URL = `http://127.0.0.1:${TEST_PORT}/`;

async function waitForServer(url, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`LAN server did not respond at ${url}`);
}

async function main() {
  const server = spawn('node', ['server/lan-server.mjs'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: String(TEST_PORT) },
  });
  let serverLog = '';
  server.stdout.on('data', (d) => { serverLog += d.toString(); });
  server.stderr.on('data', (d) => { serverLog += d.toString(); });

  let browser1;
  let browser2;
  const errors = [];

  try {
    await waitForServer(URL);
    console.log(serverLog.trim());

    const launchPlayer = async () => {
      try {
        return await chromium.launch({
          channel: 'chrome',
          headless: true,
          args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
        });
      } catch {
        return await chromium.launch({
          channel: 'msedge',
          headless: true,
          args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
        });
      }
    };

    [browser1, browser2] = await Promise.all([launchPlayer(), launchPlayer()]);
    const ctx1 = await browser1.newContext({ viewport: { width: 1280, height: 720 } });
    const ctx2 = await browser2.newContext({ viewport: { width: 1280, height: 720 } });
    const p1 = await ctx1.newPage();
    const p2 = await ctx2.newPage();

    for (const [label, p] of [['P1', p1], ['P2', p2]]) {
      p.on('pageerror', (e) => { console.error(`${label} PAGEERROR:`, e.message); errors.push(`${label} PAGEERROR: ${e.message}`); });
      p.on('console', (m) => { if (m.type() === 'error') { console.error(`${label} CONSOLE:`, m.text()); errors.push(`${label} CONSOLE: ${m.text()}`); } });
    }

    const waitFrames = async (page, n) => {
      await page.waitForFunction(() => window.renderer?.info.render.frame >= 1, null, { timeout: 45000 });
      const s = await page.evaluate(() => window.renderer.info.render.frame);
      await page.waitForFunction((t) => window.renderer.info.render.frame >= t, s + n, { timeout: 45000 });
    };

    await Promise.all([p1.goto(URL, { waitUntil: 'networkidle' }), p2.goto(URL, { waitUntil: 'networkidle' })]);
    await Promise.all([waitFrames(p1, 2), waitFrames(p2, 2)]);

    // 1. P1 joins WIFI1 -> ALPHA, P2 joins WIFI1 -> BRAVO
    await p1.click('.mode-btn[data-mode="lan"]');
    await p1.fill('#lan-room-input', 'WIFI1');
    await p1.click('#btn-lan-connect');
    await p1.waitForFunction(() => document.getElementById('lan-status').textContent.includes('ALPHA'), null, { timeout: 5000 });

    await p2.click('.mode-btn[data-mode="lan"]');
    await p2.fill('#lan-room-input', 'WIFI1');
    await p2.click('#btn-lan-connect');
    await p2.waitForFunction(() => document.getElementById('lan-status').textContent.includes('BRAVO'), null, { timeout: 5000 });

    // 2. Simulate P1 disconnecting & reconnecting while P2 stays in room -> P1 must STILL get ALPHA (never duplicate BRAVO!)
    await p1.evaluate(() => window.game.lan.disconnect());
    await p1.waitForTimeout(150);
    await p1.click('#btn-lan-connect');
    await p1.waitForFunction(() => document.getElementById('lan-status').textContent.includes('ALPHA'), null, { timeout: 5000 });

    // Verify Alpha selecting Monsoon Port syncs mapId over LAN to Bravo
    await p1.click('.map-card[data-map="rustyard"]');
    await p2.waitForFunction(() => window.game.selectedMap === 'rustyard', null, { timeout: 5000 });
    await p1.click('.map-card[data-map="sector7"]');
    await p2.waitForFunction(() => window.game.selectedMap === 'sector7', null, { timeout: 5000 });

    // Both deploy
    await p1.click('#btn-deploy');
    await p2.click('#btn-deploy');
    await Promise.all([waitFrames(p1, 8), waitFrames(p2, 8)]);

    const s1 = JSON.parse(await p1.evaluate(() => window.render_game_to_text()));
    const s2 = JSON.parse(await p2.evaluate(() => window.render_game_to_text()));
    console.log('ROUND 1 SPAWNS:', { p1Z: s1.pos.z, p2Z: s2.pos.z });
    assert.ok(s1.pos.z < -15, `Alpha should spawn north (-21), got ${s1.pos.z}`);
    assert.ok(s2.pos.z > 15, `Bravo should spawn south (+20), got ${s2.pos.z}`);

    // 3. Simulate P1 eliminating P2 -> verify P2 drops dead, then automatically stands up alive in Round 2 at swapped spawn!
    await p2.evaluate(() => {
      window.game.lan.send({ type: 'eliminated', weaponId: 'm4a1', headshot: true });
      window.game.player.takeDamage(220);
      window.game._endRound(false, 'HEADSHOT BY OPPONENT');
    });
    const deadP2 = await p2.evaluate(() => ({
      alive: window.game.player.alive,
      hp: window.game.player.hp,
      phase: window.game.roundPhase,
    }));
    console.log('P2 WHEN ELIMINATED:', deadP2);
    assert.equal(deadP2.alive, false);
    assert.equal(deadP2.hp, 0);
    assert.equal(deadP2.phase, 'ROUND_END');

    // Wait for server 2.7s round_reset to trigger Round 2 on both clients
    await Promise.all([
      p1.waitForFunction(() => JSON.parse(window.render_game_to_text()).round === 2, null, { timeout: 12000 }),
      p2.waitForFunction(() => JSON.parse(window.render_game_to_text()).round === 2, null, { timeout: 12000 }),
    ]);
    await waitFrames(p1, 4);
    await waitFrames(p2, 4);

    const r2P1 = await p1.evaluate(() => ({
      ...JSON.parse(window.render_game_to_text()),
      alive: window.game.player.alive,
      camY: window.game.camera.position.y,
    }));
    const r2P2 = await p2.evaluate(() => ({
      ...JSON.parse(window.render_game_to_text()),
      alive: window.game.player.alive,
      camY: window.game.camera.position.y,
    }));
    console.log('ROUND 2 RESPAWN:', { r2P1, r2P2 });

    assert.equal(r2P2.alive, true, 'P2 should stand back up alive in Round 2');
    assert.equal(r2P2.hp, 100, 'P2 HP should reset to 100');
    assert.ok(r2P2.camY > 1.4, `P2 camera should be standing upright, got y=${r2P2.camY}`);
    assert.equal(r2P2.phase, 'ACTIVE');
    // Sides swapped on Round 2: Alpha now at +20, Bravo now at -21
    assert.ok(r2P1.pos.z > 15, `Round 2 Alpha should swap to +20, got ${r2P1.pos.z}`);
    assert.ok(r2P2.pos.z < -15, `Round 2 Bravo should swap to -21, got ${r2P2.pos.z}`);

    assert.equal(errors.length, 0, 'Browser errors: ' + errors.join('\n'));
    console.log('PASS: Opposite Spawns, Reconnect Role Lock, Death & Round 2 Respawn All Verified!');
  } finally {
    if (browser1) await browser1.close();
    if (browser2) await browser2.close();
    server.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
