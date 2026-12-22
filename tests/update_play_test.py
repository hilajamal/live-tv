# After an update the app reloads and goes back to the channel being watched: the channel must really PLAY
# (picture moving, no "not available"). Repeated, on every TV profile, and also from the main screen.
# usage: python3 update_play_test.py [tv|tizen|webos] [rounds]
import asyncio, sys, re
from playwright.async_api import async_playwright
from common import launch, APP_DIR
PROFILE = sys.argv[1] if len(sys.argv) > 1 else 'tv'
ROUNDS = int(sys.argv[2]) if len(sys.argv) > 2 else 4
src = open('update2.py', encoding='utf-8').read(); m3u = eval(re.search(r"^m3u=(.*)$", src, re.M).group(1))
base = open(APP_DIR + '/bundle.html', encoding='utf-8').read()
UA = 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Safari/537.36 WebAppManager'
async def main():
    async with async_playwright() as p:
        b = await launch(p); ctx = await b.new_context(viewport={'width': 1920, 'height': 1080}, **({'user_agent': UA} if PROFILE == 'webos' else {}))
        pg = await ctx.new_page()
        if PROFILE == 'tizen':
            await pg.add_init_script("window.tizen={tvinputdevice:{registerKey(){}},application:{getCurrentApplication(){return{exit(){}}}}};CSS.supports=()=>false;")
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        pub = {'v': 1000}
        async def route(r):
            u = r.request.url
            if 'iptv-org.github.io' in u and u.endswith('.m3u'): await r.fulfill(body=m3u, headers={'access-control-allow-origin': '*'})
            elif 'iptv-org.github.io' in u: await r.fulfill(body='[]', headers={'access-control-allow-origin': '*'})
            elif 'hilajamal.github.io/live-tv/version.json' in u: await r.fulfill(body='{"v":%d}' % pub['v'], headers={'access-control-allow-origin': '*'})
            elif 'hilajamal.github.io/live-tv/bundle.html' in u:
                await r.fulfill(body=base.replace('window.APP_V = 1000', 'window.APP_V = %d' % pub['v']), headers={'access-control-allow-origin': '*', 'content-type': 'text/html'})
            elif '127.0.0.1' in u: await r.continue_()
            else: await r.abort()
        await pg.route('**/*', route)
        await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(3000)
        async def plays(where):
            """the picture really moves and nothing says the channel is unavailable"""
            t0 = await pg.evaluate("document.getElementById('video').currentTime"); await pg.wait_for_timeout(2500)
            st = await pg.evaluate("[document.getElementById('video').currentTime, document.getElementById('stage-status').textContent, document.body.classList.contains('player'), !document.getElementById('video').paused]")
            ok = st[0] > t0 + 1 and 'לא זמין' not in st[1] and st[3]
            if not ok: print('   ', where, 'time %.1f→%.1f status=%r player=%s playing=%s' % (t0, st[0], st[1], st[2], st[3]))
            return ok, st[2]
        fails = 0
        for i in range(ROUNDS):
            # watching full screen, a new version arrives, the app comes back to the screen → reload → back on the channel
            for _ in range(i % 3): await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(200)
            await pg.keyboard.press('Enter'); await pg.wait_for_timeout(3000)
            pub['v'] += 1
            await pg.evaluate('window.tvCheckUpdate && window.tvCheckUpdate()'); await pg.wait_for_timeout(1500)
            await pg.evaluate('window.tvResume()'); await pg.wait_for_timeout(9000)
            v = await pg.evaluate('window.APP_V')
            for _ in range(4):                                   # the "what's new" note waits for OK/back
                if not await pg.evaluate("!!window.__coverWait || document.querySelector('#upcover.uc-wait')"): break
                await pg.keyboard.press('Escape'); await pg.wait_for_timeout(800)
            ok, inpl = await plays('after update, in player (round %d, v%s)' % (i + 1, v))
            ok = ok and inpl and v == pub['v']
            print(('ok  ' if ok else 'FAIL ') + 'round %d: updated to %s, back on the channel and playing' % (i + 1, v)); fails += not ok
            # back to the list: the preview there plays too
            await pg.keyboard.press('Escape'); await pg.wait_for_timeout(1500)
            await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(3500)
            ok2, _ = await plays('main screen preview (round %d)' % (i + 1))
            print(('ok  ' if ok2 else 'FAIL ') + 'round %d: main screen preview plays' % (i + 1)); fails += not ok2
        print('errors:', errs)
        print('UPDATE_PLAY PASS' if not fails and not errs else 'UPDATE_PLAY FAIL')
        await b.close()
asyncio.run(main())
