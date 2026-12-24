// Older TV browsers (Samsung Tizen 4–6 ≈ Chrome 56–76, LG webOS 4–6): the app must not use CSS or JS they lack.
// usage: node compat_test.js
const fs = require('fs'), acorn = require('acorn');
const www = __dirname + '/../www/', res = {};
const js = fs.readFileSync(www + 'app.js', 'utf8');
try { acorn.parse(js, { ecmaVersion: 2017 }); res['app.js is plain ES2017 (no ?. ?? etc.)'] = true; }
catch (e) { res['app.js is plain ES2017 (no ?. ?? etc.)'] = 'line ' + e.loc.line + ': ' + js.split('\n')[e.loc.line - 1].trim().slice(0, 120); }
const css = fs.readFileSync(www + 'style.css', 'utf8').split('\n');
const bad = [];
css.forEach((l, i) => {
  if (/(^|[;{])\s*inset\s*:/.test(l)) bad.push((i + 1) + ': inset');
  if (/aspect-ratio/.test(l) && !/^html\.touch/.test(l.trim())) bad.push((i + 1) + ': aspect-ratio');
  if (/(^|[;{\s])(clamp|min|max)\(/.test(l.replace(/minmax\(/g, ''))) bad.push((i + 1) + ': clamp/min/max');
  if (/:is\(|:where\(|:has\(/.test(l)) bad.push((i + 1) + ': :is/:where/:has');
});
res['style.css: no inset / aspect-ratio / clamp / :is (TV part)'] = bad.length ? bad.slice(0, 8).join(' · ') : true;
// every flex box with "gap" in the TV part has its margin fallback (html.nogap …)
const missing = [];
css.forEach((l, i) => {
  const m = /^([^{}]+)\{([^}]*)\}$/.exec(l.trim()); if (!m || i < 540) return;
  const sel = m[1].trim(), body = m[2];
  if (/(^|;)gap:\s*[1-9]/.test(body) && !/display:grid/.test(body) && !/^html\.(touch|nogap)/.test(sel)) {
    sel.split(',').forEach(s => { if (!css.some(x => x.includes('html.nogap ' + s.trim() + ' > * + *'))) missing.push(s.trim()); });
  }
});
res['flex gap has a fallback for old TVs'] = missing.length ? missing.slice(0, 8).join(' · ') : true;
for (const k in res) console.log(k, ':', res[k]);
console.log('COMPAT', Object.values(res).every(v => v === true) ? 'PASS' : 'FAIL');
