/**
 * Persistent Input & Mobile Touch HUD Configuration.
 * Stores customizable keyboard bindings, touch sensitivity/ergonomics,
 * and draggable mobile button coordinates (% of viewport width/height).
 */

const STORAGE_KEY = 'ironfront_controls_v1';

export const DEFAULT_KEYBINDS = {
  moveForward: 'KeyW',
  moveBack: 'KeyS',
  moveLeft: 'KeyA',
  moveRight: 'KeyD',
  sprint: 'ShiftLeft',
  crouch: 'KeyC',
  jump: 'Space',
  reload: 'KeyR',
  swap: 'KeyQ',
  primary: 'Digit1',
  secondary: 'Digit2',
  melee: 'KeyV',
  frag: 'KeyG',
  flash: 'KeyE',
  barricade: 'KeyB',
  inspect: 'KeyI',
};

export const KEYBIND_LABELS = {
  moveForward: 'Move Forward',
  moveBack: 'Move Backward',
  moveLeft: 'Strafe Left',
  moveRight: 'Strafe Right',
  sprint: 'Sprint',
  crouch: 'Crouch / Slide',
  jump: 'Jump / Mantle',
  reload: 'Reload Weapon',
  swap: 'Quick Swap',
  primary: 'Primary Slot',
  secondary: 'Secondary Slot',
  melee: 'Tactical Melee',
  frag: 'Frag Grenade',
  flash: 'Stun / Flashbang',
  barricade: 'Ballistic Cover',
  inspect: 'Inspect Weapon',
};

export const DEFAULT_TOUCH_LAYOUT = {
  movePad: { x: 14, y: 70 },
  fireBtn: { x: 87, y: 67 },
  adsBtn: { x: 75, y: 54 },
  jumpBtn: { x: 89, y: 43 },
  crouchBtn: { x: 76, y: 80 },
  reloadBtn: { x: 65, y: 62 },
  swapBtn: { x: 76, y: 34 },
  meleeBtn: { x: 91, y: 27 },
  fragBtn: { x: 24, y: 41 },
  flashBtn: { x: 13, y: 41 },
  coverBtn: { x: 35, y: 41 },
};

export const LEFTY_TOUCH_LAYOUT = {
  movePad: { x: 86, y: 70 },
  fireBtn: { x: 13, y: 67 },
  adsBtn: { x: 25, y: 54 },
  jumpBtn: { x: 11, y: 43 },
  crouchBtn: { x: 24, y: 80 },
  reloadBtn: { x: 35, y: 62 },
  swapBtn: { x: 24, y: 34 },
  meleeBtn: { x: 9, y: 27 },
  fragBtn: { x: 76, y: 41 },
  flashBtn: { x: 87, y: 41 },
  coverBtn: { x: 65, y: 41 },
};

export const DEFAULT_SETTINGS = {
  controlMode: 'auto', // 'auto' | 'touch' | 'pc'
  touchSens: 1.0,
  touchScale: 1.0,
  autoSprintPush: true,
  touchAdsToggle: true,
};

export function createDefaultConfig() {
  return {
    keybinds: { ...DEFAULT_KEYBINDS },
    touchLayout: structuredClone(DEFAULT_TOUCH_LAYOUT),
    ...DEFAULT_SETTINGS,
  };
}

export function loadControlsConfig() {
  const base = createDefaultConfig();
  try {
    const raw = window.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    if (parsed.keybinds) {
      for (const k of Object.keys(base.keybinds)) {
        if (typeof parsed.keybinds[k] === 'string') base.keybinds[k] = parsed.keybinds[k];
      }
    }
    if (parsed.touchLayout) {
      for (const k of Object.keys(base.touchLayout)) {
        const p = parsed.touchLayout[k];
        if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
          base.touchLayout[k] = {
            x: Math.max(5, Math.min(95, p.x)),
            y: Math.max(12, Math.min(92, p.y)),
          };
        }
      }
    }
    if (['auto', 'touch', 'pc'].includes(parsed.controlMode)) base.controlMode = parsed.controlMode;
    if (Number.isFinite(parsed.touchSens)) base.touchSens = Math.max(0.3, Math.min(2.5, parsed.touchSens));
    if (Number.isFinite(parsed.touchScale)) base.touchScale = Math.max(0.7, Math.min(1.45, parsed.touchScale));
    if (typeof parsed.autoSprintPush === 'boolean') base.autoSprintPush = parsed.autoSprintPush;
    if (typeof parsed.touchAdsToggle === 'boolean') base.touchAdsToggle = parsed.touchAdsToggle;
  } catch {
    // Ignore corrupt localStorage entries gracefully
  }
  return base;
}

export function saveControlsConfig(cfg) {
  try {
    window.localStorage?.setItem(STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function rebindAction(cfg, action, newCode) {
  if (!cfg.keybinds[action] || !newCode) return null;
  const prevCode = cfg.keybinds[action];
  let swappedWith = null;
  for (const [otherAction, otherCode] of Object.entries(cfg.keybinds)) {
    if (otherAction !== action && otherCode === newCode) {
      cfg.keybinds[otherAction] = prevCode;
      swappedWith = otherAction;
      break;
    }
  }
  cfg.keybinds[action] = newCode;
  saveControlsConfig(cfg);
  return swappedWith;
}

export function formatKeyCode(code) {
  if (!code) return '?';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const map = {
    ShiftLeft: 'L-SHIFT',
    ShiftRight: 'R-SHIFT',
    ControlLeft: 'L-CTRL',
    ControlRight: 'R-CTRL',
    Space: 'SPACE',
    ArrowUp: 'UP',
    ArrowDown: 'DOWN',
    ArrowLeft: 'LEFT',
    ArrowRight: 'RIGHT',
    Tab: 'TAB',
    Backquote: '~',
  };
  return map[code] || code.toUpperCase();
}

let observedTouchInput = false;
if (typeof window !== 'undefined') {
  window.addEventListener(
    'touchstart',
    () => {
      observedTouchInput = true;
    },
    { once: true, passive: true }
  );
}

export function isTouchDevice() {
  if (typeof window === 'undefined') return false;
  return Boolean(window.matchMedia?.('(pointer: coarse)').matches || observedTouchInput);
}
