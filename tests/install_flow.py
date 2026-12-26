#!/usr/bin/env python3
"""On an Android TV emulator: an old Hila TV (other key) → OK → Android installs the new one → open → remove the old one. Only remote-control keys."""
import os, re, subprocess, sys, time
os.makedirs('shots', exist_ok=True); n = 0
def adb(*a, t=60): return subprocess.run(['adb', *a], capture_output=True, text=True, timeout=t).stdout
def shot(name):
    global n; n += 1
    with open('shots/%02d_%s.png' % (n, name), 'wb') as f: f.write(subprocess.run(['adb', 'exec-out', 'screencap', '-p'], capture_output=True, timeout=60).stdout)
def ui():
    adb('shell', 'uiautomator', 'dump', '/sdcard/u.xml'); return adb('shell', 'cat', '/sdcard/u.xml')
def top():
    m = re.search(r'mResumedActivity.*? ([\w.]+)/', adb('shell', 'dumpsys', 'activity', 'activities')); return m.group(1) if m else ''
def key(k): adb('shell', 'input', 'keyevent', k); time.sleep(1.2)
def pkgs(): return [p for p in ('com.hila.livetv', 'com.hila.tv') if 'package:' + p + '\n' in adb('shell', 'pm', 'list', 'packages', 'com.hila') + '\n']
def press(*words):
    """with the arrows, onto the button that says one of these; then OK"""
    for i in range(10):
        x = ui(); f = [m for m in re.findall(r'<node [^>]*>', x) if 'focused="true"' in m]; tx = ' '.join(re.findall(r'text="([^"]*)"', ' '.join(f)))
        if any(w.lower() == tx.strip().lower() for w in words): key('DPAD_CENTER'); return True
        here = [w for w in words if re.search('text="%s"' % re.escape(w), x, re.I)]
        if not here: return False
        key('DPAD_DOWN' if i % 2 == 0 else 'DPAD_RIGHT')
    return False
def wait_top(p, s):
    for _ in range(s // 2):
        if p in top(): return True
        time.sleep(2)
    return False
print(adb('install', 'old.apk', t=180)); adb('shell', 'monkey', '-p', 'com.hila.livetv', '-c', 'android.intent.category.LEANBACK_LAUNCHER', '1')
time.sleep(9); key('PROG_YELLOW'); time.sleep(1); shot('old_app'); time.sleep(20); shot('old_app_card'); key('DPAD_CENTER'); shot('downloading')
ok = wait_top('packageinstaller', 90); print('installer opened:', ok, top()); time.sleep(3); shot('installer')
for step in range(8):                                    # "not allowed from this source" → settings → allow → back → install
    if 'com.hila.tv' in pkgs(): break
    x = ui(); print('step', step, top(), re.findall(r'text="([^"]+)"', x)[:12])
    if 'packageinstaller' in top():
        if not press('Settings', 'Install'): key('DPAD_CENTER')
    elif 'settings' in top():
        f = [m for m in re.findall(r'<node [^>]*>', x) if 'Hila TV' in m]; key('DPAD_CENTER'); time.sleep(1); shot('allow'); key('BACK')
    else:                                                # Android closed the app when it was allowed: open it again, the card is there at once
        adb('shell', 'monkey', '-p', 'com.hila.livetv', '-c', 'android.intent.category.LEANBACK_LAUNCHER', '1'); time.sleep(12); shot('again'); key('DPAD_CENTER'); wait_top('packageinstaller', 60)
    time.sleep(5); shot('step%d' % step)
print('packages:', pkgs()); a = 'com.hila.tv' in pkgs(); shot('installed')
if 'packageinstaller' in top(): press('Open', 'Done')
time.sleep(5)
if top() != 'com.hila.tv': adb('shell', 'monkey', '-p', 'com.hila.tv', '-c', 'android.intent.category.LEANBACK_LAUNCHER', '1')
time.sleep(45); shot('new_app_offers_removal'); key('DPAD_CENTER'); time.sleep(4); shot('uninstall_question')
print('asked by:', top(), re.findall(r'text="([^"]+)"', ui())[:8]); key('DPAD_CENTER'); time.sleep(8); shot('end')
print('LOG', '\nLOG '.join([l[:260] for l in adb('logcat', '-d', t=60).split('\n') if re.search('HILATV|Denying clipboard|I PackageManager.*hila|CONSOLE.*(Error|error)', l)][-25:]))
print('packages at the end:', pkgs(), '| on screen:', top())
good = a and pkgs() == ['com.hila.tv']; print('INSTALLFLOW', 'PASS' if good else 'FAIL'); sys.exit(0 if good else 1)
