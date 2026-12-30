/* Shared by every page: menu, number formatting, the click sound and the chart painter. */
(function () {
'use strict';
const $ = (s, r) => (r || document).querySelector(s);
const burger = $('.burger'), nav = $('.top nav');
if (burger) burger.addEventListener('click', () => { const o = nav.classList.toggle('open'); burger.setAttribute('aria-expanded', o); burger.textContent = o ? 'Close' : 'Menu'; });

const n2 = v => v === null || !isFinite(v) ? '–' : (Math.abs(v) < 0.005 ? '0.00' : v.toFixed(2).replace('-', '−'));
const nx = v => v === null || !isFinite(v) ? '–' : String(parseFloat(v.toFixed(2))).replace('-', '−');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const LEVEL = { green:'Green', amber:'Amber', red:'Red', none:'No reading' };

/* the project's own model and four other shapes of login trouble */
const PATTERNS = [
  { id:'brute',   name:'Brute force', src:'0.5*x^2 + 2*x + 5', what:'One account, guessed faster and faster. This is the project’s own function.' },
  { id:'burst',   name:'Credential stuffing', src:'4 + 36/(1 + exp(-2.2*(x - 3.5)))', what:'A list of leaked logins is fired all at once, then runs out.' },
  { id:'spray',   name:'Password spraying', src:'3 + 1.2*x', what:'One common password tried slowly across many accounts.' },
  { id:'blocked', name:'Attack that gets blocked', src:'4 + 18*x^2*exp(-x)', what:'A sharp start, then the lockout rule bites and the index falls.' },
  { id:'typos',   name:'Monday-morning typos', src:'8 + 3*sin(1.5*x)', what:'Nobody is attacking. People mistype passwords in waves.' }
];

/* one click per index unit, so the ear hears the rate of change */
const Click = (() => {
  let ctx = null, on = false;
  return {
    get on() { return on; },
    toggle() {
      on = !on;
      if (on) { try { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); ctx.resume(); } catch (e) { on = false; } }
      return on;
    },
    hit(level) {
      if (!on || !ctx) return;
      const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'square'; o.frequency.value = level === 'red' ? 1500 : level === 'amber' ? 1050 : 700;
      g.gain.setValueAtTime(0.09, t); g.gain.exponentialRampToValueAtTime(0.0008, t + 0.035);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.04);
    }
  };
})();
function soundButton(b) {
  const paint = () => { b.textContent = Click.on ? 'Sound on' : 'Sound off'; b.setAttribute('aria-pressed', Click.on); };
  b.addEventListener('click', () => { Click.toggle(); paint(); }); paint();
}

/* plays x from where it is to the end. o: {get,set,range,f,level,button,ms} */
function player(o) {
  let raf = 0, last = 0, count = 0;
  const label = () => { o.button.textContent = raf ? 'Pause' : 'Play the ' + nx(o.range()[1] - o.range()[0]) + ' minutes'; };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; label(); };
  const step = t => {
    const [a, b] = o.range(), dt = Math.min(60, t - last); last = t;
    const x = Math.min(b, o.get() + (b - a) * dt / (o.ms || 9000));
    const c = Math.floor(o.f(x)); if (c > count) Click.hit(o.level(x)); if (isFinite(c)) count = c;
    o.set(x);
    if (x >= b) stop(); else raf = requestAnimationFrame(step);
  };
  const start = () => { const [a, b] = o.range(); if (o.get() >= b - 1e-6) o.set(a); count = Math.floor(o.f(o.get())); last = performance.now(); raf = requestAnimationFrame(step); label(); };
  o.button.addEventListener('click', () => raf ? stop() : start());
  label();
  return { stop, start, label, get playing() { return !!raf; } };
}

