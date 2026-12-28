# A channel on a phone: pause, 10 seconds back and forward, a bar to drag along the programme, start over, back to live, a past programme — by touch alone.
import asyncio, json, re, sys
from playwright.async_api import async_playwright
from common import launch
import time
from phone_back_test import IP, AN
def iso(t): return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(t))
NOW = time.time()
def progs(ids): return [{'title': t, 'description': '', 'since': iso(NOW + a * 60), 'till': iso(NOW + b * 60), 'live': {'id': int(i)}, 'images': {}} for i in ids for a, b, t in (*[(-160 - 60 * k, -100 - 60 * k, 'תוכנית לפני %d' % k) for k in range(8, 0, -1)], (-160, -100, 'תוכנית מוקדמת'), (-100, -40, 'תוכנית שהסתיימה'), (-40, 20, 'תוכנית עכשיו'), (20, 80, 'תוכנית הבאה'), *[(80 + 60 * k, 140 + 60 * k, 'בהמשך %d' % k) for k in range(6)])]
m3u = '#EXTM3U\n#EXTINF:-1 tvg-id="Kan11.il@SD" group-title="General",Kan 11\nhttp://127.0.0.1:8099/live/kan11/live.livx/playlist.m3u8\n#EXTINF:-1 tvg-id="Keshet12.il@SD" group-title="General",Keshet 12\nhttp://127.0.0.1:8099/redir/ch2/master.m3u8\n'
# an iPhone's own player, made of hls.js: opens a broadcast at its live end, and only a moment later says how far back it goes
IOS = """(()=>{const P=HTMLMediaElement.prototype,d=Object.getOwnPropertyDescriptor(P,'src'),k=Object.getOwnPropertyDescriptor(P,'seekable');const off=v=>{if(v.__h){const h=v.__h;v.__h=null;h.destroy()}};
 Object.defineProperty(P,'src',{configurable:true,get(){return d.get.call(this)},set(u){if(!/m3u8/.test(u)||/^blob:/.test(u)){if(!/^blob:/.test(u))off(this);d.set.call(this,u);return}off(this);const h=this.__h=new Hls({liveSyncDurationCount:3,enableWorker:false});this.__t=0;h.on('hlsLevelLoaded',()=>{this.__t=this.__t||Date.now()});h.loadSource(u);h.attachMedia(this)}});
 Object.defineProperty(P,'seekable',{configurable:true,get(){if(!this.__h)return k.get.call(this);let l=null;try{l=this.__h.levels[Math.max(0,this.__h.currentLevel)].details}catch(e){}if(!l||!this.__t||Date.now()-this.__t<1500)return{length:0};return{length:1,start:()=>l.fragments[0].start,end:()=>l.edge-4}}});
 const ct=Object.getOwnPropertyDescriptor(P,'currentTime');Object.defineProperty(P,'currentTime',{configurable:true,get(){return ct.get.call(this)},set(t){if(this.__h&&(this.__h.__deaf||0)<2&&window.__deaf){this.__h.__deaf=(this.__h.__deaf||0)+1;return}ct.set.call(this,t)}});
 const ra=P.removeAttribute;P.removeAttribute=function(n){if(n==='src')off(this);return ra.call(this,n)}})();"""
