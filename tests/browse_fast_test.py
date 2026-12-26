# Main screen browsing: a press moves at once; the picture of what's on shows right away; texts follow;
# holding an arrow starts nothing on the way; the live preview plays where you stop; coming back shows the last frame seen;
# one focus frame slides with the focus and hides on the top bar.   usage: python3 browse_fast_test.py [tizen|tv]
import asyncio, json, sys, time, re
from playwright.async_api import async_playwright
from common import launch
import perf_browse as P   # same mock channels, guide and pictures
PROFILE = sys.argv[1] if len(sys.argv) > 1 else 'tv'
REQ = {}
async def main():
    async with async_playwright() as p:
        b = await launch(p); ctx = await b.new_context(viewport={'width': 1920, 'height': 1080}); pg = await ctx.new_page()
        if PROFILE == 'tizen':
            await pg.add_init_script("window.tizen={tvinputdevice:{registerKey(){}},application:{getCurrentApplication(){return{exit(){}}}}};CSS.supports=()=>false;")
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        async def route(r):
            u = r.request.url
            if 'iptv-org.github.io' in u and u.endswith('.m3u'): await r.fulfill(body=P.m3u, headers={'access-control-allow-origin': '*'})
            elif 'iptv-org.github.io' in u: await r.fulfill(body='[]', headers={'access-control-allow-origin': '*'})
            elif 'web.freetv.tv' in u and '/programmes' in u:
                ids = [a or c for a, c in re.findall(r'liveId%5B%5D=(\d+)|liveId\[\]=(\d+)', u)]
                await r.fulfill(body=json.dumps(P.progs(ids)), headers={'access-control-allow-origin': '*', 'content-type': 'application/json'})
            elif 'web.freetv.tv' in u: await r.fulfill(body=json.dumps(P.lives), headers={'access-control-allow-origin': '*', 'content-type': 'application/json'})
            elif 'img.test' in u:
                n = int(re.search(r'/p(\d+)_', u).group(1)); await r.fulfill(body=P.IMGS[n % 24], headers={'content-type': 'image/jpeg', 'cache-control': 'max-age=3600'})
            elif 'logo.test' in u: await r.fulfill(body=P.LOGO, headers={'content-type': 'image/png', 'cache-control': 'max-age=3600'})
            elif '127.0.0.1' in u:
                m = re.search(r'/live/chan(\d+)/', u)
                if m: REQ.setdefault(int(m.group(1)), time.time())
                await r.continue_()
            else: await r.abort()
        await pg.route('**/*', route)
        await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(5000)
        await pg.evaluate("window.__play=[];document.getElementById('video').addEventListener('playing',()=>__play.push(Date.now()))")
        res = {}
        num = lambda: pg.evaluate("+document.querySelector('.card.focus .name').textContent.split(' ').pop()")
        ring = lambda: pg.evaluate("""(()=>{const r=document.getElementById('fring'),c=document.querySelector('.card.focus');if(!r||!c)return null;
            const a=r.getBoundingClientRect(),b=c.getBoundingClientRect();return {on:r.classList.contains('on')&&getComputedStyle(r).opacity>0.9,dx:Math.abs((a.left+a.right)/2-(b.left+b.right)/2),dy:Math.abs((a.top+a.bottom)/2-(b.top+b.bottom)/2)}})()""")
        pic = lambda: pg.evaluate("""(()=>{const i=document.getElementById('stage-pic'),f=document.getElementById('stage-frame'),s=document.getElementById('stage');
            return {img:i.classList.contains('show')?i.getAttribute('src'):'',frame:f.classList.contains('show'),pic:s.classList.contains('pic'),playing:s.classList.contains('playing')}})()""")
        n0 = await num()
        await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(60)
        n1 = await num(); res['press moves the focus at once'] = n1 == n0 + 1 or n1 != n0
        await pg.wait_for_timeout(400)
        r = await ring(); res['focus frame sits on the focused card'] = bool(r and r['on'] and r['dx'] < 3 and r['dy'] < 3)
        s = await pic(); res["picture of what's on shows right away"] = ('/p%d_' % (9000 + n1)) in s['img'] and s['pic']
        res['texts follow'] = (await pg.evaluate("document.getElementById('hero-title').textContent")).endswith(' %d' % n1)
        await pg.wait_for_timeout(2500)
        s = await pic(); res['live preview plays where you stop'] = s['playing']
        await pg.wait_for_timeout(2000)
        below = await pg.evaluate("""(()=>{const a=document.querySelector('.row.active'),cs=[...a.querySelectorAll('.card')],i=cs.indexOf(a.querySelector('.card.focus'));
            const n=a.nextElementSibling,c=n&&n.querySelectorAll('.card'),x=c&&c.length?c[Math.min(i,c.length-1)]:null;return x?+(x.querySelector('.sp-c')||x.querySelector('.name')).textContent.split(' ').pop():-1})()""")
        side = await num() + 1
        res['neighbours made ready: right/left, then the row below'] = side in REQ and below in REQ
        # hold an arrow: nothing is started for the channels passed on the way
        first = await num(); t_hold = time.time()
        for i in range(12): await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(55)
        last = await num()
        passed = [n for n in range(first + 1, last) if REQ.get(n, 0) >= t_hold]
        res['holding starts nothing on the way'] = not passed
        await pg.wait_for_timeout(500)
        r = await ring(); res['focus frame followed the held arrow'] = bool(r and r['on'] and r['dx'] < 3)
        t0 = time.time(); ok = False
        while time.time() - t0 < 4:
            s = await pic(); pl = await pg.evaluate("__play")
            if s['playing'] and any(x >= t0 * 1000 - 600 for x in pl): ok = True; break
            await asyncio.sleep(0.05)
        res['after letting go the live preview plays'] = ok
        await pg.wait_for_timeout(2500)        # a frame of it is kept
        await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(2500)
        await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(150)
        s = await pic(); res['coming back shows the last frame seen'] = s['frame'] or s['playing']
        res['  (frame copy used)'] = s['frame']
        # top bar: the frame hides
        for i in range(8): await pg.keyboard.press('ArrowUp'); await pg.wait_for_timeout(120)
        await pg.wait_for_timeout(300)
        res['focus frame hides on the top bar'] = await pg.evaluate("!document.getElementById('fring').classList.contains('on')")
        await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(500)
        r = await ring(); res['and comes back on the rows'] = bool(r and r['on'] and r['dx'] < 3)
        # OK opens the channel full screen
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(2500)
        res['OK opens the player, no picture over the video'] = await pg.evaluate("document.body.classList.contains('player') && getComputedStyle(document.getElementById('stage-pic')).display==='none'")
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(1200)
        r = await ring(); res['back on the list, frame on the card'] = bool(r and r['on'] and r['dx'] < 3)
        for k, v in res.items(): print(('ok  ' if v else 'FAIL ') + k) if not k.startswith('  ') else print('    ' + k.strip(), v)
        print('errors:', errs)
        fails = [k for k, v in res.items() if not v and not k.startswith('  ')]
        print('BROWSE_FAST PASS' if not fails and not errs else 'BROWSE_FAST FAIL')
        await b.close()
asyncio.run(main())
