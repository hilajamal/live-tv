# Radio over a shaky line: stations like Galgalatz (a minute of sound at once, then a little each second).   python3 radio_smooth_test.py
# An outage shorter than what was kept isn't heard; a station that comes in late lumps gathers a few seconds once, and a bad link is left.
import asyncio, json, os, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from playwright.async_api import async_playwright
from common import launch
from phone_back_test import IP, AN
DATA = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'srv/radio/tone.mp3'), 'rb').read(); BPS = 16000; now = {}
class H(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.0'
    def log_message(self, *a): pass
    def do_GET(self):
        name = self.path.split('?')[0].strip('/').replace('.mp3', ''); now[name] = now.get(name, 0) + 1; pos = [0]
        def sec(n):
            k = int(n * BPS); out = b''
            while len(out) < k: c = DATA[pos[0] % len(DATA):][:k - len(out)]; out += c; pos[0] += len(c)
            self.wfile.write(out)
        try:
            self.send_response(200); self.send_header('Content-Type', 'audio/mpeg')
            if name != 'closed': self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers(); t0 = time.time(); k = 0
            if name in ('glz', 'good', 'near1', 'near2'):
                sec(60)
                while True:
                    time.sleep(1); k += 1
                    if name == 'glz' and 8 < k < 28: continue              # the line is gone for twenty seconds
                    sec(1)
            sec(4)
            late = [.9, .2, 1.8, .1, 2.4, .5, 2.0, .2]
            while True:
                k += 1; time.sleep(max(0, t0 + k * 3 + (late[k % 8] if name != 'bad' else k * 2.5) - time.time())); sec(3)
        except Exception: pass
        finally: now[name] -= 1
B = 'http://127.0.0.1:8123/'
def st(name, *f): return [{'name': name, 'url': B + u + '.mp3', 'url_resolved': B + u + '.mp3', 'lastcheckok': 1, 'hls': 0, 'bitrate': 128 - i * 64, 'votes': 9, 'clickcount': 1, 'tags': 'music', 'languagecodes': 'he', 'favicon': ''} for i, u in enumerate(f)]
LIST = json.dumps(st('Steady', 'glz') + st('Near One', 'near1') + st('Near Two', 'near2') + st('Lumpy', 'lumpy') + st('Closed', 'closed') + st('Bad', 'bad', 'good'))
TZ = "Object.defineProperty(HTMLMediaElement.prototype,'seekable',{get(){return {length:1,start(){return 0},end(){return 9e9}}}});window.tizen={tvinputdevice:{registerKey(){}},application:{getCurrentApplication(){return{exit(){}}}}};"
CASES = {'samsung': (None, 1920, 1080, 0, TZ), 'samsung that refuses': (None, 1920, 1080, 0, TZ + "MediaSource.prototype.addSourceBuffer=function(){throw new Error('no')};"), 'tv': (None, 1920, 1080, 0, ''), 'android phone': (AN, 412, 915, 1, ''), 'iphone': (IP, 390, 844, 1, '')}
async def one(b, name):
    ua, w, h, touch, js = CASES[name]; o = dict(viewport={'width': w, 'height': h}); o.update(dict(is_mobile=True, has_touch=True, user_agent=ua) if touch else {})
    ctx = await b.new_context(**o); await ctx.add_init_script(js + "localStorage.setItem('tv.resumeMedia','\"radio\"')"); pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); res = {}; other = []
    async def route(r):
        u = r.request.url
        if 'radio-browser.info' in u: await r.fulfill(body=LIST, headers={'access-control-allow-origin': '*'})
        elif '127.0.0.1' in u:
            if ':8123' in u: other.append(u)
            await r.continue_()
        else: await r.abort()
    await pg.route('**/*', route); await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(3000)
    if not await pg.evaluate("document.body.classList.contains('radio')"): await pg.evaluate("document.querySelector('[data-action=radio]').click()"); await pg.wait_for_timeout(2500)
    async def listen(key, sec):
        del other[:]; await pg.evaluate("k=>document.querySelector('.card[data-k=\"r.'+k+'\"]').click()", key)
        r = await pg.evaluate("""async sec=>{const v=document.getElementById('video'),T=performance.now();let last=v.currentTime,run=0,S=[],on=0,keep=0,load=0;while(performance.now()-T<sec*1000){await new Promise(r=>setTimeout(r,100));const c=v.currentTime,adv=c>last+.01;last=c;if(!on&&adv)on=(performance.now()-T)/1000;else if(adv){if(run>=3)S.push([+((performance.now()-T)/1000).toFixed(0),+(run/10).toFixed(1)]);run=0}else if(on)run++;if(v.buffered.length)keep=Math.max(keep,v.buffered.end(v.buffered.length-1)-c);if(on&&/טוען/.test(document.getElementById('stage-status').textContent))load++}return {start:+on.toFixed(1),S,keep:Math.round(keep),load,src:v.currentSrc.slice(0,40),playing:!v.paused&&run<20}}""", sec)
        print('  ', name, key, r, flush=True); await pg.evaluate("tvBack()"); await pg.wait_for_timeout(500); return r
    own = name not in ('samsung that refuses', 'iphone')
    r = await listen('steady', 32); res['a 20 second outage is not heard'] = r['playing'] and (not r['S'] and not r['load'] and r['keep'] > 40 if own else True); res['starts quickly'] = 0 < r['start'] < (2.5 if own else 7)
    res['only this station is streamed'] = all('glz' in u for u in other)
    r = await listen('lumpy', 42); res['late lumps: one or two gatherings, then smooth'] = r['playing'] and len(r['S']) <= 3 and len([x for x in r['S'] if x[0] > 25 + r['start']]) <= 1
    r = await listen('closed', 40); res['a station the page may not read still plays'] = r['start'] > 0 and len([x for x in r['S'] if x[0] > 25 + r['start']]) <= 2
    r = await listen('bad', 50); res['a bad link is left for the other one'] = r['playing'] and now.get('good', 0) > 0
    await pg.wait_for_timeout(300); res['no errors'] = not errs; await ctx.close()
    bad = [k for k, v in res.items() if not v]; print(name, 'OK' if not bad else 'FAIL ' + str(bad) + str(errs[:2]), flush=True); return not bad
async def main():
    srv = ThreadingHTTPServer(('127.0.0.1', 8123), H); srv.daemon_threads = True; threading.Thread(target=srv.serve_forever, daemon=True).start()
    import sys; names = sys.argv[1:] or list(CASES)
    async with async_playwright() as p:
        b = await launch(p); ok = True
        for n in names: ok &= await one(b, n)
        print('RADIO PASS' if ok else 'RADIO FAIL'); await b.close()
if __name__ == '__main__': asyncio.run(main())
