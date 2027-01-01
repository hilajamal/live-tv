# Radio: the Friday charts — in the list, play, jump, back to the same card, carry on, the next part by itself.   python3 charts_test.py
import asyncio, json, os, sys
from playwright.async_api import async_playwright
from common import launch, APP_DIR
from phone_back_test import IP, AN
from radio_smooth_test import LIST, TZ
TONE = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'srv/radio/tone.mp3'), 'rb').read() * 24
CASES = {'tv': (None, 1920, 1080, 0, ''), 'samsung': (None, 1920, 1080, 0, TZ.split('window.tizen', 1)[1].join(['window.tizen', ''])), 'iphone': (IP, 390, 844, 1, ''), 'iphone on its side': (IP, 844, 390, 1, ''), 'android': (AN, 412, 915, 1, '')}
STATIONS = json.loads(LIST) + [dict(json.loads(LIST)[0], name=n, url='http://127.0.0.1:8123/%d.mp3' % i, url_resolved='http://127.0.0.1:8123/%d.mp3' % i) for i, n in enumerate(['Galgalatz', 'Radio 103FM', 'ECO99FM'])]
async def main():
    async with async_playwright() as p:
        b = await launch(p); allok = True
        for name, (ua, w, h, touch, js) in CASES.items():
            if sys.argv[1:] and name not in sys.argv[1:]: continue
            o = dict(viewport={'width': w, 'height': h}); o.update(dict(is_mobile=True, has_touch=True, user_agent=ua) if touch else {})
            ctx = await b.new_context(**o); await ctx.add_init_script(js + "localStorage.setItem('tv.resumeMedia','\"radio\"')"); pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); res = {}; asked = []
            async def route(r):
                u = r.request.url
                if 'radio-browser.info' in u: await r.fulfill(body=json.dumps(STATIONS), headers={'access-control-allow-origin': '*'})
                elif 'charts.json' in u: await r.fulfill(path=os.path.join(APP_DIR, 'charts.json'), headers={'access-control-allow-origin': '*'})
                elif 'omny' in u:
                    asked.append(u); g = (r.request.headers.get('range') or 'bytes=0-')[6:].split('-'); a = int(g[0]); z = int(g[1]) if g[1] else len(TONE) - 1
                    await r.fulfill(status=206, body=TONE[a:z + 1], headers={'content-type': 'audio/mpeg', 'accept-ranges': 'bytes', 'content-range': 'bytes %d-%d/%d' % (a, z, len(TONE)), 'access-control-allow-origin': '*'})
                elif '127.0.0.1:8099' in u: await r.continue_()
                else: await r.abort()
            await pg.route('**/*', route); ev = pg.evaluate; wt = pg.wait_for_timeout
            await pg.goto('http://127.0.0.1:8099/app/index.html'); await wt(3500)
            if not await ev("document.body.classList.contains('radio')"): await ev("document.querySelector('[data-action=radio]').click()"); await wt(2500)
            async def key(*ks):
                for k in ks: await pg.keyboard.press(k); await wt(250)
            titles = await ev("[...document.querySelectorAll('.row-title')].map(e=>e.textContent.trim())"); res['the row is there, the stations too: ' + str(titles[:3])] = any('מצעדי יום שישי' in t for t in titles) and any('כל התחנות' in t for t in titles)
            await ev("document.querySelector('.chcard').scrollIntoView({block:'center'})"); await wt(500)
            fits = await ev("[...document.querySelectorAll('.chcard')].slice(0,6).every(c=>{const t=c.querySelector('.cc-t').getBoundingClientRect(),s=c.querySelector('.cc-s').getBoundingClientRect(),r=c.getBoundingClientRect();return t.bottom<=s.top+2&&s.bottom<=r.bottom+1&&t.right<=r.right})"); res['the words fit the card'] = fits
            async def open_(i):
                if touch:
                    q = await ev("i=>{const c=document.querySelectorAll('.chcard')[i];c.scrollIntoView({block:'center',inline:'center'});const r=c.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}", i); await pg.touchscreen.tap(*q)
                else: await ev("i=>document.querySelectorAll('.chcard')[i].click()", i)
                await wt(2500)
            st = lambda: ev("(()=>{const v=document.getElementById('video');return {t:v.currentTime,d:v.duration,p:v.paused,m:v.muted,player:document.body.classList.contains('player'),now:document.getElementById('rnow').textContent,toast:document.getElementById('toast').textContent}})()")
            if not touch: await pg.screenshot(path='/tmp/charts_%s_0.png' % name)
            await open_(0)
            for _ in range(12):
                s = await st()
                if s['t'] > .5: break
                await wt(500)
            res['plays, with its name: ' + s['now'][:40]] = s['player'] and not s['p'] and not s['m'] and s['t'] > .5 and 'יהודית רביץ' in s['now']
            await pg.screenshot(path='/tmp/charts_%s_1.png' % name.replace(' ', '_'))
            if touch:
                await wt(2200)
                if await ev("document.getElementById('fp').classList.contains('on')"): await wt(4200)
                await pg.touchscreen.tap(w / 2, 220 if h > w else h * .35); await wt(500); res['the touch controls come up'] = await ev("document.getElementById('fp').classList.contains('on')"); await pg.screenshot(path='/tmp/charts_%s_2.png' % name.replace(' ', '_'))
                await ev("document.getElementById('video').currentTime=60")
            else:
                await key('ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight'); await wt(1600); s2 = await st(); res['▶ jumps ahead'] = s2['t'] > s['t'] + 20; await pg.screenshot(path='/tmp/charts_%s_2.png' % name)
                await ev("document.getElementById('video').currentTime=60")
            await wt(1200); await ev("tvBack()"); await wt(300)
            if await ev("document.body.classList.contains('player')"): await ev("tvBack()")
            await wt(900); res['back: the radio list, the same card, silence'] = await ev("!document.body.classList.contains('player')&&document.body.classList.contains('radio')&&!document.body.classList.contains('vod-open')&&!document.getElementById('video').getAttribute('src')") and (touch or 'יהודית' in (await ev("(document.querySelector('.card.focus')||{textContent:''}).textContent")))
            res['how far it got is on the card'] = await ev("!!document.querySelector('.chcard .jc-bar')")
            await open_(0); s = await st(); res['carries on from there: %d' % s['t']] = s['t'] > 58 and 'ממשיך' in s['toast']
            await ev("tvBack()"); await wt(300)
            if await ev("document.body.classList.contains('player')"): await ev("tvBack()")
            await wt(600); k = await ev("[...document.querySelectorAll('.chcard')].findIndex(c=>c.textContent.includes('שנות ה-80, מקומות 100-81'))"); await open_(k); print('  ', name, k, {a: b for a, b in res.items() if not b}, await st(), len(asked), flush=True); await ev("(()=>{const v=document.getElementById('video');v.currentTime=v.duration-1})()"); 
            for _ in range(30):
                await wt(500); s = await st()
                if '80-61' in s['now'] and not s['p']: break
            print('  ', s, await ev("document.getElementById('video').src.slice(-60)"), flush=True); res['the next part by itself: ' + s['now'][:40]] = '80-61' in s['now'] and not s['p']
            await ev("tvBack()"); await wt(300)
            if await ev("document.body.classList.contains('player')"): await ev("tvBack()")
            await wt(500); await ev("document.querySelector('[data-action=tv]').click()"); await wt(2000); res['none of it on the TV screen'] = not await ev("document.querySelector('.chcard')")
            res['no errors'] = not errs; bad = [k for k, v in res.items() if not v]; allok &= not bad; print(name, 'OK (%d)' % len(res) if not bad else 'FAIL ' + str(bad) + str(errs[:2]), flush=True); await ctx.close()
        print('CHARTS PASS' if allok else 'CHARTS FAIL'); await b.close()
if __name__ == '__main__': asyncio.run(main())
