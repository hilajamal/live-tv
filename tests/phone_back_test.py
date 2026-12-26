# iPhone, iPad, Android phone/tablet: from every VOD screen there is a button that leads out, with touch alone.   python3 phone_back_test.py
import asyncio, re, sys
from playwright.async_api import async_playwright
from common import launch, ENGINE
import native_film_test as N
IP = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'
AN = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'
CASES = {'iphone': (IP, 390, 844), 'iphone-side': (IP, 844, 390), 'iphone-small': (IP, 320, 568), 'ipad': (IP.replace('iPhone;', 'iPad;'), 820, 1180)} if ENGINE == 'webkit' or 'iphone' in sys.argv else {'android': (AN, 412, 915), 'tablet': (AN.replace(' Mobile', ''), 1280, 800)}
M3U = '#EXTM3U\n' + ''.join('#EXTINF:-1 tvg-id="X%d.il@SD" group-title="General",Ch %d\nhttp://127.0.0.1:8099/live/kan11/live.livx/playlist.m3u8\n' % (i, i) for i in range(30))
# Safari's engine on Linux has no HLS player: there the film is a clock (3 minutes), so that the page's part is still checked
CLOCK = """(()=>{const P=HTMLMediaElement.prototype,S=new WeakMap(),g=v=>{let s=S.get(v);if(!s)S.set(v,s={t:0,at:0,on:false,src:false});return s},now=s=>Math.min(180,s.on?s.t+(performance.now()-s.at)/1000:s.t),fire=(v,...n)=>setTimeout(()=>n.forEach(x=>v.dispatchEvent(new Event(x))),30);
 const def=(k,get,set)=>Object.defineProperty(P,k,{configurable:true,get,set});
 def('duration',function(){return g(this).src?180:NaN}); def('readyState',function(){return g(this).src?4:0}); def('paused',function(){return !g(this).on}); def('videoWidth',()=>1280);
 def('currentTime',function(){return now(g(this))},function(t){const s=g(this);s.t=+t;s.at=performance.now();fire(this,'seeking','seeked','timeupdate')});
 const start=v=>{const s=g(v);if(window.__stall)return;if(!s.src){s.src=true;s.t=0;fire(v,'loadedmetadata','loadeddata','canplay')}};
 def('src',function(){return this.getAttribute('data-src')||''},function(u){this.setAttribute('data-src',u);g(this).src=false;if(u)start(this)}); def('currentSrc',function(){return this.src});
 P.load=function(){}; P.canPlayType=()=>'probably'; P.play=function(){start(this);const s=g(this);if(!s.src)return Promise.resolve();if(!s.on){s.on=true;s.at=performance.now()}fire(this,'play','playing');return Promise.resolve()}; P.pause=function(){const s=g(this);if(s.on){s.t=now(s);s.on=false;fire(this,'pause')}};
 setInterval(()=>document.querySelectorAll('video').forEach(v=>{if(!v.paused)v.dispatchEvent(new Event('timeupdate'))}),250)})();"""
