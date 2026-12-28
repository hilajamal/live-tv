# Android TV: full screen hands the channel to the TV's own player (hardware 4K) under a see-through page.
# The TV player is faked here: it "shows its first picture" 300 ms after it's asked.  usage: python3 native_test.py
import asyncio, sys
from native_film_test import TIZEN
KIND = sys.argv[1] if len(sys.argv) > 1 else 'android'
from playwright.async_api import async_playwright
from common import launch
FAKE = """window.__nat=[];window.AndroidApp={nAvail:()=>true,canBackground:()=>false,setPlaying:()=>{},
 nPlay:(u)=>{__nat.push('play '+u);setTimeout(()=>window.tvNative&&tvNative('frame'),300)},nStop:()=>{__nat.push('stop')},nPause:()=>{}};"""
async def main():
    async with async_playwright() as p:
        b = await launch(p)
        ua = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/537.36 (KHTML, like Gecko) 76.0.3809.146/6.0 TV Safari/537.36'
        ctx = await b.new_context(viewport={'width': 1920, 'height': 1080}, **({'user_agent': ua} if KIND == 'tizen' else {}))
        await ctx.add_init_script((TIZEN if KIND == 'tizen' else FAKE) + "(function(){var d=Object.getOwnPropertyDescriptor(HTMLVideoElement.prototype,'videoWidth');Object.defineProperty(HTMLVideoElement.prototype,'videoWidth',{configurable:true,get:function(){return window.__nopic?0:d.get.call(this)}})})();")
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        m3u = '#EXTM3U\n#EXTINF:-1 tvg-id="Keshet12.il" group-title="General",Keshet 12\nhttp://127.0.0.1:8099/n1/live.livx/playlist.m3u8\n'
        async def route(r):
            u = r.request.url
            if 'iptv-org.github.io' in u and u.endswith('.m3u'): await r.fulfill(body=m3u, headers={'access-control-allow-origin': '*'})
            elif 'iptv-org.github.io' in u: await r.fulfill(body='[]', headers={'access-control-allow-origin': '*'})
            elif '127.0.0.1' in u: await r.continue_()
            else: await r.abort()
        await pg.route('**/*', route)
        await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(3000)
        ev = pg.evaluate; res = {}
        # a channel that plays fine in the page's player: no switching players (no jump in the picture)
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(6000)
        res['channel with a picture: stays in the page player (no jump)'] = await ev("!document.body.classList.contains('native') && !(window.__nat||window.__av).some(x=>x.startsWith('play ')||x.startsWith('open '))")
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(800)
        # a channel with sound but no picture (4K the page's player can't draw): the TV player takes over
        await ev("window.__nopic=true"); await pg.wait_for_timeout(300)
        await ev("document.querySelectorAll('.card')[1] && 0"); await pg.keyboard.press('Enter')
        for _ in range(40):
            await pg.wait_for_timeout(300)
            if await ev("document.body.classList.contains('native')"): break
        res['full screen → the TV player takes over'] = await ev("document.body.classList.contains('native') && (window.__nat||window.__av).some(x=>x.startsWith('play ')||x.startsWith('open '))")
        res['the page stopped its own player (no double download)'] = await ev("!document.getElementById('video').getAttribute('src') || document.getElementById('video').paused")
        # everything between the viewer and the TV player at the middle of the screen must be see-through
        res['see-through over the picture'] = await ev("""(()=>{let el=document.elementFromPoint(960,400);const bad=[];
          for(let e=el;e;e=e.parentElement){const c=getComputedStyle(e);if(c.visibility!=='hidden'&&c.backgroundColor&&!/rgba\\(0, 0, 0, 0\\)|transparent/.test(c.backgroundColor)&&!/^(osd|cubar|toast)/.test(e.id))bad.push((e.id||e.className||e.tagName)+':'+c.backgroundColor)}
          const h=getComputedStyle(document.documentElement).backgroundColor;if(!/rgba\\(0, 0, 0, 0\\)|transparent/.test(h))bad.push('html:'+h);
          return bad.length?bad.join(','):true})()""")
        await pg.screenshot(path='native.png')
        # OK on a channel only the TV player can show: it stays (the page's player has no picture for it)
        for _ in range(40):                                        # once the TV's player really plays, the channel is remembered as its own
            if await ev("Object.keys(JSON.parse(localStorage.getItem('tv.live.nat2')||'{}')).length>0"): break
            await pg.wait_for_timeout(250)
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(1500)
        res['OK → still on the TV player'] = await ev("document.body.classList.contains('native')")
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300); await pg.keyboard.press('Escape'); await pg.wait_for_timeout(800)
        res['back to the list → TV player stopped'] = await ev("!document.body.classList.contains('native')")
        res['errors'] = errs
        for k, v in res.items(): print(k, ':', v)
        print('NATIVE', 'PASS' if all(v is True for v in res.values() if not isinstance(v, list)) and not errs else 'FAIL')
        await b.close()
asyncio.run(main())