async def main():
    global NOW
    async with async_playwright() as p:
        b = await launch(p); allok = True
        for name, ua, vw, vh, js in (('iphone', IP, 390, 844, IOS), ('iphone small', IP, 320, 568, IOS), ('iphone on its side', IP, 844, 390, IOS), ('android', AN, 412, 915, '')):
            if len(sys.argv) > 1 and name not in sys.argv[1].split(','): continue
            NOW = time.time(); ctx = await b.new_context(viewport={'width': vw, 'height': vh}, is_mobile=True, has_touch=True, user_agent=ua, device_scale_factor=2); await ctx.add_init_script(js or '0'); pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
            async def route(r):
                u = r.request.url; H = {'access-control-allow-origin': '*'}
                if 'iptv-org.github.io' in u: await r.fulfill(body=m3u if u.endswith('.m3u') else '[]', headers=H)
                elif 'web.freetv.tv' in u and '/programmes' in u: await r.fulfill(body=json.dumps(progs([a or c for a, c in re.findall(r'liveId%5B%5D=(\d+)|liveId\[\]=(\d+)', u)])), headers={**H, 'content-type': 'application/json'})
                elif 'web.freetv.tv' in u: await r.fulfill(body='{"items":[]}', headers=H)
                elif '127.0.0.1' in u: await r.continue_()
                else: await r.abort()
            await pg.route('**/*', route); await pg.goto('http://127.0.0.1:8099/app/index.html'); ev = pg.evaluate; w = pg.wait_for_timeout; await w(3000); res = {}
            async def tap(sel):
                q = await ev("s=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,t=document.elementFromPoint(x,y);return [x,y,!!t&&e.contains(t)&&r.height>=40&&r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight]}", sel)
                if not q or not q[2]: return False
                await pg.touchscreen.tap(q[0], q[1]); await w(350); return True
            on = lambda: ev("document.getElementById('fp').classList.contains('on')")
            async def show():
                if not await on(): await pg.touchscreen.tap(vw / 2, vh * .27); await w(350)
            async def act(sel):                                     # the controls go away after 4 seconds: a finger that comes just then taps again
                await show()
                if await tap(sel): return True
                await w(700); await show(); return await tap(sel)
            low = lambda: ev("document.getElementById('fp-name').innerText.replace(/\\n/g,' ')")
            async def behind():                                     # minutes behind the broadcast, by the picture's own place in the stream
                await show(); await w(300); t = await low(); m = re.search(r'לפני (\d+):(\d+) שע', t)
                if m: return int(m.group(1)) * 60 + int(m.group(2))
                m = re.search(r'לפני (\d+) דק', t); s = re.search(r'לפני (\d+) שנ', t); return int(m.group(1)) if m else int(s.group(1)) / 60 if s else 0
            plays = lambda: ev("(()=>{const v=document.getElementById('video');return !v.paused&&v.readyState>2})()")
            await ev("document.querySelectorAll('#rows .card')[0].click()"); await w(1200)
            if not await ev("document.body.classList.contains('player')"): await ev("document.querySelector('[data-t=full]').click()")
            await w(3500); await show(); res['live: %s' % await low()] = await plays() and 'שידור חי' in await low() and 'תוכנית עכשיו' in await low()
            res['all the buttons in reach, none on another'] = await ev("(()=>{const b=[...document.querySelectorAll('#fp button,#fp-track')].filter(e=>e.offsetParent&&getComputedStyle(e).visibility!=='hidden').map(e=>e.getBoundingClientRect());return b.length>=8&&b.every(r=>r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&r.height>=40)&&!b.some((x,i)=>b.some((y,k)=>k>i&&x.left<y.right-1&&y.left<x.right-1&&x.top<y.bottom-1&&y.top<x.bottom-1))})()")
            await pg.screenshot(path='/tmp/pl_%s.png' % name.replace(' ', '_'))
            await w(4500)                                          # the controls are gone by now: opened again, with 4 seconds ahead
            res['pause'] = await act('#fp-pp') and not await plays(); await w(5000); res['stays paused, with the buttons'] = not await plays() and await on()
            res['and on again'] = await tap('#fp-pp'); await w(1500); res['plays after it'] = await plays()
            await act('#fp-back'); await w(4500); n = await behind(); res['one touch back from live: %d seconds' % (n * 60)] = 18 <= n * 60 <= 40 and await plays(); await act('#fp-live'); await w(3500)
            for _ in range(6): await act('#fp-back')
            await w(4500); n = await behind(); res['six times 10 seconds back: %.1f minutes' % n] = .9 <= n <= 1.8 and await plays()
            c0 = await ev("document.getElementById('video').currentTime"); await act('#fp-fwd'); await w(1500); res['10 seconds forward'] = 9 < await ev("document.getElementById('video').currentTime") - c0 < 16
            res['start over'] = await act('#fp-start'); await w(5000); n = await behind(); res['from the start of the programme: %d minutes' % n] = 38 <= n <= 42 and await plays()
            await show(); await pg.screenshot(path='/tmp/pl_%s_back.png' % name.replace(' ', '_'))
            # drag to the middle of the programme (30 minutes in, 10 minutes ago)
            q = await ev("(()=>{const r=document.getElementById('fp-track').getBoundingClientRect();return [r.left,r.width,r.top+r.height/2]})()")
            for k, f in (('pointerdown', .1), ('pointermove', .3), ('pointermove', .5), ('pointerup', .5)):
                if k == 'pointerup': tip = await ev("getComputedStyle(document.getElementById('fp-tip')).display+' '+document.getElementById('fp-tip').textContent")
                await ev("([k,x,y])=>document.getElementById('fp-track').dispatchEvent(new PointerEvent(k,{bubbles:true,cancelable:true,clientX:x,clientY:y,pointerId:1}))", [k, q[0] + q[1] * f, q[2]]); await w(120)
            await w(4500); n = await behind(); res['dragged to the middle (%s): %d minutes behind' % (tip, n)] = tip.startswith('block') and 'לפני' in tip and 8 <= n <= 12 and await plays()
            res['back to live'] = await act('#fp-live'); await w(4000); res['live again'] = await behind() == 0 and await plays() and not await ev("document.body.classList.contains('ts')")
            res['the programmes'] = await act('#fp [data-p=list]'); res['can be closed by touch'] = await tap('#pl-x') and not await ev("document.getElementById('plist').classList.contains('show')")
            await act('#fp [data-p=list]'); i = await ev("[...document.querySelectorAll('.pl-it')].findIndex(e=>/שהסתיימה/.test(e.textContent))"); await ev("i=>{const e=document.querySelectorAll('.pl-it')[i],b=document.getElementById('pl-items');b.scrollTop+=e.getBoundingClientRect().top-b.getBoundingClientRect().top-20}", i); await w(200)
            q = await ev("i=>{const r=document.querySelectorAll('.pl-it')[i].getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}", i); await pg.touchscreen.tap(*q); await w(5500); n = await behind(); t = await low()
            res['a programme that ended, from its start: %d minutes (%s)' % (n, t)] = 97 <= n <= 102 and 'שהסתיימה' in t and await plays() and not await ev("document.getElementById('plist').classList.contains('show')")
            # scrolled with a finger to one from hours ago: the list moves, the channel underneath stays
            await act('#fp [data-p=list]'); await w(300); cdp = await ctx.new_cdp_session(pg); ch0 = await ev("document.getElementById('pl-ch').textContent"); top0 = await ev("document.getElementById('pl-items').scrollTop")
            async def swipe(dy):
                y = vh * (.35 if dy > 0 else .6); await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': vw / 2, 'y': y}]})
                for k in range(1, 9): await cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': vw / 2, 'y': y + dy * k / 8}]}); await w(16)
                await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); await w(700)
            for _ in range(8):
                await swipe(vh * .3)
                if await ev("(()=>{const e=[...document.querySelectorAll('.pl-it')].find(e=>/לפני 5/.test(e.textContent));if(!e)return false;const r=e.getBoundingClientRect(),b=document.getElementById('pl-items').getBoundingClientRect();return r.top>=b.top&&r.bottom<=b.bottom})()"): break
            res['scrolling the list by finger moves the list, not the channel (%s)' % await ev("document.getElementById('fp-name').textContent")] = await ev("document.getElementById('pl-items').scrollTop") < top0 and await ev("document.getElementById('plist').classList.contains('show')&&document.getElementById('pl-ch').textContent") == ch0
            # an iPhone also tells the page about the finger that scrolled (Chrome cancels it)
            await ev("""(()=>{const e=document.querySelector('.pl-it'),t=(y)=>new Touch({identifier:1,target:e,clientX:150,clientY:y}),f=(n,y)=>e.dispatchEvent(new TouchEvent(n,{bubbles:true,cancelable:true,touches:n==='touchend'?[]:[t(y)],changedTouches:[t(y)]}));f('touchstart',500);f('touchmove',350);f('touchend',200)})()"""); await w(2500)
            res['nor the way an iPhone reports it (%s)' % await ev("document.getElementById('fp-name').textContent")] = 'כאן 11' in await ev("(document.getElementById('fp').classList.contains('on')?'':(document.getElementById('osd').innerText+' '))+document.querySelector('.playing-now')?.innerText+document.getElementById('pl-ch').textContent") and await ev("document.body.classList.contains('ts')")
            q = await ev("(()=>{const r=[...document.querySelectorAll('.pl-it')].find(e=>/לפני 5/.test(e.textContent)).getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()"); await pg.touchscreen.tap(*q); await w(6500); n = await behind(); t = await low()
            res['one from hours ago plays from its start: %d minutes (%s)' % (n, t)] = 455 <= n <= 465 and 'לפני 5' in t and 'כאן 11' in t and await plays()
            if js:
                await act('#fp-live'); await w(3000); await ev("window.__deaf=1"); await act('#fp-start'); await w(8000); n = await behind(); await ev("window.__deaf=0"); res['a jump the player missed is made again: %d minutes' % n] = 38 <= n <= 43 and await plays()
            # a channel whose broadcaster keeps nothing: pause works, nothing that doesn't is offered
            await act('#fp [data-p=next]'); await w(4000); await show(); res['next channel: %s' % await low()] = 'Keshet' in await low() or '12' in await low()
            res['only what works there'] = await ev("getComputedStyle(document.getElementById('fp-back')).visibility==='hidden'&&!document.getElementById('fp-start').offsetParent&&!document.getElementById('fp-live').offsetParent&&!!document.getElementById('fp-pp').offsetParent")
            await act('#fp [data-p=list]'); await w(300); q = await ev("(()=>{const e=document.querySelector('.pl-it.past');if(!e)return null;const b=document.getElementById('pl-items');b.scrollTop+=e.getBoundingClientRect().top-b.getBoundingClientRect().top-10;const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()")
            if q: await pg.touchscreen.tap(*q); await w(400); res['a past programme there: says why not'] = 'אין צפייה חוזרת' in await ev("document.getElementById('toast').textContent")
            await tap('#pl-x'); await w(300)
            res['pause there'] = await act('#fp-pp') and not await plays(); await tap('#fp-pp'); await w(900); res['and on'] = await plays()
            res['favourite'] = await act('#fp-fav') and await ev("document.getElementById('fp-fav').classList.contains('f')")
            res['out'] = await act('#fp [data-p=close]') and not await ev("document.body.classList.contains('player')||document.body.classList.contains('livet')||document.getElementById('fp').classList.contains('on')")
            # the small picture above the channels
            await w(600); await ev("[...document.querySelectorAll('#rows .card')].find(e=>/כאן 11/.test(e.textContent)).click()"); await w(1200)
            if await ev("document.body.classList.contains('player')"): await act('#fp [data-p=close]')
            await w(2500); r = await ev("(()=>{const r=document.getElementById('stage').getBoundingClientRect();return [r.left,r.top,r.right,r.bottom]})()"); mid = ((r[0] + r[2]) / 2, r[1] + (r[3] - r[1]) * .2)
            async def mshow():
                if not await on(): await pg.touchscreen.tap(*mid); await w(400)
            await mshow(); res['small picture: a touch opens the controls, it stays small'] = await on() and not await ev("document.body.classList.contains('player')"); await pg.screenshot(path='/tmp/pl_%s_mini.png' % name.replace(' ', '_'))
            fits = "(()=>{const s=document.getElementById('stage').getBoundingClientRect(),b=[...document.querySelectorAll('#fp button,#fp-track')].filter(e=>e.offsetParent&&getComputedStyle(e).visibility!=='hidden').map(e=>[e.dataset.p||e.id,e.getBoundingClientRect()]);const bad=b.filter(([n,r])=>r.left<s.left-1||r.right>s.right+1||r.top<s.top-1||r.bottom>s.bottom+1).map(x=>x[0]);b.forEach(([m,x],i)=>b.forEach(([n,y],k)=>{if(k>i&&x.left<y.right-1&&y.left<x.right-1&&x.top<y.bottom-1&&y.top<x.bottom-1)bad.push(m+'/'+n)}));return [b.length,bad]})()"
            z = await ev(fits); res['all inside the picture, none on another %s' % z] = z[0] >= 7 and not z[1]
            async def mtap(sel, again=True):
                await mshow(); q = await ev("s=>{const r=document.querySelector(s).getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,t=document.elementFromPoint(x,y);return [x,y,!!t&&document.querySelector(s).contains(t)]}", sel)
                if not q[2]:
                    if not again: return False
                    await w(700); return await mtap(sel, False)
                await pg.touchscreen.tap(q[0], q[1]); await w(350); return True
            res['small: pause'] = await mtap('#fp-pp') and not await plays(); await mtap('#fp-pp'); await w(1000)
            res['small: start over'] = await mtap('#fp-start'); await w(6500); await mshow(); t = await ev("document.getElementById('fp-name').textContent"); z = await ev(fits); res['small: from the start (%s) %s' % (t, z)] = bool(re.search('לפני 4\\d דק', t)) and await plays() and not z[1] and not await ev("document.body.classList.contains('player')"); await pg.screenshot(path='/tmp/pl_%s_mini2.png' % name.replace(' ', '_'))
            res['small: back to live'] = await mtap('#fp-live'); await w(5500); res['small: live'] = not await ev("document.body.classList.contains('ts')") and await plays()
            res['small: the programmes, on the whole screen'] = await mtap('#fp [data-p=list]') and await ev("document.body.classList.contains('player')&&document.getElementById('plist').classList.contains('show')"); await w(1000); await tap('#pl-x'); await w(300)
            res['large again: the controls are back in place'] = await on() and await ev("document.getElementById('fp').parentNode.id!=='stage'&&!document.body.classList.contains('fpmini')") and await tap('#fp [data-p=close]'); await w(500)
            res['small: full screen'] = await mtap('#fp [data-p=full]') and await ev("document.body.classList.contains('player')"); await w(300); await act('#fp [data-p=close]')
            res['errors %s' % errs[:2]] = not errs; print(name)
            for k, v in res.items(): print('  ' if v else 'XX', k); allok = allok and bool(v)
            if not all(res.values()): print(await ev("JSON.parse(localStorage.getItem('tv.dbg')||'[]').slice(-12)"))
            await ctx.close()
        print('PHONELIVE', 'PASS' if allok else 'FAIL'); await b.close()
asyncio.run(main())
