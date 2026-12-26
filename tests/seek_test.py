# Moving inside a film on the TV's own player: how long from letting go of the arrow until the film is seen again,
# nothing covers the picture on a short jump, presses during a jump aren't lost; and the year's brackets in film titles.
# The TV player is faked with a slow seek.   usage: python3 seek_test.py [tizen|android|lg]
import asyncio, sys, time
from playwright.async_api import async_playwright
from common import launch
import native_film_test as N
from lg_film_test import UA as LG_UA
KIND = sys.argv[1] if len(sys.argv) > 1 else 'tizen'
LAT = 700
SLOW_T = "(function(){var a=webapis.avplay,L=null,sl=a.setListener,busy=false,o=a.seekTo;a.setListener=function(l){L=l;sl(l)};a.seekTo=function(m,ok,err){if(busy)throw new Error('InvalidStateError');busy=true;L.onbufferingstart();window.__av.push('ask '+Math.round(m/1000));setTimeout(function(){busy=false;o(m,function(){});L.onbufferingcomplete();ok&&ok()},%d)}})();" % LAT
SLOW_A = "(function(){var a=AndroidApp,n=a.nSeek,s=a.nState,b=0;a.nSeek=function(x){b=Date.now()+%d;__av.push('ask '+Math.round(x));n(x)};a.nState=function(){var j=JSON.parse(s());if(Date.now()<b){j.buf=true;j.playing=false;j.ready=false}return JSON.stringify(j)}})();" % LAT
# LG plays films in its <video>: the jumps are counted there
LGASK = "window.__av=[];(function(){var d=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'currentTime');Object.defineProperty(HTMLMediaElement.prototype,'currentTime',{configurable:true,get:function(){return d.get.call(this)},set:function(v){if(this.id==='video'&&document.body.classList.contains('player'))__av.push('ask '+Math.round(v));d.set.call(this,v)}})})();"
async def main():
    async with async_playwright() as p:
        b = await launch(p)
        ua = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/537.36 (KHTML, like Gecko) 76.0.3809.146/6.0 TV Safari/537.36' if KIND == 'tizen' else LG_UA if KIND == 'lg' else None
        ctx = await b.new_context(viewport={'width': 1920, 'height': 1080}, **({'user_agent': ua} if ua else {}))
        await ctx.add_init_script(N.CREDS + ({'tizen': N.TIZEN + SLOW_T, 'android': N.ANDROID + SLOW_A}.get(KIND) or LGASK))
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
        for _ in range(40):
            await pg.wait_for_timeout(250)
            if await ev("(document.body.classList.contains('native')||%d) && document.getElementById('video').currentTime > 1 && document.getElementById('jfload').classList.contains('hidden')" % (KIND == 'lg')): break
        await pg.wait_for_timeout(3000)
        # sampled every 30 ms inside the page: what covers the film, where it is
        await ev("""window.__s=[];setInterval(()=>{const l=document.getElementById('jfload'),v=document.getElementById('video');
          __s.push([Date.now(),l.classList.contains('hidden')?0:l.classList.contains('mini')?1:2,v.currentTime])},30)""")
        async def jump(k, n):
            c0 = await ev("document.getElementById('video').currentTime"); a0 = await ev("__av.filter(x=>x.startsWith('ask')).length")
            for i in range(n): await key(k); await pg.wait_for_timeout(150 if i < n - 1 else 0)
            t0 = await ev("Date.now()"); await pg.wait_for_timeout(6000)
            s = await ev("__s.filter(x=>x[0]>=%d)" % t0)
            asks = await ev("__av.filter(x=>x.startsWith('ask')).length") - a0
            covered = [x for x in s if x[1]]; full = [x for x in s if x[1] == 2]
            return (covered[-1][0] - t0) / 1000 if covered else 0, bool(full), s[-1][2] - c0 - 6, asks
        t, full, moved, asks = await jump('ArrowRight', 1)
        res['one press: film is back after %.1f s (the TV player itself needs %.1f)' % (t, LAT / 1000)] = t < 2.0 or t
        res['the picture is not covered on a short jump'] = not full
        t, full, moved, asks = await jump('ArrowRight', 4)
        res['4 quick presses = one jump (%d), +%.0f s, back after %.1f s' % (asks, moved, t)] = asks == 1 and 30 < moved < 45 and t < 2.0
        # a second jump while the first is still on its way is not lost
        c0 = await ev("document.getElementById('video').currentTime")
        await key('ArrowRight'); await pg.wait_for_timeout(700); await key('ArrowRight'); await pg.wait_for_timeout(5000)
        c1 = await ev("document.getElementById('video').currentTime")
        res['pressing again during a jump is not lost (+%.0f s)' % (c1 - c0 - 5.7)] = 14 < c1 - c0 - 5.7 < 25
        t, full, moved, asks = await jump('ArrowLeft', 2)
        res['back 20 s (%.0f), after %.1f s' % (moved, t)] = -26 < moved < -14 and t < 2.0
        # held arrow: nothing jumps until it is let go
        a0 = await ev("__av.filter(x=>x.startsWith('ask')).length")
        await pg.keyboard.down('ArrowLeft'); await pg.wait_for_timeout(600); mid = await ev("__av.filter(x=>x.startsWith('ask')).length") - a0
        await pg.keyboard.up('ArrowLeft'); await pg.wait_for_timeout(900)
        res['held: jumps only when let go'] = mid == 0 and await ev("__av.filter(x=>x.startsWith('ask')).length") - a0 == 1
        await pg.wait_for_timeout(2500)
        for _ in range(12): await key('ArrowLeft'); await pg.wait_for_timeout(100)
        await pg.wait_for_timeout(3000)
        if KIND == 'tizen': res['never asks for second 0 (Samsung can\'t)'] = await ev("__av.filter(x=>x.startsWith('ask')).every(x=>+x.split(' ')[1]>=1)")
        # titles
        t = await ev("document.getElementById('cu-prog').textContent")
        res['title: ' + ascii(t)] = '\u200f(' in t and ')\u200f' in t
        res['errors'] = errs
        for k, v in res.items(): print(k, ':', v)
        print('SEEK', 'PASS' if all(v is True for v in res.values() if not isinstance(v, list)) and not errs else 'FAIL')
        await b.close()
if __name__ == '__main__': asyncio.run(main())
