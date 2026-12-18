import assert from 'node:assert/strict';
import {
  WEAPONS,
  generateTTKTable,
  computeAdsSensitivityScale,
  sampleDiscSpread,
} from '../src/core/weaponData.js';
import { findPathAStar } from '../src/ai/tacticalAI.js';

// 1. TTK Table validation (fps-shooter Pattern 2 & Workflow §7)
const table = generateTTKTable([100, 150], 15);
console.log('=== TTK TABLE @ 15m ===');
console.table(table);

const m4Body100 = table.find((r) => r.weapon === 'm4a1' && r.hp === 100 && r.zone === 'body');
assert.ok(m4Body100.ttkSeconds >= 0.2 && m4Body100.ttkSeconds <= 0.45, `M4A1 body TTK out of CoD band: ${m4Body100.ttkSeconds}`);

const mk14Head100 = table.find((r) => r.weapon === 'mk14' && r.hp === 100 && r.zone === 'head');
assert.equal(mk14Head100.shots, 1, 'MK14 EBR headshot should 1-shot 100 HP');

// 2. Scheduled Fire Clock across 30, 60, and 144 FPS (fps-shooter Workflow §7)
function simulateAutoFire(fireRate, fps, durationSec = 10) {
  const dt = 1 / fps;
  const interval = 1 / fireRate;
  let now = 0;
  let nextShotTime = -999;
  let rounds = 0;
  const steps = Math.round(durationSec * fps);
  for (let i = 0; i < steps; i++) {
    if (nextShotTime < now - interval) nextShotTime = now;
    while (nextShotTime <= now + 1e-9) {
      rounds++;
      nextShotTime += interval;
    }
    now += dt;
  }
  return rounds;
}

for (const w of [WEAPONS.m4a1, WEAPONS.mp5sd]) {
  const expected = Math.round(w.fireRate * 10);
  for (const fps of [30, 60, 144]) {
    const actual = simulateAutoFire(w.fireRate, fps, 10);
    assert.ok(
      Math.abs(actual - expected) <= 2,
      `${w.id} @ ${fps} FPS fired ${actual} rounds, expected ~${expected}`
    );
  }
}
console.log('PASS: Fire clock consistent at 30, 60, 144 FPS');

// 3. ADS Sensitivity Scaling (fps-shooter Workflow §7)
const scale = computeAdsSensitivityScale(88, 60);
assert.ok(scale > 0.5 && scale < 0.7, `Unexpected ADS sensitivity scale: ${scale}`);

// 4. Disc spread never exceeds radius
for (let i = 0; i < 500; i++) {
  const { yaw, pitch } = sampleDiscSpread(0.02);
  assert.ok(Math.hypot(yaw, pitch) <= 0.02 + 1e-9);
}
console.log('PASS: ADS sensitivity scaling & disc spread bounded');

// 5. A* Admissibility vs Dijkstra (h = 0) on 50 random 3D graphs (game-ai Workflow §6)
function pathCost(nodes, path) {
  let c = 0;
  for (let i = 0; i + 1 < path.length; i++) {
    const edge = nodes[path[i]].neighbors.find((e) => e.id === path[i + 1]);
    c += edge.cost;
  }
  return c;
}

let seed = 42;
const rand = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

for (let g = 0; g < 50; g++) {
  const nodes = Array.from({ length: 24 }, (_, id) => ({
    id,
    x: rand() * 40,
    y: Math.floor(rand() * 2) * 3.6,
    z: rand() * 40,
    neighbors: [],
  }));
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const d = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y, nodes[i].z - nodes[j].z);
      if (d < 16 || j === i + 1) {
        nodes[i].neighbors.push({ id: j, cost: d });
        nodes[j].neighbors.push({ id: i, cost: d });
      }
    }
  }
  const astarPath = findPathAStar(nodes, 0, 23, true);
  const dijkPath = findPathAStar(nodes, 0, 23, false);
  const cA = pathCost(nodes, astarPath);
  const cD = pathCost(nodes, dijkPath);
  assert.ok(Math.abs(cA - cD) < 1e-6, `Graph ${g}: A* cost ${cA} != Dijkstra cost ${cD}`);
}
console.log('PASS: A* admissibility matches Dijkstra on 50 random 3D graphs');
