// InstaSeek — barra de progreso para vídeos de Instagram
// La barra vive en una capa propia colgada de <body>, fuera del árbol de Instagram,
// así sus clics nunca llegan a los manejadores de Instagram (pausa, like, pasar story...).
(() => {
  'use strict';

  const SEEK_STEP = 5;        // segundos con ← / →
  const CLIP_REFRESH = 1000;  // ms entre recálculos de contenedores que recortan

  // ---------- Ajustes ----------
  const PRESETS = [
    { name: 'InstaSeek', c: ['#ffb347', '#ff5e8a', '#a35cff'] },
    { name: 'Instagram', c: ['#feda75', '#d62976', '#4f5bd5'] },
    { name: 'Fuego',     c: ['#ffd400', '#ff5f00', '#e8003c'] },
    { name: 'Océano',    c: ['#00d4ff', '#0077ff', '#7b2ff7'] },
    { name: 'Lima',      c: ['#d4fc79', '#3ad29f', '#00a1ff'] },
    { name: 'Neón',      c: ['#00ffa3', '#00d4ff', '#ff00e5'] },
    { name: 'Atardecer', c: ['#fbd786', '#f7797d', '#c471ed'] },
    { name: 'Hielo',     c: ['#e0f7ff', '#7dd3fc', '#6366f1'] },
  ];
  const SPEEDS = [0.5, 1, 1.25, 1.75, 2];
  const DEFAULTS = { infinite: false, colors: PRESETS[0].c.slice(), speed: 1 };
  const fmtSpeed = (v) => String(v).replace('.', ',') + 'x';
  const settings = { ...DEFAULTS, colors: DEFAULTS.colors.slice() };
  const storage = (globalThis.chrome && chrome.storage && chrome.storage.local) || null;

  const controllers = new Map(); // video -> ctrl
  let hovered = null;
  let mouseX = -1, mouseY = -1;

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const fmt = (s) => {
    if (!isFinite(s) || s < 0) s = 0;
    s = Math.floor(s);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
  };

  const GRAD = 'linear-gradient(90deg, var(--g1), var(--g2) 55%, var(--g3))';
  const CSS = `
    :host { all: initial; --g1: #ffb347; --g2: #ff5e8a; --g3: #a35cff; }
    * { box-sizing: border-box; }
    button { font: inherit; color: inherit; -webkit-appearance: none; appearance: none; background-origin: border-box; }

    .item { position: fixed; left: 0; top: 0; width: 0; height: 0; display: none; pointer-events: none;
      font: 600 12px/1 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #fff; }
    .item.vis { display: block; }

    /* ---------- Barra ---------- */
    .panel {
      position: absolute; left: 10px; right: 10px; bottom: var(--lift, 48px); height: 38px;
      display: flex; align-items: center; gap: 10px; padding: 0 6px 0 14px;
      border-radius: 14px;
      background: rgba(20, 16, 32, .62);
      backdrop-filter: blur(12px) saturate(1.4);
      -webkit-backdrop-filter: blur(12px) saturate(1.4);
      border: 1px solid rgba(255,255,255,.10);
      box-shadow: 0 6px 24px rgba(0,0,0,.35);
      opacity: 0; transform: translateY(6px);
      transition: opacity .18s ease, transform .18s ease;
      pointer-events: none;
      font-variant-numeric: tabular-nums;
      user-select: none; -webkit-user-select: none;
    }
    .item.open .panel { opacity: 1; transform: none; pointer-events: auto; }
    .item.opts .panel { opacity: 0; pointer-events: none; }
    .item.small .panel { left: 6px; right: 6px; height: 32px; padding: 0 4px 0 10px; gap: 8px; font-size: 11px; }
    .item.small .dur { display: none; }

    .cur, .dur { flex: none; min-width: 32px; text-align: center; opacity: .95; }
    .dur { opacity: .6; }

    .zone {
      position: relative; flex: 1; height: 100%;
      display: flex; align-items: center; cursor: pointer; touch-action: none;
    }
    .track {
      position: relative; width: 100%; height: 5px; border-radius: 99px;
      background: rgba(255,255,255,.16);
      transition: height .12s ease;
    }
    .zone:hover .track, .item.drag .track { height: 7px; }
    .buf, .ghost, .played { position: absolute; left: 0; top: 0; bottom: 0; width: 0; border-radius: 99px; }
    .buf { background: rgba(255,255,255,.22); }
    .ghost { background: rgba(255,255,255,.28); opacity: 0; transition: opacity .12s; }
    .zone:hover .ghost { opacity: 1; }
    .item.drag .ghost { opacity: 0; }
    .played {
      background: ${GRAD};
      background-size: var(--tw, 100px) 100%;
      box-shadow: 0 0 10px color-mix(in srgb, var(--g2) 55%, transparent);
    }
    .thumb {
      position: absolute; top: 50%; left: 0; width: 15px; height: 15px; border-radius: 50%;
      background: #fff;
      box-shadow: 0 0 0 4px color-mix(in srgb, var(--g2) 35%, transparent), 0 2px 6px rgba(0,0,0,.4);
      transform: translate(-50%, -50%) scale(.75);
      transition: transform .12s ease;
    }
    .zone:hover .thumb, .item.drag .thumb { transform: translate(-50%, -50%) scale(1); }

    .tip {
      position: absolute; bottom: calc(100% + 4px); left: 0; transform: translateX(-50%);
      padding: 5px 8px; border-radius: 8px;
      background: var(--g1);
      color: var(--g1t, #fff); font-size: 11px; white-space: nowrap;
      box-shadow: 0 4px 12px rgba(0,0,0,.35);
      opacity: 0; transition: opacity .12s; pointer-events: none;
    }
    .zone:hover .tip, .item.drag .tip { opacity: 1; }

    .pp {
      flex: none; width: 28px; height: 28px; margin-left: -8px; border-radius: 9px; border: 0; padding: 0;
      display: grid; place-items: center; cursor: pointer;
      background: transparent; color: #fff;
      transition: background .15s, transform .1s;
    }
    .pp:hover { background: rgba(255,255,255,.12); }
    .pp:active { transform: scale(.9); }
    .pp svg { width: 16px; height: 16px; display: block; fill: currentColor; }
    .pp .i-play { display: none; }
    .pp.paused .i-play { display: block; }
    .pp.paused .i-pause { display: none; }
    .item.small .pp { width: 24px; height: 24px; margin-left: -6px; }
    .spd { position: relative; flex: none; }
    .spdb {
      height: 22px; min-width: 38px; padding: 0 7px; border-radius: 7px; cursor: pointer;
      border: 1px solid rgba(255,255,255,.18); background: rgba(255,255,255,.06);
      font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums;
      transition: background .15s, border-color .15s;
    }
    .spdb:hover, .spd.open .spdb { background: rgba(255,255,255,.14); }
    .spdb.fast { border-color: transparent; background: var(--g1); color: var(--g1t, #fff); }
    .menu {
      position: absolute; right: 0; bottom: calc(100% + 12px); min-width: 92px;
      display: none; flex-direction: column; gap: 2px; padding: 6px;
      border-radius: 12px; background: rgba(24, 20, 38, .92);
      border: 1px solid rgba(255,255,255,.12);
      box-shadow: 0 10px 30px rgba(0,0,0,.5);
      backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
    }
    .spd.open .menu { display: flex; animation: pop .15s ease; }
    .mlbl { font-size: 10px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase;
      opacity: .5; padding: 4px 8px 6px; }
    .opt {
      border: 0; border-radius: 8px; padding: 8px 10px; text-align: left; cursor: pointer;
      background: transparent; font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums;
    }
    .opt:hover { background: rgba(255,255,255,.10); }
    .opt.sel { background: var(--g1); color: var(--g1t, #fff); }
    .item.small .spdb { min-width: 32px; padding: 0 5px; font-size: 10px; }
    /* Botoncito del modo infinito: encima de la barra, a la derecha */
    .infchip {
      position: absolute; right: 10px; bottom: calc(var(--lift, 48px) + 38px + 8px);
      height: 28px; min-width: 40px; padding: 0 10px; border-radius: 10px; cursor: pointer;
      display: none; align-items: center; justify-content: center;
      background: rgba(20, 16, 32, .62);
      backdrop-filter: blur(12px) saturate(1.4); -webkit-backdrop-filter: blur(12px) saturate(1.4);
      border: 1px solid rgba(255,255,255,.10);
      box-shadow: 0 4px 16px rgba(0,0,0,.35);
      opacity: 0; transform: translateY(6px);
      transition: opacity .18s ease, transform .18s ease, background .15s;
      pointer-events: none;
    }
    .infchip span {
      font-size: 20px; line-height: 1; font-weight: 700;
      background: ${GRAD}; -webkit-background-clip: text; background-clip: text; color: transparent;
    }
    .infchip:hover { background: rgba(40, 32, 60, .8); }
    .infchip:hover span { opacity: .7; }
    :host(.infinite) .infchip { display: flex; }
    .item.open .infchip { opacity: 1; transform: none; pointer-events: auto; }
    .item.opts .infchip { opacity: 0; pointer-events: none; }
    .item.small .infchip { right: 6px; bottom: calc(var(--lift, 48px) + 32px + 6px); height: 24px; min-width: 34px; }
    .item.small .infchip span { font-size: 17px; }
    .fs {
      flex: none; width: 28px; height: 28px; border-radius: 9px; border: 0; padding: 0;
      display: grid; place-items: center; cursor: pointer;
      background: transparent; color: rgba(255,255,255,.8);
      transition: background .15s, color .15s, transform .12s;
    }
    .fs:hover { background: rgba(255,255,255,.12); color: #fff; transform: scale(1.08); }
    .fs svg { width: 17px; height: 17px; display: block; }
    .fs .i-off { display: none; }
    .fs.on .i-on { display: none; }
    .fs.on .i-off { display: block; }
    .item.small .fs { width: 24px; height: 24px; }
    .gear {
      flex: none; width: 28px; height: 28px; border-radius: 9px; border: 0; padding: 0;
      display: grid; place-items: center; cursor: pointer;
      background: transparent; color: rgba(255,255,255,.75);
      transition: background .15s, color .15s, transform .3s;
    }
    .gear:hover { background: rgba(255,255,255,.12); color: #fff; transform: rotate(45deg); }
    .gear svg { width: 17px; height: 17px; display: block; }
    .item.small .gear { width: 24px; height: 24px; }

    /* ---------- Panel de opciones ---------- */
    .ov {
      position: absolute; inset: 0; display: none; place-items: center; padding: 12px;
      background: rgba(10, 8, 18, .55);
      backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px);
      pointer-events: auto; overflow: auto;
    }
    .item.opts .ov { display: grid; animation: fade .15s ease; }
    @keyframes fade { from { opacity: 0 } to { opacity: 1 } }
    .card {
      width: min(320px, 100%); border-radius: 18px; padding: 20px;
      background: rgba(24, 20, 38, .78);
      border: 1px solid rgba(255,255,255,.12);
      box-shadow: 0 12px 40px rgba(0,0,0,.5);
      display: flex; flex-direction: column; gap: 22px;
      animation: pop .18s ease;
    }
    @keyframes pop { from { transform: translateY(8px) scale(.97); opacity: 0 } to { transform: none; opacity: 1 } }
    .head { display: flex; align-items: center; justify-content: space-between; }
    .title { font-size: 14px; font-weight: 700; }
    .title span { background: ${GRAD}; -webkit-background-clip: text; background-clip: text; color: transparent; }
    .x { width: 26px; height: 26px; border: 0; border-radius: 8px; background: rgba(255,255,255,.08);
      cursor: pointer; font-size: 14px; line-height: 1; }
    .x:hover { background: rgba(255,255,255,.16); }

    .sec { display: flex; flex-direction: column; gap: 14px; }
    .lbl { font-size: 11px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; opacity: .55; }

    .row { display: flex; align-items: center; justify-content: space-between; gap: 10px; cursor: pointer; }
    .row .txt b { display: block; font-size: 13px; margin-bottom: 6px; }
    .row .txt small { font-size: 11px; font-weight: 500; opacity: .6; line-height: 1.3; }
    .sw { flex: none; position: relative; width: 38px; height: 22px; border-radius: 99px;
      background: rgba(255,255,255,.18); transition: background .2s; }
    .sw::after { content: ''; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%;
      background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.4); transition: transform .2s; }
    .sw.on { background: ${GRAD}; }
    .sw.on::after { transform: translateX(16px); }

    .preview { height: 8px; border-radius: 99px; background: ${GRAD};
      box-shadow: 0 0 12px color-mix(in srgb, var(--g2) 50%, transparent); }
    .pickers { display: flex; gap: 10px; }
    .pick { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 7px;
      font-size: 10px; font-weight: 600; opacity: .85; }
    .pick input { width: 100%; height: 30px; padding: 0; border: 1px solid rgba(255,255,255,.18);
      border-radius: 8px; background: none; cursor: pointer; }
    .pick input::-webkit-color-swatch-wrapper { padding: 2px; }
    .pick input::-webkit-color-swatch { border: 0; border-radius: 6px; }
    .pick input::-moz-color-swatch { border: 0; border-radius: 6px; }
    .presets { display: flex; justify-content: space-between; align-items: center; width: 100%; }
    .pre {
      -webkit-appearance: none; appearance: none; display: block;
      width: 26px; height: 26px; flex: none; margin: 0; padding: 0;
      border: 0; outline: 0; border-radius: 50%; cursor: pointer;
      background-origin: border-box; background-clip: border-box;
      box-shadow: 0 2px 6px rgba(0,0,0,.45);
      transition: transform .12s, box-shadow .12s;
    }
    .pre:hover { transform: scale(1.15); }
    .pre.sel { box-shadow: 0 0 0 2px rgba(24,20,38,1), 0 0 0 4px #fff, 0 2px 6px rgba(0,0,0,.45); }
    .item.small .pre { width: 22px; height: 22px; }

    .copy {
      border: 0; border-radius: 11px; padding: 11px; cursor: pointer;
      background: ${GRAD}; color: #fff; font-size: 13px; font-weight: 700;
      display: flex; align-items: center; justify-content: center; gap: 8px;
      box-shadow: 0 4px 14px color-mix(in srgb, var(--g2) 40%, transparent);
      text-shadow: 0 1px 2px rgba(0,0,0,.3);
      transition: filter .15s, transform .1s;
    }
    .copy:hover { filter: brightness(1.08); }
    .copy:active { transform: scale(.98); }
    .copy svg { width: 15px; height: 15px; }

    .toast {
      position: absolute; left: 50%; top: 16px; transform: translate(-50%, -6px);
      padding: 8px 12px; border-radius: 10px; background: rgba(20,16,32,.9);
      border: 1px solid rgba(255,255,255,.12); font-size: 12px; white-space: nowrap;
      opacity: 0; transition: opacity .2s, transform .2s; pointer-events: none;
    }
    .toast.show { opacity: 1; transform: translate(-50%, 0); }
  `;

  const GEAR_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`;
  const FS_ON_SVG = `<svg class="i-on" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/></svg>`;
  const FS_OFF_SVG = `<svg class="i-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4v4a1 1 0 0 1-1 1H4M20 9h-4a1 1 0 0 1-1-1V4M15 20v-4a1 1 0 0 1 1-1h4M4 15h4a1 1 0 0 1 1 1v4"/></svg>`;
  const LINK_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`;

  // ---------- Capa raíz ----------
  const host = document.createElement('div');
  host.setAttribute('data-instaseek', '');
  host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483646;';
  const shadow = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = CSS;
  shadow.appendChild(style);

  // Ningún evento de la barra debe salir hacia Instagram
  for (const type of ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup',
    'touchstart', 'touchend', 'contextmenu', 'wheel', 'keydown', 'keyup', 'input', 'change']) {
    host.addEventListener(type, (e) => e.stopPropagation());
  }

  // En pantalla completa la capa tiene que ir DENTRO del elemento a pantalla completa,
  // si no, el navegador no la pinta encima.
  const fsElement = () => {
    const fe = document.fullscreenElement;
    return fe && fe.tagName !== 'VIDEO' ? fe : null;
  };
  const mountHost = () => {
    const target = fsElement() || document.body;
    if (target && host.parentNode !== target) target.appendChild(host);
  };

  // ---------- Aplicar / guardar ajustes ----------
  function luminance(hex) {
    const n = parseInt(String(hex).replace('#', ''), 16);
    if (isNaN(n)) return 0;
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
      v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  }
  function applySettings() {
    const [a, b, c] = settings.colors;
    host.style.setProperty('--g1', a);
    host.style.setProperty('--g2', b);
    host.style.setProperty('--g3', c);
    // texto oscuro si el color 1 es claro, para que se lea
    host.style.setProperty('--g1t', luminance(a) > 0.4 ? '#1a1426' : '#fff');
    host.classList.toggle('infinite', !!settings.infinite);
    for (const ctrl of controllers.values()) ctrl.syncOptions();
  }
  function saveSettings() {
    applySettings();
    if (storage) storage.set({ instaseek: { infinite: settings.infinite, colors: settings.colors, speed: settings.speed } });
  }
  function loadFrom(obj) {
    if (!obj) return;
    if (typeof obj.infinite === 'boolean') settings.infinite = obj.infinite;
    if (Array.isArray(obj.colors) && obj.colors.length === 3) settings.colors = obj.colors.slice();
    if (SPEEDS.includes(obj.speed)) settings.speed = obj.speed;
  }
  if (storage) {
    storage.get('instaseek', (r) => { loadFrom(r && r.instaseek); applySettings(); });
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area === 'local' && ch.instaseek) { loadFrom(ch.instaseek.newValue); applySettings(); }
    });
  }

  // ---------- URL del reel ----------
  function reelUrl(video) {
    const canon = (type, id) => `https://www.instagram.com/${type === 'p' ? 'p' : 'reel'}/${id}/`;
    // 1) enlace /reel/ o /p/ dentro del bloque del propio vídeo (sin subir a contenedores con otros vídeos)
    for (let el = video.parentElement, i = 0; el && el !== document.body && i < 25; el = el.parentElement, i++) {
      if (el.querySelectorAll('video').length > 1) break;
      const links = el.querySelectorAll('a[href*="/reel/"], a[href*="/reels/"], a[href*="/p/"]');
      for (const a of links) {
        const m = a.getAttribute('href').match(/\/(reels?|p)\/([\w-]+)/);
        if (m) return canon(m[1], m[2]);
      }
    }
    // 2) la URL de la página (página de reels, post abierto...)
    const m = location.pathname.match(/\/(reels?|p)\/([\w-]+)/);
    if (m) return canon(m[1], m[2]);
    return location.href;
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (_) {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.cssText = 'position:fixed;opacity:0;';
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy'); ta.remove(); return ok;
    } catch (_) { return false; }
  }

  // ---------- Modo infinito ----------
  let lastAdvance = 0;
  const NEXT_RE = /(siguiente|next|suivant|próximo|proximo|successiv|nächst|volgende)/i;
  function findNextButton() {
    // barra de navegación de reels: [anterior, siguiente]
    for (const bar of document.querySelectorAll('[role="toolbar"]')) {
      const btns = bar.querySelectorAll('[role="button"], button');
      if (btns.length === 2 && /reel/i.test(bar.getAttribute('aria-label') || '')) return btns[1];
    }
    for (const b of document.querySelectorAll('[role="button"][aria-label], button[aria-label]')) {
      const l = b.getAttribute('aria-label');
      if (/reel/i.test(l) && NEXT_RE.test(l)) return b;
    }
    return null;
  }
  function goNext(ctrl) {
    const now = performance.now();
    if (now - lastAdvance < 2000) return;
    lastAdvance = now;
    // el reel siguiente es otro vídeo: salir de pantalla completa para que se vea
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    // 1) botón propio de Instagram "Ir al siguiente reel" (página de Reels)
    const nextBtn = findNextButton();
    if (nextBtn) { nextBtn.click(); return; }
    const cur = ctrl.video.getBoundingClientRect();
    // siguiente vídeo por debajo del actual
    let best = null, bestTop = Infinity;
    for (const v of document.querySelectorAll('video')) {
      if (v === ctrl.video) continue;
      const r = v.getBoundingClientRect();
      if (r.width < 80 || r.height < 80) continue;
      if (r.top > cur.top + 20 && r.top < bestTop) { best = v; bestTop = r.top; }
    }
    if (best) { best.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    // si no está cargado aún: desplazar el contenedor que hace scroll
    for (let el = ctrl.video.parentElement; el && el !== document.documentElement; el = el.parentElement) {
      const cs = getComputedStyle(el);
      if (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 10) {
        el.scrollBy({ top: el.clientHeight, behavior: 'smooth' });
        return;
      }
    }
    window.scrollBy({ top: innerHeight * 0.9, behavior: 'smooth' });
  }

  // ---------- Controlador por vídeo ----------
  function create(video) {
    const item = document.createElement('div');
    item.className = 'item';
    item.innerHTML = `
      <div class="panel">
        <button class="pp" title="Reproducir / pausar">
          <svg class="i-pause" viewBox="0 0 24 24"><rect x="6" y="4.5" width="4.2" height="15" rx="1.3"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.3"/></svg>
          <svg class="i-play" viewBox="0 0 24 24"><path d="M8 5.2v13.6a1 1 0 0 0 1.5.86l11-6.8a1 1 0 0 0 0-1.72l-11-6.8A1 1 0 0 0 8 5.2z"/></svg>
        </button>
        <span class="cur">0:00</span>
        <div class="zone">
          <div class="track">
            <div class="buf"></div>
            <div class="ghost"></div>
            <div class="played"></div>
            <div class="thumb"></div>
          </div>
          <div class="tip">0:00</div>
        </div>
        <span class="dur">0:00</span>
        <div class="spd">
          <button class="spdb" title="Velocidad de reproducción">1x</button>
          <div class="menu">
            <div class="mlbl">Velocidad</div>
            ${SPEEDS.slice().reverse().map((v) => `<button class="opt" data-v="${v}">${fmtSpeed(v)}</button>`).join('')}
          </div>
        </div>
        <button class="fs" title="Pantalla completa">${FS_ON_SVG}${FS_OFF_SVG}</button>
        <button class="gear" title="Opciones de InstaSeek">${GEAR_SVG}</button>
      </div>
      <button class="infchip" title="Modo infinito activado · pulsa para desactivarlo"><span>∞</span></button>
      <div class="ov">
        <div class="card">
          <div class="head">
            <div class="title"><span>InstaSeek</span> · Opciones</div>
            <button class="x" title="Cerrar">✕</button>
          </div>
          <div class="row" data-act="inf">
            <div class="txt"><b>Modo infinito</b><small>Al terminar un reel pasa al siguiente automáticamente</small></div>
            <div class="sw"></div>
          </div>
          <div class="sec">
            <div class="lbl">Colores de la barra</div>
            <div class="preview"></div>
            <div class="pickers">
              <label class="pick"><input type="color" data-i="0">Inicio</label>
              <label class="pick"><input type="color" data-i="1">Medio</label>
              <label class="pick"><input type="color" data-i="2">Fin</label>
            </div>
            <div class="presets">
              ${PRESETS.map((p, i) => `<button class="pre" data-p="${i}" title="${p.name}"
                style="background:linear-gradient(135deg,${p.c[0]},${p.c[1]},${p.c[2]})"></button>`).join('')}
            </div>
          </div>
          <button class="copy">${LINK_SVG} Copiar URL del reel</button>
        </div>
      </div>
      <div class="toast"></div>`;
    shadow.appendChild(item);

    const $ = (s) => item.querySelector(s);
    const zone = $('.zone'), track = $('.track');
    const buf = $('.buf'), ghost = $('.ghost'), played = $('.played'), thumb = $('.thumb');
    const cur = $('.cur'), dur = $('.dur'), tip = $('.tip');
    // --- pantalla completa ---
    const fsBtn = $('.fs');
    fsBtn.addEventListener('click', (e) => {
      e.preventDefault();
      if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return; }
      // se pone a pantalla completa el contenedor del vídeo, no el <video>,
      // para que la barra se siga viendo encima
      const target = video.parentElement;
      if (target && target.requestFullscreen) target.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
    });
    item._fsBtn = fsBtn;

    const pp = $('.pp');
    pp.addEventListener('click', (e) => {
      e.preventDefault();
      if (video.paused) video.play().catch(() => {});
      else video.pause();
    });
    const ov = $('.ov'), sw = $('.sw'), toast = $('.toast');
    const pickers = [...item.querySelectorAll('.pick input')];
    const presetBtns = [...item.querySelectorAll('.pre')];

    const ctrl = {
      video, item, dragging: false, pendingRatio: null, optsOpen: false,
      clips: [], clipsAt: 0, last: {}, prevT: 0, userSeekAt: 0,
    };

    // --- velocidad ---
    const spd = $('.spd'), spdb = $('.spdb');
    const optBtns = [...item.querySelectorAll('.opt')];
    ctrl.menuOpen = false;
    ctrl.setMenu = (open) => { ctrl.menuOpen = open; spd.classList.toggle('open', open); };
    spdb.addEventListener('click', (e) => { e.preventDefault(); ctrl.setMenu(!ctrl.menuOpen); });
    optBtns.forEach((b) => b.addEventListener('click', () => {
      settings.speed = +b.dataset.v;
      ctrl.setMenu(false);
      saveSettings();
    }));
    // clic en cualquier otro sitio de la barra cierra el menú
    item.addEventListener('pointerdown', (e) => {
      if (ctrl.menuOpen && !e.composedPath().includes(spd)) ctrl.setMenu(false);
    });
    ctrl.syncSpeed = () => {
      spdb.textContent = fmtSpeed(settings.speed);
      spdb.classList.toggle('fast', settings.speed !== 1);
      optBtns.forEach((b) => b.classList.toggle('sel', +b.dataset.v === settings.speed));
    };

    // --- opciones ---
    ctrl.syncOptions = () => {
      ctrl.syncSpeed();
      sw.classList.toggle('on', !!settings.infinite);
      pickers.forEach((inp, i) => { if (inp.value !== settings.colors[i]) inp.value = settings.colors[i]; });
      presetBtns.forEach((b, i) => {
        const p = PRESETS[i].c;
        b.classList.toggle('sel', p.every((c, j) => c.toLowerCase() === settings.colors[j].toLowerCase()));
      });
    };
    // Al abrir opciones se pausa el vídeo; al cerrar sigue si estaba reproduciéndose
    let resumeAfterOpts = false;
    const setOpts = (open, resume = true) => {
      if (open === ctrl.optsOpen) return;
      ctrl.optsOpen = open;
      item.classList.toggle('opts', open);
      if (open) {
        ctrl.syncOptions();
        resumeAfterOpts = !video.paused;
        video.pause();
      } else if (resumeAfterOpts) {
        resumeAfterOpts = false;
        if (resume && video.isConnected) video.play().catch(() => {});
      }
    };
    ctrl.setOpts = setOpts;
    $('.gear').addEventListener('click', (e) => { e.preventDefault(); setOpts(true); });
    $('.x').addEventListener('click', () => setOpts(false));
    ov.addEventListener('click', (e) => { if (e.target === ov) setOpts(false); });
    item.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpts(false); });
    $('.infchip').addEventListener('click', (e) => {
      e.preventDefault();
      settings.infinite = false;
      saveSettings();
      showToast('Modo infinito desactivado');
    });
    $('[data-act="inf"]').addEventListener('click', () => {
      settings.infinite = !settings.infinite;
      saveSettings();
      showToast(settings.infinite ? '∞ Modo infinito activado' : 'Modo infinito desactivado');
    });
    pickers.forEach((inp) => {
      inp.addEventListener('input', () => {
        settings.colors[+inp.dataset.i] = inp.value;
        applySettings();
      });
      inp.addEventListener('change', saveSettings);
    });
    presetBtns.forEach((b) => b.addEventListener('click', () => {
      settings.colors = PRESETS[+b.dataset.p].c.slice();
      saveSettings();
    }));
    $('.copy').addEventListener('click', async () => {
      const url = reelUrl(video);
      const ok = await copyText(url);
      showToast(ok ? '✓ URL copiada' : 'No se pudo copiar');
    });
    let toastTimer = 0;
    const showToast = (msg) => {
      toast.textContent = msg;
      toast.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toast.classList.remove('show'), 1600);
    };

    // --- barra ---
    const ratioAt = (x) => {
      const r = track.getBoundingClientRect();
      return r.width ? clamp((x - r.left) / r.width, 0, 1) : 0;
    };

    const showTip = (x) => {
      const ratio = ratioAt(x);
      const w = track.getBoundingClientRect().width;
      tip.textContent = fmt(ratio * (video.duration || 0));
      const half = (tip.offsetWidth || 36) / 2;
      tip.style.left = clamp(ratio * w, half - 6, w - half + 6) + 'px';
      ghost.style.width = ratio * 100 + '%';
    };

    // Se aplica en el siguiente frame para no saturar el decodificador
    const queueSeek = (ratio) => { ctrl.pendingRatio = ratio; ctrl.userSeekAt = performance.now(); };
    ctrl.lastSeek = 0;
    ctrl.applySeek = (now) => {
      if (ctrl.pendingRatio == null) return;
      // arrastrando: como mucho un salto cada 120 ms (Instagram carga el vídeo por trozos)
      if (ctrl.dragging && now - ctrl.lastSeek < 120) return;
      if (ctrl.dragging && video.seeking) return;
      ctrl.lastSeek = now;
      const d = video.duration;
      if (isFinite(d) && d > 0) {
        const t = ctrl.pendingRatio * d;
        if (ctrl.dragging && typeof video.fastSeek === 'function') video.fastSeek(t);
        else video.currentTime = t;
      }
      ctrl.pendingRatio = null;
    };

    ctrl.renderProgress = () => {
      const d = video.duration;
      const ok = isFinite(d) && d > 0;
      const t = ctrl.dragging && ctrl.dragRatio != null && ok ? ctrl.dragRatio * d : video.currentTime;
      const p = ok ? clamp((t / d) * 100, 0, 100) : 0;
      const pStr = p.toFixed(2) + '%';
      if (ctrl.last.p !== pStr) {
        ctrl.last.p = pStr;
        played.style.width = pStr;
        thumb.style.left = pStr;
      }
      if (ctrl.last.paused !== video.paused) {
        ctrl.last.paused = video.paused;
        pp.classList.toggle('paused', video.paused);
        pp.title = video.paused ? 'Reproducir' : 'Pausar';
      }
      const c = fmt(t), dd = fmt(d);
      if (ctrl.last.c !== c) { ctrl.last.c = c; cur.textContent = c; }
      if (ctrl.last.d !== dd) { ctrl.last.d = dd; dur.textContent = dd; }
      const b = video.buffered;
      let end = 0;
      for (let i = 0; i < b.length; i++) if (b.start(i) <= t + 0.5) end = Math.max(end, b.end(i));
      const bStr = ok ? clamp((end / d) * 100, 0, 100).toFixed(1) + '%' : '0%';
      if (ctrl.last.b !== bStr) { ctrl.last.b = bStr; buf.style.width = bStr; }
    };

    // Detecta el final del vídeo (Instagram los pone en bucle, así que no siempre salta "ended")
    ctrl.checkLoop = (now) => {
      const d = video.duration, t = video.currentTime;
      const prev = ctrl.prevT;
      ctrl.prevT = t;
      if (!settings.infinite || ctrl.dragging || ctrl.optsOpen) return;
      if (!isFinite(d) || d < 2 || video.paused) return;
      if (now - ctrl.userSeekAt < 1500) return;
      if (prev > d - 0.8 && t < 0.8) goNext(ctrl);
    };
    const onEnded = () => { if (settings.infinite && !ctrl.optsOpen) goNext(ctrl); };
    video.addEventListener('ended', onEnded);

    zone.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      zone.setPointerCapture(e.pointerId);
      ctrl.dragging = true;
      item.classList.add('drag');
      ctrl.dragRatio = ratioAt(e.clientX);
      queueSeek(ctrl.dragRatio);
      showTip(e.clientX);
    });
    zone.addEventListener('pointermove', (e) => {
      showTip(e.clientX);
      if (ctrl.dragging) {
        ctrl.dragRatio = ratioAt(e.clientX);
        queueSeek(ctrl.dragRatio);
      }
    });
    const endDrag = (e) => {
      if (!ctrl.dragging) return;
      // salto final exacto (fastSeek puede quedarse en un keyframe)
      const d = video.duration;
      if (isFinite(d) && d > 0 && ctrl.dragRatio != null) video.currentTime = ctrl.dragRatio * d;
      ctrl.userSeekAt = performance.now();
      ctrl.dragging = false;
      ctrl.dragRatio = null;
      ctrl.pendingRatio = null;
      item.classList.remove('drag');
      try { zone.releasePointerCapture(e.pointerId); } catch (_) {}
    };
    zone.addEventListener('pointerup', endDrag);
    zone.addEventListener('pointercancel', endDrag);
    zone.addEventListener('lostpointercapture', endDrag);

    ctrl.destroy = () => {
      video.removeEventListener('ended', onEnded);
      item.remove();
      if (hovered === ctrl) hovered = null;
    };
    ctrl.syncOptions();
    return ctrl;
  }

  // ---------- Visibilidad real (Instagram recorta vídeos en carruseles) ----------
  function refreshClips(ctrl, now) {
    if (now - ctrl.clipsAt < CLIP_REFRESH) return;
    ctrl.clipsAt = now;
    const list = [];
    const fe = fsElement();
    for (let el = ctrl.video.parentElement; el && el !== document.body; el = el.parentElement) {
      const cs = getComputedStyle(el);
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') list.push(el);
      if (el === fe) break; // lo de fuera de la pantalla completa no recorta
    }
    ctrl.clips = list;
  }

  function visibleRect(ctrl) {
    const r = ctrl.video.getBoundingClientRect();
    if (r.width < 80 || r.height < 60) return null;
    let L = Math.max(r.left, 0), T = Math.max(r.top, 0);
    let R = Math.min(r.right, innerWidth), B = Math.min(r.bottom, innerHeight);
    for (const el of ctrl.clips) {
      const c = el.getBoundingClientRect();
      L = Math.max(L, c.left); T = Math.max(T, c.top);
      R = Math.min(R, c.right); B = Math.min(B, c.bottom);
    }
    const w = R - L, h = B - T;
    // vecino de carrusel o casi fuera de pantalla: no mostrar
    if (w < r.width * 0.6 || h < 60) return null;
    return { left: L, top: T, width: w, height: h, bottom: B, right: R };
  }

  // ---------- Detección de vídeos ----------
  function scan() {
    mountHost();
    document.querySelectorAll('video').forEach((v) => {
      if (!controllers.has(v)) controllers.set(v, create(v));
    });
    for (const [v, ctrl] of controllers) {
      if (!v.isConnected) { ctrl.destroy(); controllers.delete(v); }
    }
  }

  let scanQueued = false;
  new MutationObserver(() => {
    if (scanQueued) return;
    scanQueued = true;
    setTimeout(() => { scanQueued = false; scan(); }, 150);
  }).observe(document.documentElement, { childList: true, subtree: true });
  scan();
  applySettings();

  // ---------- Pantalla completa ----------
  let fsSaved = null; // estilos originales para restaurarlos al salir
  document.addEventListener('fullscreenchange', () => {
    if (fsSaved) {
      fsSaved.el.style.background = fsSaved.bg;
      for (const [v, css] of fsSaved.videos) v.style.cssText = css;
      fsSaved = null;
    }
    const fe = fsElement();
    if (fe) {
      fsSaved = { el: fe, bg: fe.style.background, videos: [] };
      fe.style.background = '#000';
      // el vídeo entero a la vista, sin recortes
      for (const v of fe.querySelectorAll('video')) {
        fsSaved.videos.push([v, v.style.cssText]);
        v.style.width = '100%';
        v.style.height = '100%';
        v.style.objectFit = 'contain';
      }
    }
    mountHost();
    for (const ctrl of controllers.values()) { ctrl.clipsAt = 0; ctrl.last.pos = ''; }
  });

  // ---------- Bucle de pintado ----------
  function frame(now) {
    let newHover = null;
    for (const ctrl of controllers.values()) {
      ctrl.applySeek(now);
      ctrl.checkLoop(now);
      refreshClips(ctrl, now);
      const vis = visibleRect(ctrl);
      const item = ctrl.item;
      if (!vis) {
        if (item.classList.contains('vis')) item.classList.remove('vis', 'open');
        if (ctrl.menuOpen) ctrl.setMenu(false);
        if (ctrl.optsOpen) ctrl.setOpts(false, false);
        continue;
      }
      if (!item.classList.contains('vis')) item.classList.add('vis');
      const s = item.style;
      const key = `${vis.left}|${vis.top}|${vis.width}|${vis.height}`;
      if (ctrl.last.pos !== key) {
        ctrl.last.pos = key;
        s.left = vis.left + 'px'; s.top = vis.top + 'px';
        s.width = vis.width + 'px'; s.height = vis.height + 'px';
        item.classList.toggle('small', vis.width < 300);
        // más arriba que los botones y el texto de abajo de Instagram
        s.setProperty('--lift', Math.round(clamp(vis.height * 0.12, 40, 80)) + 'px');
        // el degradado se estira al ancho total, no al trozo reproducido
        s.setProperty('--tw', Math.max(40, vis.width - 150) + 'px');
      }
      const inside = mouseX >= vis.left && mouseX <= vis.right && mouseY >= vis.top && mouseY <= vis.bottom;
      if (inside) newHover = ctrl;
      if (!inside && ctrl.menuOpen) ctrl.setMenu(false);
      const isFs = !!document.fullscreenElement && document.fullscreenElement.contains(ctrl.video);
      if (ctrl.last.fs !== isFs) {
        ctrl.last.fs = isFs;
        item._fsBtn.classList.toggle('on', isFs);
        item._fsBtn.title = isFs ? 'Salir de pantalla completa' : 'Pantalla completa';
      }
      item.classList.toggle('open', inside || ctrl.dragging);
      // velocidad elegida (Instagram la resetea al cambiar de vídeo)
      if (Math.abs(ctrl.video.playbackRate - settings.speed) > 0.001) ctrl.video.playbackRate = settings.speed;
      ctrl.renderProgress();
    }
    hovered = newHover;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  document.addEventListener('pointermove', (e) => { mouseX = e.clientX; mouseY = e.clientY; },
    { passive: true, capture: true });
  document.addEventListener('pointerleave', () => { mouseX = mouseY = -1; }, { passive: true });

  // ---------- ← / → saltan 5 s en el vídeo bajo el ratón ----------
  document.addEventListener('keydown', (e) => {
    if (!hovered || hovered.optsOpen || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const el = document.activeElement;
    if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
    const v = hovered.video;
    if (!isFinite(v.duration)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    hovered.userSeekAt = performance.now();
    v.currentTime = clamp(v.currentTime + (e.key === 'ArrowRight' ? SEEK_STEP : -SEEK_STEP), 0, v.duration);
  }, true);
})();
