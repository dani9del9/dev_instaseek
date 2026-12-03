// InstaSeek — barra de progreso para vídeos de Instagram
// La barra vive en una capa propia colgada de <body>, fuera del árbol de Instagram,
// así sus clics nunca llegan a los manejadores de Instagram (pausa, like, pasar story...).
(() => {
  'use strict';

  const SEEK_STEP = 5;        // segundos con ← / →
  const CLIP_REFRESH = 1000;  // ms entre recálculos de contenedores que recortan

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

  const GRAD = 'linear-gradient(90deg, #ffd400 0%, #ff7a00 20%, #ff2d75 42%, #c13cff 64%, #4f6bff 82%, #00d4ff 100%)';
  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; }

    .item { position: fixed; left: 0; top: 0; width: 0; height: 0; display: none; pointer-events: none; }
    .item.vis { display: block; }

    /* Panel: solo aparece con el ratón encima del vídeo */
    .panel {
      position: absolute; left: 14px; right: 14px; bottom: var(--lift, 56px); height: 44px;
      display: flex; align-items: center; gap: 12px; padding: 0 16px;
      border-radius: 16px;
      background:
        linear-gradient(rgba(18,12,30,.72), rgba(18,12,30,.72)) padding-box,
        ${GRAD} border-box;
      border: 2px solid transparent;
      backdrop-filter: blur(14px) saturate(1.5);
      -webkit-backdrop-filter: blur(14px) saturate(1.5);
      box-shadow: 0 8px 28px rgba(0,0,0,.45), 0 0 18px rgba(255,45,117,.35);
      opacity: 0; transform: translateY(8px) scale(.98);
      transition: opacity .18s ease, transform .18s ease;
      pointer-events: none;
      font: 700 13px/1 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      color: #fff; font-variant-numeric: tabular-nums;
      user-select: none; -webkit-user-select: none;
    }
    .item.open .panel { opacity: 1; transform: none; pointer-events: auto; }
    .item.small .panel { left: 8px; right: 8px; height: 38px; padding: 0 12px; gap: 8px; font-size: 11px; }
    .item.small .dur { display: none; }

    .cur, .dur { flex: none; min-width: 34px; text-align: center; }
    .cur { color: #ffd400; text-shadow: 0 0 8px rgba(255,212,0,.6); }
    .dur { color: #00d4ff; text-shadow: 0 0 8px rgba(0,212,255,.5); }

    .zone {
      position: relative; flex: 1; height: 100%;
      display: flex; align-items: center; cursor: pointer; touch-action: none;
    }
    .track {
      position: relative; width: 100%; height: 8px; border-radius: 99px;
      background: rgba(255,255,255,.18);
      transition: height .12s ease;
    }
    .zone:hover .track, .item.drag .track { height: 11px; }
    .buf, .ghost, .played { position: absolute; left: 0; top: 0; bottom: 0; width: 0; border-radius: 99px; }
    .buf { background: rgba(255,255,255,.22); }
    .ghost { background: rgba(255,255,255,.30); opacity: 0; transition: opacity .12s; }
    .zone:hover .ghost { opacity: 1; }
    .item.drag .ghost { opacity: 0; }
    .played {
      background: ${GRAD};
      background-size: var(--tw, 100px) 100%;
      box-shadow: 0 0 12px rgba(255,45,117,.7), 0 0 4px rgba(255,212,0,.6);
    }
    .thumb {
      position: absolute; top: 50%; left: 0; width: 20px; height: 20px; border-radius: 50%;
      background: radial-gradient(circle, #fff 0 38%, transparent 40%), ${GRAD};
      box-shadow: 0 0 0 3px #fff, 0 0 14px rgba(255,45,117,.9);
      transform: translate(-50%, -50%) scale(.8);
      transition: transform .12s ease;
    }
    .zone:hover .thumb, .item.drag .thumb { transform: translate(-50%, -50%) scale(1); }

    .tip {
      position: absolute; bottom: calc(100% + 6px); left: 0; transform: translateX(-50%);
      padding: 6px 9px; border-radius: 9px;
      background: linear-gradient(135deg, #ff7a00, #ff2d75 45%, #c13cff);
      color: #fff; font-size: 12px; white-space: nowrap;
      box-shadow: 0 4px 14px rgba(0,0,0,.4);
      opacity: 0; transition: opacity .12s; pointer-events: none;
    }
    .zone:hover .tip, .item.drag .tip { opacity: 1; }
  `;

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
    'touchstart', 'touchend', 'contextmenu', 'wheel', 'keydown']) {
    host.addEventListener(type, (e) => e.stopPropagation());
  }

  const mountHost = () => {
    if (document.body && host.parentNode !== document.body) document.body.appendChild(host);
  };

  // ---------- Controlador por vídeo ----------
  function create(video) {
    const item = document.createElement('div');
    item.className = 'item';
    item.innerHTML = `
      <div class="panel">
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
      </div>`;
    shadow.appendChild(item);

    const $ = (s) => item.querySelector(s);
    const zone = $('.zone'), track = $('.track');
    const buf = $('.buf'), ghost = $('.ghost'), played = $('.played'), thumb = $('.thumb');
    const cur = $('.cur'), dur = $('.dur'), tip = $('.tip');

    const ctrl = {
      video, item, dragging: false, pendingRatio: null,
      clips: [], clipsAt: 0, vis: null, last: {},
    };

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
    const queueSeek = (ratio) => { ctrl.pendingRatio = ratio; };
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
      const c = fmt(t), dd = fmt(d);
      if (ctrl.last.c !== c) { ctrl.last.c = c; cur.textContent = c; }
      if (ctrl.last.d !== dd) { ctrl.last.d = dd; dur.textContent = dd; }
      const b = video.buffered;
      let end = 0;
      for (let i = 0; i < b.length; i++) if (b.start(i) <= t + 0.5) end = Math.max(end, b.end(i));
      const bStr = ok ? clamp((end / d) * 100, 0, 100).toFixed(1) + '%' : '0%';
      if (ctrl.last.b !== bStr) { ctrl.last.b = bStr; buf.style.width = bStr; }
    };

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
      item.remove();
      if (hovered === ctrl) hovered = null;
    };
    return ctrl;
  }

  // ---------- Visibilidad real (Instagram recorta vídeos en carruseles) ----------
  function refreshClips(ctrl, now) {
    if (now - ctrl.clipsAt < CLIP_REFRESH) return;
    ctrl.clipsAt = now;
    const list = [];
    for (let el = ctrl.video.parentElement; el && el !== document.body; el = el.parentElement) {
      const cs = getComputedStyle(el);
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') list.push(el);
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

  // ---------- Bucle de pintado ----------
  function frame(now) {
    let newHover = null;
    for (const ctrl of controllers.values()) {
      ctrl.applySeek(now);
      refreshClips(ctrl, now);
      const vis = visibleRect(ctrl);
      const item = ctrl.item;
      if (!vis) {
        if (item.classList.contains('vis')) item.classList.remove('vis', 'open');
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
        item.style.setProperty('--lift', Math.round(clamp(vis.height * 0.12, 40, 80)) + 'px');
        played_bg(ctrl, vis.width);
      }
      const inside = mouseX >= vis.left && mouseX <= vis.right && mouseY >= vis.top && mouseY <= vis.bottom;
      if (inside) newHover = ctrl;
      item.classList.toggle('open', inside || ctrl.dragging);
      ctrl.renderProgress();
    }
    hovered = newHover;
    requestAnimationFrame(frame);
  }
  // el degradado se estira al ancho total, no al trozo reproducido
  function played_bg(ctrl, w) {
    ctrl.item.style.setProperty('--tw', Math.max(40, w - 150) + 'px');
  }
  requestAnimationFrame(frame);

  document.addEventListener('pointermove', (e) => { mouseX = e.clientX; mouseY = e.clientY; },
    { passive: true, capture: true });
  document.addEventListener('pointerleave', () => { mouseX = mouseY = -1; }, { passive: true });

  // ---------- ← / → saltan 5 s en el vídeo bajo el ratón ----------
  document.addEventListener('keydown', (e) => {
    if (!hovered || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const el = document.activeElement;
    if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
    const v = hovered.video;
    if (!isFinite(v.duration)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    v.currentTime = clamp(v.currentTime + (e.key === 'ArrowRight' ? SEEK_STEP : -SEEK_STEP), 0, v.duration);
  }, true);
})();