async def main():
    async with async_playwright() as p:
        b = await launch(p); allok = True
        for name, (ua, vw, vh) in CASES.items():
            ctx = await b.new_context(viewport={'width': vw, 'height': vh}, is_mobile=True, has_touch=True, user_agent=ua, device_scale_factor=2)
            await ctx.add_init_script(N.CREDS + (CLOCK if ENGINE == 'webkit' or 'clock' in sys.argv else '')); pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
            slow = [False]
            async def route(r):
                u = r.request.url
                if slow[0] and re.search(r'm3u8|/stream|\.ts', u): return                          # the server is still getting it ready
                if 'iptv-org.github.io' in u: await r.fulfill(body=M3U if u.endswith('.m3u') else '[]', headers={'access-control-allow-origin': '*'})
                elif '127.0.0.1' in u: await r.continue_()
                else: await r.abort()
            await pg.route('**/*', route); await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(3000)
            ev = pg.evaluate; res = {}; w = pg.wait_for_timeout
            # really reachable: in the window, big enough for a finger, and nothing lies over it
            async def tap(sel):
                q = await ev("s=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,t=document.elementFromPoint(x,y);return [x,y,r.width,r.height,!!t&&(t===e||e.contains(t)),r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight,e.innerText.trim()]}", sel)
                if not q or not q[4] or not q[5] or q[3] < 40: return None
                await pg.touchscreen.tap(q[0], q[1]); await w(700); return q[6].replace('\n', ' ')
            async def shown():                                     # the controls, freshly opened: 4 seconds from now
                if await ev("document.getElementById('fp').classList.contains('on')"): await pg.touchscreen.tap(vw / 2, vh * .3); await w(300)
                await pg.touchscreen.tap(vw / 2, vh * .3); await w(250)
            vod = lambda: ev("document.body.classList.contains('vod-open')")
            async def enter(): await ev("document.querySelector('[data-action=jf]').click()"); await w(2200)
            await enter(); res['in the library'] = await vod(); await pg.screenshot(path='/tmp/pb_%s_lib.png' % name)
            over = await ev("(()=>{const a=document.querySelector('#vod-back').getBoundingClientRect();return [...document.querySelectorAll('.vod-search,.vt-tab,.vod-head h2,.vr h3')].filter(e=>e.offsetParent).some(e=>{const r=e.getBoundingClientRect();return r.top<a.bottom&&r.bottom>a.top&&r.left<a.right&&r.right>a.left})})()"); res['covers nothing'] = not over
            res['search box and server button: right size, inside the screen'] = await ev("(()=>{const a=[...document.querySelectorAll('.vod-head > *,.vod-head .jf-srv')].filter(e=>e.offsetParent).map(e=>e.getBoundingClientRect());return a.every(r=>r.height<90&&r.left>=-1&&r.right<=innerWidth+1)})()")
            await ev("document.querySelector('#vod').scrollTop=400"); await w(200)
            t = await tap('#vod-back'); res['library, scrolled down: "%s" → TV' % t] = t is not None and 'לטלוויזיה' in t and not await vod() and await ev("!!document.querySelector('#rows .card').offsetParent")
            # a programme's page
            await enter(); await ev("document.querySelector('#vod').scrollTop=0"); await w(200); tb = await ev("(()=>{const r=[...document.querySelectorAll('.vt-tab')].find(e=>/סדרות/.test(e.textContent)).getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()"); await pg.touchscreen.tap(*tb); await w(1800); n = await ev("document.querySelectorAll('#vod-rows .vc').length"); got = False; res['a tab answers a finger'] = await ev("/סדרות/.test(document.querySelector('.vt-tab.on').textContent)")
            for i in range(min(n, 14)):
                await ev("i=>document.querySelectorAll('#vod-rows .vc')[i].click()", i); await w(700)
                if await ev("!document.getElementById('vod-eps').classList.contains('hidden')"): got = True; break
                for _ in range(4):
                    if await ev("document.getElementById('vod-ask').classList.contains('hidden') && !document.body.classList.contains('player') && document.body.classList.contains('vod-open')"): break
                    await ev("tvBack()"); await w(300)
            await pg.screenshot(path='/tmp/pb_%s_eps.png' % name)
            t = await tap('#vod-back'); res['a series: "%s" → library' % t] = got and t is not None and 'לטלוויזיה' not in t and await vod() and await ev("document.getElementById('vod-eps').classList.contains('hidden')")
            # a film: while it loads, and while it plays
            async def film():
                await ev("document.querySelectorAll('#vod-rows .vc')[0].click()"); await w(500)
                if await ev("!document.getElementById('vod-ask').classList.contains('hidden')"): await ev("document.querySelector('#vod-ask button').click()")
            await ev("tvBack()"); await w(300); await enter()
            slow[0] = True; await ev('window.__stall=true'); await film(); await w(4500); await pg.screenshot(path='/tmp/pb_%s_load.png' % name); t = await tap('#jl-back'); slow[0] = False; await ev('window.__stall=false')
            res['a film that loads: "%s" → library' % t] = t is not None and await vod() and not await ev("document.body.classList.contains('player')")
            await film()
            for _ in range(80):                                   # a fresh test server takes 9 seconds over its first film, like a real one
                await w(250)
                if await ev("(()=>{const v=document.getElementById('video');return v.readyState>=3&&v.currentTime>1&&!document.body.classList.contains('jfl')})()"): break
            await w(600); await shown(); await w(400); await pg.screenshot(path='/tmp/pb_%s_film.png' % name)
            under = await ev("""(()=>{const top=(id,cls)=>{const e=document.getElementById(id),h=e.innerHTML,c=e.className,p=e.style.cssText;e.classList.remove('hidden');e.style.pointerEvents='auto';if(!e.innerHTML)e.innerHTML='<div class="sb"><div>שורה</div></div>';
                const t=id==='subs'?e.firstElementChild:e,r=t.getBoundingClientRect(),x=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2),ok=!!x&&(e===x||e.contains(x));e.className=c;e.innerHTML=h;e.style.cssText=p;return ok};return ['subs','skip','jfnext','langpick'].filter(i=>!top(i))})()"""); res['what belongs on the film is above it %s' % under] = not under
            res['the film\'s buttons are inside the screen, none on another'] = await ev("(()=>{const b=[...document.querySelectorAll('#fp button,#fp-track')].filter(e=>e.offsetParent).map(e=>e.getBoundingClientRect());return b.length>=6&&b.every(r=>r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&r.height>=40)&&!b.some((x,i)=>b.some((y,k)=>k>i&&x.left<y.right-1&&y.left<x.right-1&&x.top<y.bottom-1&&y.top<x.bottom-1))})()")
            now = lambda: ev("document.getElementById('video').currentTime"); D = await ev("document.getElementById('video').duration")
            # drag: from where it is to three quarters, then back to a quarter; the time shows while dragging, the film moves on letting go
            async def drag(to):
                q = await ev("(()=>{const r=document.getElementById('fp-track').getBoundingClientRect();return [r.left,r.width,r.top+r.height/2]})()"); seen = None; before = await now()
                for i, (kind, f) in enumerate((('pointerdown', .5), ('pointermove', (to + .5) / 2), ('pointermove', to), ('pointerup', to))):
                    if kind == 'pointerup': seen = await ev("getComputedStyle(document.getElementById('fp-tip')).display + document.getElementById('fp-tip').textContent"); still = abs(await now() - before) < 3
                    if to == .25 and kind == 'pointerup': await ev("document.body.classList.add('jfl');document.getElementById('jfload').classList.remove('hidden')")      # the film got stuck in the middle of a drag
                    if to == .75 and kind == 'pointerup': await pg.screenshot(path='/tmp/pb_%s_drag.png' % name)
                    await ev("([k,x,y])=>document.getElementById('fp-track').dispatchEvent(new PointerEvent(k,{bubbles:true,cancelable:true,clientX:x,clientY:y,pointerId:1,pointerType:'touch'}))", [kind, q[0] + q[1] * f, q[2]]); await w(120)
                await ev("document.body.classList.remove('jfl');document.getElementById('jfload').classList.add('hidden')")
                await w(1200); return seen, still, await now()
            for to in (.75, .25):
                await shown()
                seen, still, n1 = await drag(to); res['dragged to %d%%: %s, film at %.0f of %.0f' % (to * 100, seen, n1, D)] = seen.startswith('block') and still and abs(n1 - D * to) < 6
            await w(1500); await shown(); await w(300)
            async def quick(sel, k):
                q = await ev("s=>{const r=document.querySelector(s).getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}", sel)
                for _ in range(k): await pg.touchscreen.tap(*q); await w(150)
            a0 = await now(); await quick('[data-p=fwd]', 3); await w(1500); a1 = await now(); res['three taps on +10: %.0f → %.0f' % (a0, a1)] = 26 < a1 - a0 < 36
            await quick('[data-p=back]', 1); await w(1300); a2 = await now(); res['-10: %.0f → %.0f' % (a1, a2)] = -11 < a2 - a1 < -4
            await quick('[data-p=pp]', 1); await w(400); z1 = await now(); await w(5000); res['pause: stands still and the buttons stay'] = abs(await now() - z1) < .1 and await ev("document.getElementById('fp').classList.contains('on')")
            await quick('[data-p=pp]', 1); await w(5600); res['goes on, and the buttons go away by themselves'] = await now() > z1 + 2 and not await ev("document.getElementById('fp').classList.contains('on')")
            await pg.touchscreen.tap(vw / 2, vh * .3); await w(500); res['a touch brings them back'] = await ev("document.getElementById('fp').classList.contains('on')")
            t = await tap('[data-p=close]'); res['a film that plays: ✕ → library'] = t is not None and await vod() and not await ev("document.body.classList.contains('player')||document.body.classList.contains('filmt')")
            t = await tap('#vod-back'); res['and out to the TV'] = t is not None and not await vod(); res['errors %s' % errs[:2]] = not errs
            print(name)
            for k, v in res.items(): print('  ' if v else 'XX', k); allok = allok and bool(v)
            await ctx.close()
        print('PHONEBACK', 'PASS' if allok else 'FAIL'); await b.close()
if __name__ == '__main__': asyncio.run(main())
