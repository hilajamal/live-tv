# Samsung: a 4K channel with sound but no picture in the page's player.
#  ok   = the TV's own player can show it — but only once the page's player let go of the TV's picture decoder
#  none = nothing on this TV shows it: one message that stays, no sound over an empty screen, no message again and again
import asyncio, sys, time
from playwright.async_api import async_playwright
from common import launch
from native_film_test import TIZEN
from lg_film_test import UA as LG_UA
KIND = sys.argv[1] if len(sys.argv) > 1 else 'ok'
DEC = """(function(){var a=webapis.avplay,p=a.prepareAsync;a.prepareAsync=function(ok,err){var v=document.getElementById('video');__av.push(v.getAttribute('src')?'busy':'free');
 if(v.getAttribute('src')||%s){setTimeout(function(){err('PLAYER_ERROR_INVALID_OPERATION')},300);return}p(ok,err)}})();""" % ('true' if KIND == 'none' else 'false')
M3U = '#EXTM3U\n#EXTINF:-1 tvg-id="5Sport4K.il" group-title="Sports",5Sport 4K\nhttp://127.0.0.1:8099/fourk/a%d/live.livx/playlist.m3u8\n#EXTINF:-1 tvg-id="5Sport.il" group-title="Sports",5Sport\nhttp://127.0.0.1:8099/n5/live.livx/playlist.m3u8\n' % time.time()
async def main():
    async with async_playwright() as p:
        b = await launch(p); ctx = await b.new_context(viewport={'width': 1920, 'height': 1080}, user_agent=LG_UA if len(sys.argv) > 2 else 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/537.36 (KHTML, like Gecko) 76.0.3809.146/6.0 TV Safari/537.36')
        LG = len(sys.argv) > 2
        # LG: the TV's own pipeline = the stream's address straight in <video> (here it "plays" by using a small film)
        LGJS = """window.__av=[];(function(){var P=HTMLMediaElement.prototype,d=Object.getOwnPropertyDescriptor(P,'src'),c=P.canPlayType;P.canPlayType=function(t){return /mpegurl/i.test(t)?'maybe':c.call(this,t)};
          Object.defineProperty(P,'src',{configurable:true,get:function(){return d.get.call(this)},set:function(v){v=String(v);window.__lgn=0;if(/fourk.*m3u8/.test(v)){__av.push('direct');if(%s){window.__lgn=1;v=window.__lgf}}d.set.call(this,v)}})})();""" % ('true' if KIND == 'ok' else 'false')
        await ctx.add_init_script((LGJS if LG else TIZEN + DEC) + """(function(){var d=Object.getOwnPropertyDescriptor(HTMLVideoElement.prototype,'videoWidth');Object.defineProperty(HTMLVideoElement.prototype,'videoWidth',{configurable:true,get:function(){var o=document.getElementById('osd-title');return !window.__lgn&&o&&/4K/.test(o.textContent)&&document.body.classList.contains('player')?0:d.get.call(this)}})})();
          window.__msg=[];var __l={};setInterval(()=>{for(const id of ['toast','stage-status']){const e=document.getElementById(id);if(!e)continue;const t=e.classList.contains('show')?e.textContent:'';if(t&&t!==__l[id])__msg.push(id+': '+t);__l[id]=t}},50);""")
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        async def route(r):
            u = r.request.url
            if 'iptv-org.github.io' in u: await r.fulfill(body=M3U if u.endswith('.m3u') else '[]', headers={'access-control-allow-origin': '*'})
            elif '127.0.0.1' in u: await r.continue_()
            else: await r.abort()
        await pg.route('**/*', route); await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(2500)
        ev = pg.evaluate; res = {}
        if LG: await ev("(async()=>{const g=u=>fetch('/ch1/'+u).then(r=>r.arrayBuffer());const p=[await g('init.mp4')];for(let i=0;i<15;i++)p.push(await g('index'+i+'.m4s'));window.__lgf=URL.createObjectURL(new Blob(p,{type:'video/mp4'}))})()")
        for d in '60': await pg.keyboard.press(d)
        await pg.wait_for_timeout(2600)
        res['channel: ' + await ev("document.getElementById('osd-title').textContent")] = '4K' in await ev("document.getElementById('osd-title').textContent")
        if LG and KIND == 'ok':
            for _ in range(60):
                await pg.wait_for_timeout(250)
                if await ev("window.__lgn===1&&document.getElementById('video').currentTime>1"): break
            res['LG: the TV\'s own pipeline shows it'] = await ev("window.__lgn===1&&document.getElementById('video').videoWidth>0")
            await pg.wait_for_timeout(8000)
            res['stays there, no messages'] = await ev("window.__lgn===1&&__av.length===1") and not [m for m in await ev("__msg") if 'לא מצליח' in m]
        elif KIND == 'ok':
            t0 = time.time()
            for _ in range(60):
                await pg.wait_for_timeout(250)
                if await ev("document.body.classList.contains('native')"): break
            res['the TV\'s own player shows it (after %.0f s)' % (time.time() - t0)] = await ev("document.body.classList.contains('native')")
            res['the page\'s player let go of the picture first'] = await ev("__av.includes('free') && !__av.includes('busy')")
            res['no messages on the screen'] = not [m for m in await ev("__msg") if 'לא מציג' in m or 'לא מצליח' in m]
            await pg.keyboard.press('Enter'); await pg.wait_for_timeout(1200)
            res['OK: the picture stays'] = await ev("document.body.classList.contains('native')")
            await pg.keyboard.press('PageDown'); await pg.wait_for_timeout(3500)
            res['next channel plays in the page'] = await ev("!document.body.classList.contains('native') && document.getElementById('video').videoWidth>0 && !document.getElementById('video').paused")
            await pg.keyboard.press('PageUp'); t0 = time.time()
            for _ in range(40):
                await pg.wait_for_timeout(100)
                if await ev("document.body.classList.contains('native')"): break
            res['coming back: straight there (%.1f s)' % (time.time() - t0)] = time.time() - t0 < 2.5
        else:
            for _ in range(80):
                await pg.wait_for_timeout(500)
                if 'לא מצליחה' in await ev("document.getElementById('stage-status').textContent"): break
            m = await ev("document.getElementById('stage-status').textContent"); res['says so: ' + m] = 'לא מצליחה' in m and 'ערוץ 55' in m
            res['no sound over an empty screen'] = await ev("!document.getElementById('video').getAttribute('src') || document.getElementById('video').paused")
            n = len(await ev("__msg")); await pg.wait_for_timeout(20000)
            res['nothing pops up again in 20 s'] = len(await ev("__msg")) == n
            res['the message is still there'] = 'לא מצליחה' in await ev("document.getElementById('stage-status').textContent")
            res['pop-up messages on the way'] = [x for x in await ev("__msg") if x.startswith('toast')]
            await pg.screenshot(path='live4k_none.png')
            for d in '55': await pg.keyboard.press(d)
            await pg.wait_for_timeout(5500)
            res['channel 55 plays, message gone'] = await ev("document.getElementById('video').videoWidth>0 && !document.getElementById('stage-status').textContent")
        res['errors'] = errs
        for k, v in res.items(): print(k, ':', v)
        if not all(v is True for v in res.values() if not isinstance(v, list)): print(await ev("__av"), (await ev("__msg"))[-12:]); print('\n'.join(__import__('json').loads(await ev("localStorage.getItem('tv.dbg')||'[]'"))[-40:]))
        print('LIVE4K', 'PASS' if all(v is True for v in res.values() if not isinstance(v, list)) and not res.get('pop-up messages on the way') and not errs else 'FAIL')
        await b.close()
asyncio.run(main())
