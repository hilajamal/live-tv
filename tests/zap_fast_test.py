# Switching channels: the first piece fetched ahead is the one the player uses (no second download), and in full screen
# there is no picture → logo → video parade: black, then video; the logo only when the stream is late
import asyncio, os
from playwright.async_api import async_playwright
from common import launch
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'hevc')
import subprocess, time
async def main():
    async with async_playwright() as p:
        b = await launch(p); pg = await (await b.new_context(viewport={'width': 1920, 'height': 1080}, user_agent='Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/537.36 (KHTML, like Gecko) 76.0.3809.146/6.0 TV Safari/537.36')).new_page()
        await pg.add_init_script("window.tizen={tvinputdevice:{registerKey(){}},application:{getCurrentApplication(){return{exit(){}}}}};")
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); H = {'access-control-allow-origin': '*', 'cache-control': 'no-store'}; hits = {}; slow = {'v': 0}
        names = [('Kan11.il', 'Kan 11'), ('Keshet12.il', 'Keshet 12'), ('Reshet13.il', 'Reshet 13'), ('Now14.il', 'Now 14'), ('X1.xx', 'One'), ('X2.xx', 'Two'), ('X3.xx', 'Three'), ('X4.xx', 'Four'), ('X5.xx', 'Five')]
        m3u = '#EXTM3U\n' + ''.join('#EXTINF:-1 tvg-id="%s" group-title="General",%s\nhttps://z.test/c%d/playlist.m3u8\n' % (i, n, k) for k, (i, n) in enumerate(names))
        async def route(r):
            u = r.request.url
            if 'iptv-org.github.io' in u: await r.fulfill(body=m3u if u.endswith('.m3u') else '[]', headers=H)
            elif 'z.test' in u:
                f = u.split('/')[-1].split('?')[0]
                if f == 'playlist.m3u8':
                    n = int(time.time() // 2); await r.fulfill(body='#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXT-X-MEDIA-SEQUENCE:%d\n#EXT-X-DISCONTINUITY-SEQUENCE:%d\n' % (n, n) + ''.join('#EXT-X-DISCONTINUITY\n#EXTINF:2,\na%d.ts?n=%d\n' % ((n + k) % 3, n + k) for k in range(6)), headers=H)
                else:
                    hits[u] = hits.get(u, 0) + 1; await asyncio.sleep(.3 + slow['v']); await r.fulfill(body=open(os.path.join(D, f), 'rb').read(), headers=H)
            elif '127.0.0.1' in u: await r.continue_()
            else: await r.abort()
        await pg.route('**/*', route); await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(3000); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(8000)
        await pg.evaluate("""window.__v=[];setInterval(()=>{const s=document.getElementById('stage'),l=document.getElementById('stage-logo'),m=document.getElementById('stage-mono'),vis=e=>{const c=getComputedStyle(e);return c.visibility!=='hidden'&&c.display!=='none'&&+c.opacity>.02&&(e.textContent||e.getAttribute('src'))};__v.push([Math.round(performance.now()),s.classList.contains('playing')?'video':vis(l)||vis(m)?'logo':'black'])},20);
          document.getElementById('video').addEventListener('playing',()=>window.__p=performance.now())""")
        res = {}
        for k in ('PageUp', 'PageUp'):
            hits.clear(); await pg.evaluate("__v.length=0;window.__p=0"); t = await pg.evaluate("performance.now()"); await pg.keyboard.press(k); await pg.wait_for_timeout(3500)
            pt = await pg.evaluate("__p") - t; seen = []; [seen.append(x[1]) for x in await pg.evaluate("__v") if not seen or seen[-1] != x[1]]
            res['%s: picture after %d ms (a download alone takes 300)' % (k, pt)] = 0 < pt < 330
            res['seen: ' + ' → '.join(seen)] = 'logo' not in seen
            res['no piece downloaded twice'] = all(v == 1 for v in hits.values())
            await pg.wait_for_timeout(4500)
        slow['v'] = 2.5; await pg.wait_for_timeout(100)
        for _ in range(5): await pg.keyboard.press('PageUp'); await pg.wait_for_timeout(420)
        await pg.evaluate("__v.length=0"); await pg.wait_for_timeout(1500)
        res['a slow channel shows its logo meanwhile'] = 'logo' in [x[1] for x in await pg.evaluate("__v")]
        res['errors'] = errs
        for k, v in res.items(): print(k, ':', v)
        print('ZAPFAST', 'PASS' if all(v is True for v in res.values() if not isinstance(v, list)) and not errs else 'FAIL')
        await b.close()
asyncio.run(main())
