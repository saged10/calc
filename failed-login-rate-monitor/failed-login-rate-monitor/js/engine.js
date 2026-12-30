/* Calculus engine: parses f(x), differentiates it symbolically, finds roots and alarm times.
   No dependencies. Everything hangs off window.Calc (or module.exports for tests). */
(function (root) {
'use strict';
const FUNCS = ['sin','cos','tan','exp','ln','log','sqrt','abs'];
const num = v => ({ t:'num', v });
const isN = (n, v) => n.t === 'num' && (v === undefined || n.v === v);
const op = (t, a, b) => ({ t, a, b });
const fn = (name, a) => ({ t:'fn', name, a });

/* ---------- reading the formula ---------- */
function tokenize(src) {
  const s = src.replace(/[−–]/g,'-').replace(/[×·]/g,'*').replace(/÷/g,'/').replace(/²/g,'^2').replace(/³/g,'^3').replace(/π/g,'pi');
  const out = []; let i = 0;
  while (i < s.length) {
    const rest = s.slice(i);
    let m;
    if ((m = /^\s+/.exec(rest))) { i += m[0].length; continue; }
    if ((m = /^[\d.]+/.exec(rest))) {
      if (!/^(\d+\.?\d*|\.\d+)$/.test(m[0])) throw new Error('"' + m[0] + '" is not a number.');
      out.push({ k:'num', v:parseFloat(m[0]) });
    } else if ((m = /^[A-Za-z]+/.exec(rest))) out.push({ k:'id', v:m[0].toLowerCase() });
    else if ((m = /^[-+*/^()]/.exec(rest))) out.push({ k:m[0] });
    else throw new Error('The character "' + rest[0] + '" is not supported.');
    i += m[0].length;
  }
  return out;
}
function parse(src) {
  const tk = tokenize(src); let p = 0;
  if (!tk.length) throw new Error('Type a function of x first.');
  const at = k => tk[p] && tk[p].k === k;
  function sum() {
    let n = product();
    while (at('+') || at('-')) { const k = tk[p++].k; n = op(k === '+' ? 'add' : 'sub', n, product()); }
    return n;
  }
  function product() {
    let n = unary();
    for (;;) {
      if (at('*') || at('/')) { const k = tk[p++].k; n = op(k === '*' ? 'mul' : 'div', n, unary()); }
      else if (at('(') || at('num') || at('id')) n = op('mul', n, unary());
      else return n;
    }
  }
  function unary() {
    if (at('-')) { p++; return { t:'neg', a:unary() }; }
    if (at('+')) { p++; return unary(); }
    const base = atom();
    if (at('^')) { p++; return op('pow', base, unary()); }
    return base;
  }
  function group() {
    p++; const n = sum();
    if (!at(')')) throw new Error('A closing bracket ")" is missing.');
    p++; return n;
  }
  function atom() {
    const c = tk[p];
    if (!c) throw new Error('The formula stops too early.');
    if (c.k === 'num') { p++; return num(c.v); }
    if (c.k === '(') return group();
    if (c.k === 'id') {
      p++;
      if (c.v === 'x') return { t:'x' };
      if (c.v === 'pi') return num(Math.PI);
      if (c.v === 'e') return num(Math.E);
      if (!FUNCS.includes(c.v)) throw new Error('"' + c.v + '" is not known. Use x, pi, e or ' + FUNCS.join(', ') + '.');
      if (!at('(')) throw new Error('Write ' + c.v + ' with brackets, like ' + c.v + '(x).');
      return fn(c.v, group());
    }
    throw new Error('"' + c.k + '" is in the wrong place.');
  }
  const n = sum();
  if (p < tk.length) throw new Error('There is an extra "' + (tk[p].v ?? tk[p].k) + '".');
  return n;
}

/* ---------- value ---------- */
const call = { sin:Math.sin, cos:Math.cos, tan:Math.tan, exp:Math.exp, ln:Math.log, log:Math.log10, sqrt:Math.sqrt, abs:Math.abs };
function val(n, x) {
  switch (n.t) {
    case 'num': return n.v;
    case 'x': return x;
    case 'neg': return -val(n.a, x);
    case 'add': return val(n.a, x) + val(n.b, x);
    case 'sub': return val(n.a, x) - val(n.b, x);
    case 'mul': return val(n.a, x) * val(n.b, x);
    case 'div': return val(n.a, x) / val(n.b, x);
    case 'pow': return Math.pow(val(n.a, x), val(n.b, x));
    default: return call[n.name](val(n.a, x));
  }
}

/* ---------- simplify ---------- */
function simp(n) {
  if (n.t === 'num' || n.t === 'x') return n;
  const a = simp(n.a), b = n.b ? simp(n.b) : null;
  const both = b && isN(a) && isN(b);
  switch (n.t) {
    case 'neg':
      if (isN(a)) return num(-a.v);
      if (a.t === 'neg') return a.a;
      if (a.t === 'mul' && isN(a.a)) return simp(op('mul', num(-a.a.v), a.b));
      if (a.t === 'div' && (a.a.t === 'neg' || (a.a.t === 'mul' && isN(a.a.a)) || isN(a.a))) return simp(op('div', { t:'neg', a:a.a }, a.b));
      if (a.t === 'sub') return op('sub', a.b, a.a);
      return { t:'neg', a };
    case 'add':
      if (both) return num(a.v + b.v);
      if (isN(a, 0)) return b;
      if (isN(b, 0)) return a;
      if (b.t === 'neg') return simp(op('sub', a, b.a));
      if (b.t === 'mul' && isN(b.a) && b.a.v < 0) return op('sub', a, simp(op('mul', num(-b.a.v), b.b)));
      return op('add', a, b);
    case 'sub':
      if (both) return num(a.v - b.v);
      if (isN(b, 0)) return a;
      if (isN(a, 0)) return simp({ t:'neg', a:b });
      if (b.t === 'neg') return simp(op('add', a, b.a));
      if (b.t === 'mul' && isN(b.a) && b.a.v < 0) return op('add', a, simp(op('mul', num(-b.a.v), b.b)));
      return op('sub', a, b);
    case 'mul':
      if (both) return num(a.v * b.v);
      if (isN(a, 0) || isN(b, 0)) return num(0);
      if (isN(a, 1)) return b;
      if (isN(b)) return simp(op('mul', b, a));
      if (a.t === 'neg') return simp({ t:'neg', a:op('mul', a.a, b) });
      if (b.t === 'neg') return simp({ t:'neg', a:op('mul', a, b.a) });
      if (isN(a) && b.t === 'mul' && isN(b.a)) return simp(op('mul', num(a.v * b.a.v), b.b));
      if (isN(a) && b.t === 'div' && isN(b.a)) return simp(op('div', num(a.v * b.a.v), b.b));
      if (!isN(a) && b.t === 'mul' && isN(b.a)) return simp(op('mul', b.a, op('mul', a, b.b)));
      if (a.t === 'mul' && isN(a.a)) return simp(op('mul', a.a, op('mul', a.b, b)));
      return op('mul', a, b);
    case 'div':
      if (both && b.v !== 0) return num(a.v / b.v);
      if (isN(a, 0)) return num(0);
      if (isN(b) && b.v !== 0) return simp(op('mul', num(1 / b.v), a));
      if (a.t === 'neg') return simp({ t:'neg', a:op('div', a.a, b) });
      return op('div', a, b);
    case 'pow':
      if (both) return num(Math.pow(a.v, b.v));
      if (isN(b, 1)) return a;
      if (isN(b, 0)) return num(1);
      if (a.t === 'pow' && isN(b) && isN(a.b) && Number.isInteger(b.v) && Number.isInteger(a.b.v)) return simp(op('pow', a.a, num(a.b.v * b.v)));
      return op('pow', a, b);
    default:
      return isN(a) ? num(call[n.name](a.v)) : fn(n.name, a);
  }
}

/* ---------- differentiate ---------- */
function d(n) {
  switch (n.t) {
    case 'num': return num(0);
    case 'x': return num(1);
    case 'neg': return { t:'neg', a:d(n.a) };
    case 'add': case 'sub': return op(n.t, d(n.a), d(n.b));
    case 'mul': return op('add', op('mul', d(n.a), n.b), op('mul', n.a, d(n.b)));
    case 'div':
      if (isN(n.a)) return { t:'neg', a:op('div', op('mul', n.a, d(n.b)), op('pow', n.b, num(2))) };
      return op('div', op('sub', op('mul', d(n.a), n.b), op('mul', n.a, d(n.b))), op('pow', n.b, num(2)));
    case 'pow':
      if (isN(n.b)) return op('mul', op('mul', n.b, op('pow', n.a, num(n.b.v - 1))), d(n.a));
      if (isN(n.a)) return op('mul', op('mul', fn('ln', n.a), n), d(n.b));
      return op('mul', n, op('add', op('mul', d(n.b), fn('ln', n.a)), op('mul', n.b, op('div', d(n.a), n.a))));
  }
  const a = n.a, da = d(a);
  switch (n.name) {
    case 'sin': return op('mul', fn('cos', a), da);
    case 'cos': return { t:'neg', a:op('mul', fn('sin', a), da) };
    case 'tan': return op('div', da, op('pow', fn('cos', a), num(2)));
    case 'exp': return op('mul', fn('exp', a), da);
    case 'ln': return op('div', da, a);
    case 'log': return op('div', da, op('mul', num(Math.LN10), a));
    case 'sqrt': return op('div', da, op('mul', num(2), fn('sqrt', a)));
    default: return op('mul', op('div', a, fn('abs', a)), da);
  }
}

/* ---------- write it back as maths (HTML) ---------- */
const PREC = { add:1, sub:1, neg:1.5, mul:2, div:2, pow:3 };
const short = v => {
  if (Math.abs(v - Math.E) < 1e-12) return 'e';
  if (Math.abs(v - Math.PI) < 1e-12) return 'π';
  return String(parseFloat(v.toPrecision(5))).replace('-', '−');
};
function html(n, need) {
  const neg = n.t === 'num' ? n.v < 0 : n.t === 'mul' && isN(n.a) && n.a.v < 0;
  const p = neg ? 1.5 : (PREC[n.t] || 4); let s;
  switch (n.t) {
    case 'num': s = short(n.v); break;
    case 'x': s = '<i>x</i>'; break;
    case 'fn': s = n.name + '(' + html(n.a, 0) + ')'; break;
    case 'neg': s = '−' + html(n.a, 2); break;
    case 'add': s = html(n.a, 1) + ' + ' + html(n.b, 1.6); break;
    case 'sub': s = html(n.a, 1) + ' − ' + html(n.b, 1.6); break;
    case 'mul': {
      /* 3·2^x must not collapse into "32^x": drop the dot only before x, a bracket or a function */
      const L = html(n.a, isN(n.a) ? 0 : 2), R = html(n.b, 2);
      s = L + (isN(n.a) && !/^([−\dπ]|e(?!xp))/.test(R) ? '' : ' · ') + R; break;
    }
    case 'div': s = html(n.a, 2) + ' / ' + html(n.b, 2.5); break;
    case 'pow': s = html(n.a, 3.5) + '<sup>' + html(n.b, 0) + '</sup>'; break;
  }
  return p < (need || 0) ? '(' + s + ')' : s;
}

/* ---------- roots and alarm times ---------- */
function bisect(g, lo, hi) {
  let flo = g(lo);
  for (let k = 0; k < 80; k++) { const m = (lo + hi) / 2, fm = g(m); if (flo * fm <= 0) hi = m; else { lo = m; flo = fm; } }
  return (lo + hi) / 2;
}
/* returns {list, flat}. flat = g is zero everywhere, so "critical points" has no finite list */
function roots(g, a, b, N = 1400) {
  const xs = [], vs = [], list = [];
  for (let i = 0; i <= N; i++) { const x = a + (b - a) * i / N; xs.push(x); vs.push(g(x)); }
  const ok = vs.filter(isFinite);
  if (!ok.length) return { list, flat:false };
  if (ok.every(v => Math.abs(v) < 1e-12)) return { list, flat:true };
  const push = x => { if (!list.some(r => Math.abs(r - x) < (b - a) * 1e-4)) list.push(Math.abs(x) < 1e-9 ? 0 : x); };
  for (let i = 0; i <= N; i++) {
    const v = vs[i]; if (!isFinite(v)) continue;
    if (Math.abs(v) < 1e-11) { push(xs[i]); continue; }
    const u = vs[i + 1];
    if (i < N && isFinite(u) && v * u < 0) {
      const r = bisect(g, xs[i], xs[i + 1]), e = Math.abs(g(r));
      if (e <= 1e-3 * Math.min(Math.abs(v), Math.abs(u))) push(r);   /* a sign flip across a pole or a corner is not a root */
    }
    /* touches zero without crossing, e.g. 3x² */
    if (i > 0 && i < N && Math.abs(v) < Math.abs(vs[i - 1]) && Math.abs(v) <= Math.abs(u) && vs[i - 1] * u > 0) {
      let lo = xs[i - 1], hi = xs[i + 1];
      for (let k = 0; k < 90; k++) { const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3; if (Math.abs(g(m1)) < Math.abs(g(m2))) hi = m2; else lo = m1; }
      const r = (lo + hi) / 2; if (Math.abs(g(r)) < 1e-9) push(r);
    }
  }
  return { list:list.sort((p, q) => p - q), flat:false };
}
/* first time g reaches a level, or null. Already above it at the start counts as the start. */
function firstAtLeast(g, level, a, b, N = 1400) {
  let prev = null;
  for (let i = 0; i <= N; i++) {
    const x = a + (b - a) * i / N, v = g(x);
    if (isFinite(v) && v >= level - 1e-9) return prev === null || v === level ? x : bisect(t => g(t) - level, prev, x);
    prev = isFinite(v) ? x : null;
  }
  return null;
}
function extremes(f, crit, a, b, N = 1400) {
  let lo = null, hi = null, gaps = false;
  const look = x => { const v = f(x); if (!isFinite(v)) { gaps = true; return; } if (!lo || v < lo.v - 1e-9) lo = { x, v }; if (!hi || v > hi.v + 1e-9) hi = { x, v }; };
  [a, b].concat(crit).forEach(look);
  for (let i = 1; i < N; i++) look(a + (b - a) * i / N);
  return { lo, hi, gaps };
}
function level(rate, amber, red) { return !isFinite(rate) ? 'none' : rate >= red - 1e-9 ? 'red' : rate >= amber - 1e-9 ? 'amber' : 'green'; }

function compile(src) {
  const n0 = simp(parse(src)), n1 = simp(d(n0)), n2 = simp(d(n1));
  return { src, f:x => val(n0, x), d1:x => val(n1, x), d2:x => val(n2, x), h0:html(parse(src)), h1:html(n1), h2:html(n2) };
}
const api = { compile, roots, firstAtLeast, extremes, level };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Calc = api;
})(typeof window !== 'undefined' ? window : this);
