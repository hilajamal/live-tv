# 1.3: catching up with the broadcast, trailers behind the title, voice search, a film's own title in the player, the card that grows
# python3 next_test.py [tizen|android|webos]
import asyncio, json, re, sys, time, urllib.request
from playwright.async_api import async_playwright
from common import launch
import native_film_test as N
from monkey_test import UA
KIND = sys.argv[1] if len(sys.argv) > 1 else 'tizen'; NOW = time.time(); H = {'access-control-allow-origin': '*'}
iso = lambda t: time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(t))
g = lambda u: urllib.request.urlopen('http://127.0.0.1:8099' + u).read()
CLIP = g('/ch1/init.mp4') + g('/ch1/index0.m4s')
async def main():
    async with async_playwright() as p:
        b = await launch(p); ctx = await b.new_context(viewport={'width': 1920, 'height': 1080}, **({'user_agent': UA[KIND]} if KIND in UA else {}))
        await ctx.add_init_script(N.CREDS + {'tizen': N.TIZEN, 'android': N.ANDROID + ";window.AndroidApp=window.AndroidApp||{};AndroidApp.nativeVer=()=>6;AndroidApp.voice=()=>{setTimeout(()=>window.tvVoice('תחפש סרט עם סרט 7'),100)};", 'webos': ''}[KIND]); pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); tube = []; persons = []
        async def route(r):
            u = r.request.url
            if 'iptv-org.github.io' in u: await r.fulfill(body='#EXTM3U\n#EXTINF:-1 tvg-id="Kan11.il@SD" group-title="General",Kan 11\nhttp://127.0.0.1:8099/live/kan11/live.livx/playlist.m3u8\n' if u.endswith('.m3u') else '[]', headers=H)
            elif 'web.freetv.tv' in u and '/programmes' in u:
                ids = [a or c for a, c in re.findall(r'liveId%5B%5D=(\d+)|liveId\[\]=(\d+)', u)]
                await r.fulfill(body=json.dumps([{'title': 'תוכנית עכשיו', 'description': '', 'since': iso(NOW - 2400), 'till': iso(NOW + 1200), 'live': {'id': int(i)}, 'images': {}} for i in ids]), headers=H)
            elif u.split('?')[0].endswith('/LocalTrailers'): await r.fulfill(body='[{"Id":"T1"}]' if '/M1/' in u else '[]', headers=H)
            elif '/Videos/T1/' in u: await r.fulfill(body=CLIP, headers={**H, 'content-type': 'video/mp4'})
            elif re.search(r'/Users/U1/Items/M\d+$', u.split('?')[0]) and 'Trickplay' not in u: await r.fulfill(body='{"Id":"x","RemoteTrailers":[{"Url":"https://www.youtube.com/watch?v=abcdefghijk"}]}', headers=H)
            elif 'live-tv/t.html' in u: tube.append(u); await r.fulfill(body="<body style='background:#08c'><script>parent.postMessage('tr:on','*')</script>", headers={'content-type': 'text/html'})
            elif '/Persons?' in u: persons.append(u); await r.fulfill(body='{"Items":[{"Id":"P1","Name":"x"}]}', headers=H)
            elif 'PersonIds=P1' in u: await r.fulfill(body='{"Items":[{"Id":"M4","Name":"סרט עם השחקן","Type":"Movie","ProductionYear":1994}]}', headers=H)
            elif '127.0.0.1' in u: await r.continue_()
            else: await r.abort()
        await pg.route('**/*', route); await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(3500)
        ev = pg.evaluate; key = pg.keyboard.press; res = {}; w = pg.wait_for_timeout
        # the card grows, and nothing of it stays
        await ev("window.__g=0;new MutationObserver(m=>m.forEach(x=>x.addedNodes.forEach(n=>{if(n.id==='grow')window.__g++}))).observe(document.body,{childList:true})")
        await key('Enter'); await w(900); res['the card grows into the player and goes'] = await ev("window.__g===%d && !document.getElementById('grow') && document.body.classList.contains('player')" % (1 if KIND == 'android' else 0))
        # catching up
        await w(2000); await key('s'); await w(5000); await key('Escape'); await w(300)
        if not await ev("document.body.classList.contains('player')"): await key('Enter'); await w(1500); await key('s'); await w(5000)
        res['behind: the button is there'] = await ev("document.body.classList.contains('ts')")
        await key('Enter'); await w(400); await ev("document.querySelector('.cu-btns [data-a=chase]').click()"); await w(1300); await pg.screenshot(path='next_chase.png')
        t0 = await ev("[performance.now(),document.getElementById('video').currentTime]"); await w(4000); t1 = await ev("[performance.now(),document.getElementById('video').currentTime]")
        rate = (t1[1] - t0[1]) / (t1[0] - t0[0]) * 1000; res['really faster (%.2f)' % rate] = 1.15 < rate < 1.35
        res['says when it is live'] = 'שידור חי בעוד' in await ev("document.getElementById('chase').textContent") and await ev("!document.getElementById('chase').classList.contains('hidden')")
        await key('l'); await w(2500); res['live again at normal speed'] = await ev("document.getElementById('video').playbackRate===1 && document.getElementById('chase').classList.contains('hidden')")
        await key('Escape'); await w(300); await key('Escape'); await w(900)
        # trailers
        await ev("document.querySelector('[data-action=jf]').click()"); await w(2500)
        seen = {}
        for i in range(60):
            t = await ev("(()=>{const f=document.querySelector('#vod-rows .vc.f');return f?f.innerText:''})()")
            if t and 'סרט מספר' in t:
                await w(3600)
                k = 'file' if await ev("!!document.querySelector('#vi-tr.on video')") else 'tube' if await ev("!!document.querySelector('#vi-tr.on iframe')") else ''
                if k and k not in seen: seen[k] = t; await pg.screenshot(path='next_trailer_%s.png' % k)
            if len(seen) == 2: break
            await key('ArrowLeft' if i % 4 != 3 else 'ArrowDown'); await w(200)
        res['trailer from the server'] = 'file' in seen; res['trailer from YouTube'] = 'tube' in seen
        await key('ArrowRight'); await w(150); res['moving on stops it'] = await ev("!document.querySelector('#vi-tr video,#vi-tr iframe')")
        await key('ArrowLeft'); await w(300); await key('Enter'); await w(1200)
        if await ev("!document.getElementById('vod-ask').classList.contains('hidden')"): await key('Enter')
        for _ in range(60):
            await w(250)
            if await ev("document.body.classList.contains('player') && document.getElementById('video').currentTime > 1"): break
        await key('ArrowUp'); await w(200); await key('Enter'); await w(700); await pg.screenshot(path='next_title.png')
        a = await ev("[document.getElementById('cu-prog').textContent,document.getElementById('cu-name').textContent]"); res['the film by its name: %s' % a] = 'סרט' in a[0] and 'נגמר ב-' in a[1] and 'ד׳' in a[1]
        for _ in range(4):
            if not await ev("document.body.classList.contains('player')"): break
            await key('Escape'); await w(500)
        for _ in range(4):
            if await ev("document.getElementById('vod').classList.contains('hidden')"): break
            await key('Escape'); await w(400)
        # voice
        await ev("document.querySelector('[data-action=search]').click()"); await w(700)
        if KIND == 'android':
            await key('ArrowLeft'); await w(200); res['the microphone is reachable'] = await ev("document.getElementById('vod-mic').classList.contains('f')"); await pg.screenshot(path='next_mic.png')
            await key('Enter'); await w(1800); res['spoken words → search'] = await ev("document.getElementById('vod-q').value") == 'סרט 7' and await ev("document.querySelectorAll('#vod-rows .vc').length > 0")
        else:
            res['no microphone where there is none'] = await ev("document.getElementById('vod-mic').classList.contains('hidden')")
            await ev("window.tvVoice('סרט עם טום הנקס')"); await w(1800); res['spoken words → search'] = await ev("document.getElementById('vod-q').value") == 'טום הנקס'
        rowsT = await ev("[...document.querySelectorAll('#vod-rows h3')].map(x=>x.textContent).join('|')"); res['films by actor: ' + rowsT] = len(persons) > 0 and ('בהשתתפות' in rowsT or KIND == 'android'); await pg.screenshot(path='next_search.png')
        res['errors ' + str(errs[:2])] = not errs
        for k, v in res.items(): print('  ' if v else 'XX', k, ':', v)
        print('NEXT', 'PASS' if all(res.values()) else 'FAIL'); await b.close()
if __name__ == '__main__': asyncio.run(main())
