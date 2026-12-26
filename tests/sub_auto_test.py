# subtitles that find their own place: a subtitle file that is early (or made for another speed) is moved onto the speech by the
# app itself; one that is right, or that can't be judged, is left alone.  python3 sub_auto_test.py  (snd_*.mp3: public-domain films)
import asyncio, json, random, re, sys
from playwright.async_api import async_playwright
from common import launch
import native_film_test as N
H = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'}
tc = lambda t: '%02d:%02d:%06.3f' % (t // 3600, t // 60 % 60, t % 60)
A, B = open('snd_a.mp3', 'rb').read(), open('snd_b.mp3', 'rb').read(); QUIET = open('snd_0.mp3', 'rb').read(); Q = json.load(open('snd_cues.json')); FA, FB = 420, 2000      # where the two pieces sit in the film
FILM = [(a + FA, b + FA) for a, b in Q['a']] + [(a + FB, b + FB) for a, b in Q['b']]
def vtt(f): return 'WEBVTT\n\n' + ''.join('%s --> %s\nx%d\n\n' % (tc(f(a)), tc(f(b)), i) for i, (a, b) in enumerate(FILM))
CASES = {'early': (lambda t: t - 2.7, 2.7), 'late': (lambda t: t + 4.2, -4.2), 'right': (lambda t: t, 0), 'speed': (lambda t: t * 0.999 - 1, None), 'noise': (lambda t: t - 2.7, 0)}
TV = N.TIZEN.replace('return 180000', 'return 3600000')
async def main():
    async with async_playwright() as p:
      b = await launch(p); allok = True
      for case, (f, want) in CASES.items():
        heard = []; ended = []; ctx = await b.new_context(viewport={'width': 1920, 'height': 1080}, user_agent='Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/537.36 (KHTML, like Gecko) 76.0.3809.146/6.0 TV Safari/537.36')
        await ctx.add_init_script(N.CREDS + TV ); pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        async def route(r):
            u = r.request.url; rg = r.request.headers.get('range')
            if 'iptv-org.github.io' in u: await r.fulfill(body='#EXTM3U\n#EXTINF:-1 tvg-id="Kan11.il@SD" group-title="General",Kan 11\nhttp://127.0.0.1:8099/live/kan11/live.livx/playlist.m3u8\n' if u.endswith('.m3u') else '[]', headers=H)
            elif '/stream.mp3' in u:
                at = int(re.search(r'startTimeTicks=(\d+)', u).group(1)) / 1e7; heard.append(at); P, o = (A, FA) if at < 1500 else (B, FB)
                body = bytes(random.Random(1).randbytes(100)) * 9000 if case == 'noise' else (QUIET * 5)[:int(max(0, o - at) * 1000 / 36) * 72] + P[int(max(0, at - o) * 1000 / 36) * 72:] + QUIET * 5; await r.fulfill(body=body, headers={**H, 'content-type': 'audio/mpeg'})
            elif 'ActiveEncodings' in u: ended.append(u); await r.fulfill(body='', headers=H)
            elif 'Stream.vtt' in u: await r.fulfill(body=vtt(f), headers=H)
            elif '127.0.0.1' in u: await r.continue_()
            else: await r.abort()
        await pg.route('**/*', route); await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(2500)
        ev = pg.evaluate; key = pg.keyboard.press; res = {}; w = pg.wait_for_timeout
        await ev("document.querySelector('[data-action=jf]').click()"); await w(2500); await key('Enter'); await w(1500)
        if await ev("!document.getElementById('vod-ask').classList.contains('hidden')"): await key('ArrowLeft'); await key('Enter')
        for _ in range(100):
            await w(400)
            if await ev("/sync: (?:-?[\\d.]+(?: and| in)|not sure|left|little|Unable|enc)/i.test((localStorage.getItem('tv.dbg')||''))"): break
        m = await ev("Object.values(JSON.parse(localStorage.getItem('tv.jf.sync')||'{}'))[0]||null"); log = await ev("JSON.parse(localStorage.getItem('tv.dbg')||'[]').filter(x=>/sync/.test(x)).map(x=>x.replace(/ \\[.*/,''))")
        if case == 'noise': ok = m is None
        elif case == 'speed': ok = m is not None and all(abs((t - m['d'] - m['k'] * t) - f(t)) < .35 for t in (300, 1200, 2200))
        else: ok = m is not None and abs(m['d'] - want) < .25 and not m['k']
        ok = ok and len(ended) == len(heard) and not errs
        if case == 'early':                                     # what is on the screen: jump to a line of the film and look
            i = 12; t = FILM[i][0] + .3; await ev("t=>{const v=document.getElementById('video');v.pause();v.currentTime=t}", t); await w(900); s = await ev("document.getElementById('subs').textContent"); ok = ok and s == 'x%d' % i; print('   on screen', s, 'wanted x%d' % i)
        allok = allok and ok; print('  ' if ok else 'XX', case, m, log[-4:], errs[:1]); await ctx.close()
      print('SUBAUTO', 'PASS' if allok else 'FAIL'); await b.close()
asyncio.run(main())