/* ---------- chart painter ---------- */
function nice(raw) { const p = Math.pow(10, Math.floor(Math.log10(raw))), n = raw / p; return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * p; }
function ticks(a, b, n) { const s = nice((b - a) / n), out = []; for (let i = Math.ceil(a / s - 1e-9); i * s <= b + 1e-9; i++) out.push(+(i * s).toPrecision(10)); return out; }
/* y-range that ignores the spikes next to an asymptote */
function yRange(fs, a, b, must) {
  const v = []; fs.forEach(f => { for (let i = 0; i <= 300; i++) { const y = f(a + (b - a) * i / 300); if (isFinite(y)) v.push(y); } });
  if (!v.length) return [0, 1];
  v.sort((p, q) => p - q);
  let lo = v[0], hi = v[v.length - 1]; const q1 = v[Math.floor(v.length * .05)], q2 = v[Math.floor(v.length * .95)];
  if (hi - lo > 12 * Math.max(q2 - q1, 1e-9) && q2 > q1) { lo = q1 - (q2 - q1) * .3; hi = q2 + (q2 - q1) * .3; }
  (must || []).forEach(m => { lo = Math.min(lo, m); hi = Math.max(hi, m); });
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * .08; return [lo >= 0 && lo - pad < 0 ? 0 : lo - pad, hi + pad];
}
let uid = 0;
/* o: {h, x:[a,b], y:[lo,hi], curves:[{f,color,w,dash}], bands:[{from,to,color}], under(px,py), over(px,py), xlab:bool, right} */
function plot(svg, o) {
  const W = Math.max(260, svg.clientWidth || svg.parentNode.clientWidth), H = o.h, L = o.left ?? 42, R = o.right ?? 14, T = o.top ?? 14, B = o.xlab ? 46 : 12;
  const [a, b] = o.x, [lo, hi] = o.y, id = 'plotclip' + (svg.dataset.k = svg.dataset.k || ++uid);
  const px = x => L + (x - a) / (b - a) * (W - L - R), py = y => H - B - (y - lo) / (hi - lo) * (H - B - T);
  let s = '<defs><clipPath id="' + id + '"><rect x="' + L + '" y="' + T + '" width="' + (W - L - R) + '" height="' + (H - B - T) + '"/></clipPath></defs>';
  (o.bands || []).forEach(k => { const y1 = py(clamp(k.to, lo, hi)), y2 = py(clamp(k.from, lo, hi)); if (y2 > y1) s += '<rect x="' + L + '" y="' + y1 + '" width="' + (W - L - R) + '" height="' + (y2 - y1) + '" fill="' + k.color + '" opacity=".2"/>'; });
  ticks(lo, hi, Math.max(2, Math.round((H - T - B) / 52))).forEach(t => { s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + py(t) + '" y2="' + py(t) + '" stroke="var(--line)"/><text x="' + (L - 8) + '" y="' + (py(t) + 4) + '" text-anchor="end">' + nx(t) + '</text>'; });
  if (o.xlab) {
    ticks(a, b, Math.min(8, Math.floor((W - L - R) / 55))).forEach(t => { s += '<text x="' + px(t) + '" y="' + (H - B + 18) + '" text-anchor="middle">' + nx(t) + '</text>'; });
    s += '<text x="' + (L + (W - L - R) / 2) + '" y="' + (H - 6) + '" text-anchor="middle">Minutes after monitoring starts</text>';
  }
  s += '<g clip-path="url(#' + id + ')">' + (o.under ? o.under(px, py, W, H) : '');
  (o.curves || []).forEach(c => {
    let p = '', pen = false, was = 0; const n = 400, from = c.from ?? a, to = c.to ?? b;
    for (let i = 0; i <= n; i++) {
      const x = from + (to - from) * i / n, y = c.f(x);
      if (!isFinite(y)) { pen = false; continue; }
      if (pen && Math.abs(y - was) > 3 * (hi - lo)) pen = false;
      p += (pen ? 'L' : 'M') + px(x).toFixed(1) + ' ' + clamp(py(y), -2000, 3000).toFixed(1); pen = true; was = y;
    }
    s += '<path d="' + p + '" fill="none" stroke="' + c.color + '" stroke-width="' + (c.w || 3) + '"' + (c.dash ? ' stroke-dasharray="' + c.dash + '"' : '') + ' stroke-linejoin="round" stroke-linecap="round"/>';
  });
  s += '</g>' + (o.over ? o.over(px, py, W, H) : '');
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.setAttribute('height', H); svg.innerHTML = s;
  svg._x = cx => { const r = svg.getBoundingClientRect(); return clamp(a + ((cx - r.left) / r.width * W - L) / (W - L - R) * (b - a), a, b); };
}
function scrub(el, set) {
  let down = false;
  el.addEventListener('pointerdown', e => { down = true; try { el.setPointerCapture(e.pointerId); } catch (_) {} set(el._x(e.clientX)); });
  el.addEventListener('pointermove', e => { if (down) set(el._x(e.clientX)); });
  ['pointerup', 'pointercancel'].forEach(k => el.addEventListener(k, () => { down = false; }));
}
const onResize = (el, fn) => { let w = 0; const ro = new ResizeObserver(() => { if (el.clientWidth !== w) { w = el.clientWidth; fn(); } }); ro.observe(el); return ro; };
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('flm-' + k)) ?? d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('flm-' + k, JSON.stringify(v)); } catch (e) {} } };
const dot = (x, y, fill, r) => '<circle cx="' + x + '" cy="' + y + '" r="' + (r || 8) + '" fill="' + fill + '" stroke="var(--bg)" stroke-width="3"/>';

window.Site = { $, n2, nx, clamp, LEVEL, PATTERNS, Click, soundButton, player, plot, yRange, scrub, onResize, store, dot };
})();
