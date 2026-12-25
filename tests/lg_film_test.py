# LG webOS: a film from the Jellyfin server is handed straight to the TV's own media pipeline (the <video> plays the
# HLS address itself, HEVC allowed); this test browser can't, so it must fall back to the page's player and play.
# usage: python3 lg_film_test.py
import asyncio, re
from playwright.async_api import async_playwright
from common import launch
from native_film_test import CREDS
UA = 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Safari/537.36 WebAppManager'
HOOK = """window.__src=[];(function(){var d=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'src');
Object.defineProperty(HTMLMediaElement.prototype,'src',{configurable:true,get:function(){return d.get.call(this)},set:function(v){__src.push(String(v));d.set.call(this,v)}});
var c=HTMLMediaElement.prototype.canPlayType;HTMLMediaElement.prototype.canPlayType=function(t){return /mpegurl/i.test(t)?'maybe':c.call(this,t)};})();"""
async def main():
    async with async_playwright() as p:
        b = await launch(p); ctx = await b.new_context(viewport={'width': 1920, 'height': 1080}, user_agent=UA)
        await ctx.add_init_script(CREDS + HOOK)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        async def route(r):
            u = r.request.url
            if 'iptv-org.github.io' in u: await r.fulfill(body='#EXTM3U\n#EXTINF:-1 tvg-id="Kan11.il@SD" group-title="General",Kan 11\nhttp://127.0.0.1:8099/live/kan11/live.livx/playlist.m3u8\n' if u.endswith('.m3u') else '[]', headers={'access-control-allow-origin': '*'})
            elif '127.0.0.1' in u: await r.continue_()
            else: await r.abort()
        await pg.route('**/*', route)
        await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(2500)
        ev = pg.evaluate; key = pg.keyboard.press; res = {}
        await ev("document.querySelector('[data-action=jf]').click()"); await pg.wait_for_timeout(2500)
        await key('Enter'); await pg.wait_for_timeout(1500)
        if await ev("!document.getElementById('vod-ask').classList.contains('hidden')"): await key('Enter')
        for _ in range(60):
            await pg.wait_for_timeout(500)
            if await ev("(v=>v.currentTime>1&&v.videoWidth>0&&__src.some(u=>/VideoCodec=h264/.test(u)))(document.getElementById('video'))"): break
        srcs = await ev("__src")
        way = [('file' if 'static=true' in x else 'repack' if re.search('VideoCodec=hevc', x) else 'conv') for x in srcs if '/Videos/' in x]
        res['tried in order: own file, repacked, converted (' + ' → '.join(way) + ')'] = way[:3] == ['file', 'repack', 'conv']
        res['the TV pipeline can\'t → page player plays the film'] = await ev("document.getElementById('video').currentTime > 1 && document.body.classList.contains('player')")
        res['errors'] = errs
        for k, v in res.items(): print(k, ':', v)
        print('LGFILM', 'PASS' if all(v is True for v in res.values() if not isinstance(v, list)) and not errs else 'FAIL')
        await b.close()
if __name__ == '__main__': asyncio.run(main())
