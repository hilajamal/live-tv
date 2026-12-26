#!/usr/bin/env python3
"""Builds www/bundle.html (app.html with style.css + app.js inlined) and www/version.json.
Run before packaging/publishing. Version = build time in seconds, so newer builds always win."""
import json, os, sys, time
# the app's code is started only after the page's first picture is on the screen when it opens right after an update:
# then the "new version" ring is already turning by itself and the start-up work can't freeze it
BOOT = '''<script type="text/plain" id="appjs">
__JS__
</script>
<script>(function () {
  var done = false, run = function () {
    if (done) return; done = true;
    var s = document.createElement('script'); s.text = document.getElementById('appjs').textContent; document.body.appendChild(s);
  };
  var upd = false; try { upd = !!localStorage.getItem('tv.justUpdated'); } catch (e) {}
  if (!upd || !window.requestAnimationFrame) { run(); return; }
  requestAnimationFrame(function () { requestAnimationFrame(function () { setTimeout(run, 80); }); }); setTimeout(run, 700);
})();</script>'''
def lambda_js(js): return js.replace('</script', '<\\/script')
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'www')
v = int(sys.argv[1]) if len(sys.argv) > 1 else int(time.time())
html = open(os.path.join(root, 'app.html'), encoding='utf-8').read()
css = open(os.path.join(root, 'style.css'), encoding='utf-8').read()
js = open(os.path.join(root, 'app.js'), encoding='utf-8').read()
html = html.replace('<link rel="stylesheet" href="style.css">', '<style>\n' + css + '\n</style>')
html = html.replace('<script src="app.js"></script>', BOOT.replace('__JS__', lambda_js(js)))
# small libraries the app needs from this version on are inlined too (installed apps only carry the older ones)
qr = open(os.path.join(root, 'vendor', 'qrcode.js'), encoding='utf-8').read()
html = html.replace('<script src="vendor/qrcode.js"></script>', '<script>\n' + qr.replace('</script', '<\\/script') + '\n</script>')
na = open(os.path.join(root, 'vendor', 'nacl.js'), encoding='utf-8').read()
html = html.replace('<script src="vendor/nacl.js"></script>', '<script>\n' + na.replace('</script', '<\\/script') + '\n</script>')
html = html.replace('__APP_V__', str(v))
# the number people see: VERSION file (1.0.0, 1.0.1, …); the build time above only decides which copy is newer
ver = open(os.path.join(root, '..', 'VERSION')).read().strip()
html = html.replace('__APP_VER__', ver)
# "what's new" lines shown after an update: the 'תקציר:' line of each version in CHANGELOG.md
import re
notes = []
try:
    cl = open(os.path.join(root, '..', 'CHANGELOG.md'), encoding='utf-8').read()
    for m in re.finditer(r'^## ([\d.]+)\n(?:תקציר: (.+)\n)?(?:- (.+)\n)?', cl, re.M):
        notes.append([m.group(1), (m.group(2) or m.group(3) or '').strip()[:90]])
except Exception: pass
html = html.replace('window.APP_CHANGES = []', 'window.APP_CHANGES = ' + json.dumps(notes[:25], ensure_ascii=False))
assert '<!--live-tv-app-->' in html and 'href="style.css"' not in html and 'src="app.js"' not in html and 'src="vendor/qrcode.js"' not in html
open(os.path.join(root, 'bundle.html'), 'w', encoding='utf-8').write(html)
json.dump({'v': v, 'ver': ver}, open(os.path.join(root, 'version.json'), 'w'))
print('bundle.html v%d, %d bytes' % (v, len(html)))
