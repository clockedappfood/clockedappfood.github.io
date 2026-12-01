/* Clocked home page motion. No dependencies.
   Rule: scrub the travel, fire the events. Positions follow the scrollbar; the snap, count and stamp are short
   timed animations that fire when the scroll crosses a threshold, and reverse below it.
   Reduced motion (or any failure) leaves the static page, with every final state shown. */
(() => {
  const root = document.documentElement;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const ioCubic = t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const outCubic = t => 1 - Math.pow(1 - t, 3);
  const outQuad = t => 1 - (1 - t) * (1 - t);

  // The app's SwiftUI springs (response, dampingFraction), solved exactly.
  function spring(response, damping) {
    const w = 2 * Math.PI / response, zw = damping * w, wd = w * Math.sqrt(1 - damping * damping);
    const T = Math.log(500) / zw;
    const f = t => 1 - Math.exp(-zw * t) * (Math.cos(wd * t) + (zw / wd) * Math.sin(wd * t));
    return { duration: T, ease: p => (p >= 1 ? 1 : f(p * T)) };
  }
  const SNAP = spring(.28, .82), SETTLE = spring(.42, .88), STAMP = spring(.22, .62);
  const toLinear = (sp, n = 40) => 'linear(' + Array.from({ length: n + 1 }, (_, k) => +sp.ease(k / n).toFixed(4)).join(', ') + ')';
  try {
    if (CSS.supports('transition-timing-function', 'linear(0, 1)')) {
      [['snap', SNAP], ['settle', SETTLE], ['stamp', STAMP]].forEach(([n, sp]) => {
        root.style.setProperty(`--ease-${n}`, toLinear(sp));
        root.style.setProperty(`--dur-${n}`, Math.round(sp.duration * 1000) + 'ms');
      });
    }
  } catch (e) {}

  const mqReduce = matchMedia('(prefers-reduced-motion: reduce)');
  const mqPhone = matchMedia('(max-width: 859px)');
  const FULL = !mqReduce.matches && root.dataset.motion === 'full';
  window.ClockedMotion = true;

  // ---------- tiny animation loop ----------
  const tweens = new Set();
  const pins = [];
  let raf = 0;
  function frame(t) {
    raf = 0;
    tweens.forEach(tw => tw.step(t));
    pins.forEach(p => p.step(t));
    if (tweens.size || pins.some(p => p.moving)) raf = requestAnimationFrame(frame);
  }
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
  function tween(duration, ease, update, opts = {}) {
    const start = performance.now() + (opts.delay || 0) * 1000;
    const tw = {
      step(t) {
        if (t < start) return;
        const k = clamp((t - start) / (duration * 1000));
        update(ease(k), k);
        if (k >= 1) { tweens.delete(tw); if (opts.done) opts.done(); }
      },
      kill() { tweens.delete(tw); }
    };
    tweens.add(tw); kick();
    return tw;
  }
  function makePin(section, render) {
    const pin = {
      top: 0, len: 1, p: 0, target: 0, moving: false, last: 0,
      measure() { const r = section.getBoundingClientRect(); pin.top = r.top + scrollY; pin.len = Math.max(1, section.offsetHeight - innerHeight); },
      update() { pin.target = clamp((scrollY - pin.top) / pin.len); if (Math.abs(pin.target - pin.p) > 1e-4) { pin.moving = true; kick(); } },
      step(t) {
        if (!pin.moving) return;
        const dt = pin.last ? Math.min(64, t - pin.last) : 16;
        pin.last = t;
        pin.p += (pin.target - pin.p) * (1 - Math.exp(-dt / 90));
        if (Math.abs(pin.target - pin.p) < 1e-4) { pin.p = pin.target; pin.moving = false; pin.last = 0; }
        render(pin.p);
      },
      jump() { pin.p = pin.target; render(pin.p); }
    };
    pins.push(pin);
    return pin;
  }

  // ---------- odometer ----------
  function odo(tensEl, onesEl, arcEl, v) {
    const o = v % 10, t = Math.floor(v / 10) + Math.max(0, (v % 10) - 9);
    onesEl.style.transform = `translate3d(0, ${-o}em, 0)`;
    tensEl.style.transform = `translate3d(0, ${-t}em, 0)`;
    tensEl.parentNode.style.opacity = String(clamp(t * 1.2));
    if (arcEl) { arcEl.style.strokeDashoffset = (276.46 * (1 - v / 100)).toFixed(2); arcEl.style.opacity = v > .3 ? '1' : '0'; }
  }

  // ======================= The Clock =======================
  function clockSection() {
    const clock = $('#clock');
    if (!clock) return null;
    const stage = $('#stage'), card = $('#card'), jolt = $('#jolt'), ing = $('#ing'), scan = $('#scan');
    const heroCopy = $('#heroCopy'), steps = $('#steps'), railFill = $('#railFill');
    const stepEls = $$('.step', steps), railEls = $$('.rail li', steps);
    const cornersBox = $('#corners'), lockTag = $('#lockTag'), stamp = $('#stamp'), result = $('#result');
    const corners = ['tl', 'tr', 'br', 'bl'].map(k => ({
      k, el: $('.corner.' + k, cornersBox), lock: $('.corner.' + k + ' .lock', cornersBox),
      sx: (k === 'tl' || k === 'bl') ? -1 : 1, sy: (k === 'tl' || k === 'tr') ? -1 : 1, off: 0, tw: null
    }));
    const toks = $$('.tok', ing);
    const finds = {}; $$('#finds li').forEach(li => { finds[li.dataset.g] = li; });
    const sugarCount = $('#sugarCount');
    const odoT = $('#odoT'), odoO = $('#odoO'), arc = $('#ringArc');
    const SCORE = 14, LOOSE = 14, AT = { snap: .235, score: .62, stamp: .74 };
    const S = { snap: false, score: false, stamp: false, step: -1, countEnd: 0 };
    let G = null, countTw = null, stampTimer = 0, resultTw = null, stampTw = null;

    function boxIn(el) { let x = 0, y = 0, n = el; while (n && n !== stage) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; } return { x, y, w: el.offsetWidth, h: el.offsetHeight }; }
    const pad = (r, p) => ({ x: r.x - p, y: r.y - p, w: r.w + 2 * p, h: r.h + 2 * p });
    function measure() {
      const cs = corners[0].el.offsetWidth || 34;
      const lh = parseFloat(getComputedStyle(ing).lineHeight) || 16;
      G = { cs, start: pad(boxIn(card), cs * .5), end: pad(boxIn(ing), 13), ingH: ing.offsetHeight, toks: toks.map(t => t.offsetTop + lh * .6) };
      lockTag.style.transform = `translate3d(${G.end.x + cs + 6}px, ${G.end.y - 7}px, 0)`;
    }
    function placeCorners(r) {
      const s = G.cs;
      const P = { tl: [r.x, r.y], tr: [r.x + r.w - s, r.y], br: [r.x + r.w - s, r.y + r.h - s], bl: [r.x, r.y + r.h - s] };
      corners.forEach(c => { c.el.style.transform = `translate3d(${P[c.k][0]}px, ${P[c.k][1]}px, 0)`; });
      cornersBox.classList.add('ready');
    }
    function setLock(c, px) { c.off = px; c.lock.style.transform = `translate3d(${c.sx * px}px, ${c.sy * px}px, 0)`; }
    function lockTo(px, sp) {
      corners.forEach(c => {
        if (c.tw) c.tw.kill();
        if (!sp) { setLock(c, px); return; }
        const from = c.off;
        c.tw = tween(sp.duration, sp.ease, e => setLock(c, lerp(from, px, e)));
      });
    }
    function setStep(i) {
      S.step = i; steps.dataset.step = String(i);
      stepEls.forEach((el, k) => el.classList.toggle('on', k === i));
      railEls.forEach((el, k) => { el.classList.toggle('cur', k === i); el.classList.toggle('done', k < i); });
    }
    function updateFinds() {
      const n = {};
      toks.forEach(t => { if (t.classList.contains('on')) n[t.dataset.g] = (n[t.dataset.g] || 0) + 1; });
      Object.keys(finds).forEach(g => finds[g].classList.toggle('on', !!n[g]));
      sugarCount.textContent = '×' + Math.max(1, n.sugar || 0);
    }
    function doSnap(on) {
      S.snap = on;
      root.classList.toggle('locked', on);
      lockTo(on ? 0 : LOOSE, on ? SNAP : SETTLE);
    }
    function doScore(on) {
      S.score = on;
      if (countTw) { countTw.kill(); countTw = null; }
      if (resultTw) { resultTw.kill(); resultTw = null; }
      if (on) {
        result.classList.add('show');
        resultTw = tween(SETTLE.duration, SETTLE.ease, (e, k) => {
          result.style.opacity = String(clamp(k * 3));
          result.style.transform = `translate3d(0, ${28 * (1 - e)}px, 0)`;
        });
        odo(odoT, odoO, arc, 0);
        S.countEnd = performance.now() + 800;
        countTw = tween(.8, outQuad, e => odo(odoT, odoO, arc, e * SCORE), { done: () => result.classList.add('counted') });
      } else {
        result.classList.remove('counted');
        S.countEnd = 0;
        const from = parseFloat(result.style.opacity || '1');
        resultTw = tween(.16, x => x, (e) => { result.style.opacity = String(from * (1 - e)); }, {
          done: () => { if (!S.score) { result.classList.remove('show'); result.style.opacity = ''; result.style.transform = ''; odo(odoT, odoO, arc, 0); } }
        });
      }
    }
    function landStamp() {
      card.classList.remove('tense');
      stamp.classList.add('show');
      if (stampTw) stampTw.kill();
      stampTw = tween(STAMP.duration, STAMP.ease, (e, k) => {
        stamp.style.opacity = String(clamp(k * 4));
        stamp.style.transform = `rotate(${lerp(-4, -6, e)}deg) scale(${lerp(1.18, 1, e)})`;
      });
      tween(.12, x => x, (e, k) => { jolt.style.transform = `translate3d(0, ${2 * Math.sin(Math.PI * k)}px, 0)`; }, { done: () => { jolt.style.transform = ''; } });
    }
    function doStamp(on) {
      S.stamp = on;
      clearTimeout(stampTimer);
      root.classList.toggle('red', on);
      if (on) {
        card.classList.add('tense');
        const wait = Math.max(0, S.countEnd - performance.now()) + 120;
        stampTimer = setTimeout(landStamp, wait);
      } else {
        card.classList.remove('tense');
        if (stampTw) stampTw.kill();
        const from = parseFloat(stamp.style.opacity || '1');
        stampTw = tween(.16, x => x, e => { stamp.style.opacity = String(from * (1 - e)); stamp.style.transform = `rotate(-6deg) scale(${1 + .06 * e})`; }, {
          done: () => { if (!S.stamp) { stamp.classList.remove('show'); stamp.style.opacity = ''; stamp.style.transform = ''; } }
        });
      }
    }
    function render(p) {
      if (!G) measure();
      const phone = mqPhone.matches;
      const a = clamp(p / .1), b = phone ? 1 : clamp((p - .08) / .06);
      const c = outCubic(clamp(p / .2)), t = ioCubic(clamp((p - .04) / .18));
      heroCopy.style.opacity = String(1 - a);
      heroCopy.style.transform = `translate3d(0, ${-24 * a}px, 0)`;
      heroCopy.style.visibility = a >= 1 ? 'hidden' : '';
      steps.style.opacity = String(b);
      steps.style.transform = `translate3d(0, ${16 * (1 - b)}px, 0)`;
      card.style.transform = `rotate(${-1.5 * (1 - c)}deg) scale(${.965 + .035 * c})`;
      const s0 = G.start, e = G.end;
      placeCorners({ x: lerp(s0.x, e.x, t), y: lerp(s0.y, e.y, t), w: lerp(s0.w, e.w, t), h: lerp(s0.h, e.h, t) });
      railFill.style.transform = `scaleX(${clamp((p - .1) / .64)})`;
      const si = p < .25 ? 0 : p < .6 ? 1 : 2;
      if (si !== S.step) setStep(si);
      const y = clamp((p - .28) / .28) * G.ingH;
      scan.style.transform = `translate3d(0, ${y}px, 0)`;
      scan.classList.toggle('live', p > .272 && p < .566);
      let changed = false;
      toks.forEach((tk, k) => {
        const on = p >= .28 && y >= G.toks[k];
        if (on !== tk.classList.contains('on')) { tk.classList.toggle('on', on); changed = true; }
      });
      if (changed) updateFinds();
      if ((p >= AT.snap) !== S.snap) doSnap(p >= AT.snap);
      if ((p >= AT.score) !== S.score) doScore(p >= AT.score);
      if ((p >= AT.stamp) !== S.stamp) doStamp(p >= AT.stamp);
    }
    function staticFinal() {
      measure(); placeCorners(G.end); lockTo(0);
      toks.forEach(t => t.classList.add('on')); updateFinds(); setStep(2);
      root.classList.add('locked', 'red');
      result.classList.add('show', 'counted'); odo(odoT, odoO, arc, SCORE);
      stamp.classList.add('show');
    }
    return {
      full() { measure(); lockTo(LOOSE); odo(odoT, odoO, arc, 0); const pin = makePin(clock, render); pin.onResize = () => { measure(); render(pin.p); }; return pin; },
      staticFinal, resize() { measure(); placeCorners(G.end); }
    };
  }

  // ======================= Disguise Detector =======================
  function disguiseSection() {
    const sec = $('#disguise');
    if (!sec) return null;
    const panels = $$('.dpanel', sec), railEls = $$('.dis-rail li', sec), fill = $('#disFill');
    const grid = $('#grid100');
    if (grid && !grid.children.length) {
      for (let i = 0; i < 100; i++) { const c = document.createElement('i'); if (i < 2) { c.className = 'f'; c.style.setProperty('--k', String(i)); } grid.appendChild(c); }
    }
    let cur = -1, playTimer = 0;
    const ghosts = [];
    const clearGhosts = () => { while (ghosts.length) ghosts.pop().remove(); };
    function fly(panel, sources, targets, done) {
      const pr = panel.getBoundingClientRect();
      sources.forEach((src, i) => {
        const a = src.getBoundingClientRect(), b = (targets[i] || targets[0]).getBoundingClientRect();
        const g = src.cloneNode(true);
        g.classList.add('ghost');
        g.setAttribute('aria-hidden', 'true');
        Object.assign(g.style, { left: `${a.left - pr.left}px`, top: `${a.top - pr.top}px`, width: `${a.width}px`, height: `${a.height}px` });
        panel.appendChild(g); ghosts.push(g);
        const dx = (b.left + b.width / 2) - (a.left + a.width / 2), dy = (b.top + b.height / 2) - (a.top + a.height / 2);
        const last = i === sources.length - 1;
        tween(SETTLE.duration * 1.25, SETTLE.ease, (e, k) => {
          g.style.transform = `translate3d(${dx * e}px, ${dy * e}px, 0) scale(${lerp(1, .9, k)})`;
          g.style.opacity = String(1 - clamp((k - .7) / .3));
        }, { delay: i * .035, done: last ? done : undefined });
      });
    }
    function play(panel) {
      const kind = panel.dataset.play;
      panel.classList.remove('played');
      clearGhosts();
      if (kind === 'merge') fly(panel, $$('.chips .lchip.hl', panel), [$('.merged', panel)], () => { clearGhosts(); panel.classList.add('played'); });
      else if (kind === 'split') fly(panel, $$('.order li.s', panel), $$('.together .t-row', panel), () => { clearGhosts(); panel.classList.add('played'); });
      else panel.classList.add('played');
    }
    function setPanel(i) {
      if (i === cur) return;
      cur = i;
      clearTimeout(playTimer); clearGhosts();
      panels.forEach((p, k) => { p.classList.toggle('on', k === i); if (k !== i) p.classList.remove('played'); });
      railEls.forEach((el, k) => { el.classList.toggle('cur', k === i); el.classList.toggle('done', k < i); });
      playTimer = setTimeout(() => play(panels[i]), 140);
    }
    function render(p) {
      if (fill) fill.style.transform = `scaleX(${p})`;
      setPanel(Math.min(panels.length - 1, Math.floor(p * panels.length)));
    }
    return {
      full() { const pin = makePin(sec, render); render(0); pin.onResize = () => { cur = -1; render(pin.p); }; return pin; },
      staticFinal() { panels.forEach(p => p.classList.add('on', 'played')); }
    };
  }

  // ======================= Swaps, closer, reveals =======================
  function once(el, threshold, fn) {
    if (!el || !('IntersectionObserver' in window)) { if (el) fn(); return; }
    const io = new IntersectionObserver(entries => entries.forEach(en => { if (en.isIntersecting) { io.disconnect(); fn(); } }), { threshold });
    io.observe(el);
  }
  function swapsSection() {
    const sec = $('#swaps'), alt = $('#swapAlt');
    if (!sec || !alt) return;
    const T = $('#swapT'), O = $('#swapO'), A = $('#swapArc');
    alt.classList.remove('counted');
    odo(T, O, A, 0);
    once(sec, .45, () => {
      sec.classList.add('in');
      tween(.8, outQuad, e => odo(T, O, A, e * 78), { delay: .12, done: () => alt.classList.add('counted') });
    });
  }
  function closerSection() { const c = $('#closer'); once(c, .5, () => c.classList.add('in')); }
  function revealFallback() {
    let timeline = false;
    try { timeline = CSS.supports('animation-timeline: view()'); } catch (e) {}
    if (timeline) return;
    $$('.reveal-x').forEach(el => once(el, .35, () => el.classList.add('in')));
  }

  // ======================= boot =======================
  const clock = clockSection(), dis = disguiseSection();
  if (!FULL) {
    root.dataset.motion = 'reduced';
    const settleStatic = () => { if (clock) clock.staticFinal(); if (dis) dis.staticFinal(); };
    settleStatic();
    addEventListener('resize', () => { if (clock) clock.resize(); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (clock) clock.resize(); });
  } else {
    const live = [];
    if (clock) live.push(clock.full());
    if (dis) live.push(dis.full());
    swapsSection(); closerSection(); revealFallback();
    const refresh = () => { live.forEach(p => { p.measure(); if (p.onResize) p.onResize(); p.update(); }); };
    addEventListener('scroll', () => live.forEach(p => p.update()), { passive: true });
    let rt = 0;
    addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(refresh, 120); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(refresh);
    addEventListener('load', refresh);
    live.forEach(p => { p.measure(); p.update(); p.jump(); });
  }
  try { mqReduce.addEventListener('change', () => location.reload()); } catch (e) {}
})();
