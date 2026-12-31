# The concerts category, by remote and by touch, with a stand-in for YouTube's player.   python3 gigs_test.py [small]
import asyncio, json, os, sys
from playwright.async_api import async_playwright
from common import launch, APP_DIR
from phone_back_test import IP, AN, M3U
import native_film_test as N
CASES = {'iphone': (IP, 390, 844, 1), 'iphone on its side': (IP, 844, 390, 1), 'android': (AN, 412, 915, 1), 'tv': (None, 1920, 1080, 0)}
YT = '''window.YT={Player:function(el,o){var s=this,t=+o.playerVars.start||0,st=-1,mu=false,d=o.videoId==='njXkMndm_RQ'?100:6000,log=function(x){parent.postMessage({mock:x},'*')};
var set=function(n){st=n;o.events.onStateChange&&o.events.onStateChange({data:n,target:s})};var fr=document.createElement('div');fr.style.cssText='position:absolute;top:0;left:0;right:0;bottom:0;background:linear-gradient(#135,#531)';document.getElementById(el).replaceWith(fr);
s.playVideo=function(){if(window.__silent&&!mu){return}if(st!==1){log('play '+Math.round(t)+(mu?' muted':''));setTimeout(function(){set(1)},50)}};s.pauseVideo=function(){log('pause');set(2)};s.seekTo=function(x){t=x;log('to '+Math.round(x))};
s.mute=function(){mu=true};s.unMute=function(){mu=false;if(window.__silent)setTimeout(function(){set(2)},50)};s.isMuted=function(){return mu};s.setVolume=function(){};s.getCurrentTime=function(){return t};s.getDuration=function(){return d};s.getPlayerState=function(){return st};
setInterval(function(){if(st===1){t+=.25;if(t>=d)set(0)}},250);log('open '+o.videoId+' controls='+o.playerVars.controls);
setTimeout(function(){if(o.videoId==='4-Hkej2lEac'){o.events.onError({data:150});return}o.events.onReady({target:s})},100)}};setTimeout(function(){onYouTubeIframeAPIReady()},20);'''
async def main():
    async with async_playwright() as p:
        b = await launch(p); allok = True
        base = json.load(open(os.path.join(APP_DIR, 'gigs.json'), encoding='utf-8'))
        base['rows'] = [r for r in base['rows'] if r.get('k') != 'new']
        base['rows'].insert(0, {'title': '🆕 התווסף לאחרונה', 'k': 'new', 'items': [dict(base['rows'][2]['items'][0], id='NEWNEWNEW01', t='הופעה שנוספה היום', a='2026-12-31')]})
        for name, (ua, vw, vh, touch) in CASES.items():
            o = dict(viewport={'width': vw, 'height': vh}); o.update(dict(is_mobile=True, has_touch=True, user_agent=ua) if touch else {})
            ctx = await b.new_context(**o); await ctx.add_init_script(N.CREDS + "" + ('if(location.pathname.indexOf("g.html")>0&&location.hash.indexOf("X-M0nWzAedc")>0)window.__silent=1;' if not touch else ''))
            pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
            async def route(r):
                u = r.request.url
                if 'gigs.json' in u: await r.fulfill(body=json.dumps(base), headers={'access-control-allow-origin': '*'})
                elif 'live-tv/g.html' in u: await r.fulfill(path=os.path.join(APP_DIR, 'g.html'), content_type='text/html')
                elif 'youtube.com/iframe_api' in u: await r.fulfill(body=YT, content_type='text/javascript')
                elif 'iptv-org.github.io' in u: await r.fulfill(body=M3U if u.endswith('.m3u') else '[]', headers={'access-control-allow-origin': '*'})
                elif '127.0.0.1' in u: await r.continue_()
                else: await r.abort()
            await pg.route('**/*', route); await pg.goto('http://127.0.0.1:8099/app/index.html'); ev = pg.evaluate; w = pg.wait_for_timeout; res = {}; await w(3500); await ev("window.__m=[];addEventListener('message',e=>{if(e.data&&e.data.mock)__m.push(e.data.mock)})")
            async def key(*ks):
                for k in ks: await pg.keyboard.press(k); await w(200)
            async def tap(sel, i=0):
                q = await ev("([s,i])=>{const e=document.querySelectorAll(s)[i];if(!e)return null;e.scrollIntoView({block:'center',inline:'center'});const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,t=document.elementFromPoint(x,y);return [x,y,!!t&&(t===e||e.contains(t)),r.height]}", [sel, i])
                if not q or not q[2]: return False
                await pg.touchscreen.tap(q[0], q[1]); await w(500); return True
            m = lambda: ev("__m.slice()"); gig = lambda: ev("document.body.classList.contains('gig-on')"); vod = lambda: ev("document.body.classList.contains('vod-open')")
            heads = lambda: ev("[...document.querySelectorAll('#vod-rows h3')].map(e=>e.textContent.trim())"); on = lambda: ev("(document.querySelector('.vt-tab.on')||{textContent:''}).textContent")
            # in from the top bar; nothing that was there is gone
            acts = await ev("[...document.querySelectorAll('.top-btn')].filter(b=>b.offsetParent).map(b=>b.dataset.action)")
            res['the top bar has everything it had, and concerts'] = all(a in acts for a in ['tv', 'radio', 'guide', 'vod', 'jf', 'gigs', 'search', 'refresh', 'report'])
            if touch: res['the button is reachable'] = await tap('[data-action=gigs]')
            else:
                res['the top bar fits'] = await ev("[...document.querySelectorAll('.top-btn')].filter(b=>b.offsetParent).every(b=>{const r=b.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})")
                await key('ArrowUp', 'ArrowUp', 'ArrowUp')
                for _ in range(10):
                    if await ev("(document.querySelector('.top-btn.focus')||{dataset:{}}).dataset.action") == 'gigs': break
                    await key('ArrowLeft')
                await key('Enter')
            await w(1200); h = await heads(); res['opens on "added lately": ' + str(h[:2])] = await vod() and 'התווסף לאחרונה' in h[0]
            await pg.screenshot(path='/tmp/gigs_%s_1.png' % name.replace(' ', '_'))
            tabs = await ev("[...document.querySelectorAll('.vt-tab')].map(e=>e.textContent)"); res['tabs: ' + ' '.join(tabs)] = tabs == ['הכול', 'מה חדש', 'ישראלי', 'עולמי', 'לייב אייד']
            if touch:
                await tap('.vt-tab', 4); res['Live Aid by its tab'] = await on() == 'לייב אייד' and len(await heads()) == 1
                res['the picture of a concert is tapped'] = await tap('#vod-rows .vc', 0)
            else:
                await key('ArrowUp', *['ArrowLeft'] * 4); res['Live Aid by its tab'] = await on() == 'לייב אייד' and len(await heads()) == 1
                await pg.screenshot(path='/tmp/gigs_tv_aid.png'); await key('ArrowDown', 'Enter')
            await w(1500); l = await m(); res['part 1 plays: ' + str(l[-2:])] = await gig() and any('open njXkMndm_RQ controls=%d' % touch in x for x in l) and any(x.startswith('play 0') for x in l)
            await w(500); await pg.screenshot(path='/tmp/gigs_%s_2.png' % name.replace(' ', '_'))
            res['the picture is not covered by our line'] = await ev("(()=>{const f=document.querySelector('#gig iframe').getBoundingClientRect(),b=document.getElementById(document.documentElement.classList.contains('touch')?'gig-top':'gig-b').getBoundingClientRect();return f.bottom<=b.top+1||f.top>=b.bottom-1})()")
            fr = [f for f in pg.frames if 'g.html' in f.url][0]
            if not touch:
                await key('Enter'); res['OK pauses'] = ((await m()) or ['x 0'])[-1] == 'pause'; await key('Enter'); await w(200); res['OK goes on'] = ((await m()) or ['x 0'])[-1].startswith('play')
                await key('ArrowRight', 'ArrowRight', 'ArrowRight'); await w(900); s = ((await m()) or ['x'])[-1]; res['▶ jumps: ' + s] = s.startswith('to 3')
                await key('ArrowLeft'); await w(900); s2 = ((await m()) or ['x 0'])[-1]; res['◀ goes back: ' + s2] = int(s2.split()[1]) < int(s.split()[1])
                await w(5500); res['the line leaves by itself'] = not await ev("document.getElementById('gig').classList.contains('bar')")
                await key('ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight'); await w(900)
            else:
                res['"next part" is there for Live Aid'] = await ev("!document.getElementById('gig-n').classList.contains('hidden')")
                await fr.evaluate("P.seekTo(95)")
            for _ in range(40):
                await w(300)
                if any('open DhdyAest3EQ' in x for x in await m()): break
            res['the next part by itself'] = any('open DhdyAest3EQ' in x for x in await m())
            await w(1200); fr = [f for f in pg.frames if 'g.html' in f.url][-1]; await fr.evaluate("P.seekTo(1500)"); await w(1500)
            back = (lambda: tap('#gig-x')) if touch else (lambda: key('Escape'))
            await back(); await w(500); res['back → the list, nothing left playing'] = not await gig() and await vod() and not await ev("document.querySelector('#gig iframe')")
            if touch: await tap('.vt-tab', 0)
            else: await key('ArrowUp', *['ArrowRight'] * 4)
            h = await heads(); res['carry on watching comes first'] = 'להמשיך' in h[0]
            if touch: await tap('#vod-rows .vc', 0)
            else: await key('ArrowDown', 'Enter')
            await w(500); await pg.screenshot(path='/tmp/gigs_%s_3.png' % name.replace(' ', '_')); res['asks where from'] = await ev("!document.getElementById('vod-ask').classList.contains('hidden')")
            if touch: await tap('#vod-ask button', 0)
            else: await key('Enter')
            await w(1200); x = ([y for y in await m() if y.startswith('play')] or ['play 0'])[-1]; res['goes on from there: ' + x] = 1490 < int(x.split()[1]) < 1520
            await back(); await w(400)
            # search, and one that YouTube no longer shows
            async def look(t): await ev("t=>{const i=document.getElementById('vod-q');i.value=t;i.dispatchEvent(new Event('input',{bubbles:true}))}", t); await w(900)
            await look('נינט'); h = await heads(); n = await ev("document.querySelectorAll('.vr')[0].querySelectorAll('.vc').length"); res['search by a guest: ' + h[0]] = 'נינט' in h[0] and n >= 1
            if touch: await tap('#vod-rows .vc', 0)
            else: await key('Enter')
            await w(900); res['not there any more: says so, back in the list'] = not await gig() and await vod() and 'לא זמינה' in await ev("document.getElementById('toast').textContent")
            if not touch:
                await look('נשף רוק 7'); await key('Enter'); await w(8500); res['a TV that refuses sound: plays, OK turns it on'] = await ev("document.getElementById('gig-msg').textContent") == 'OK להפעלת הקול' and await gig()
                await key('Escape')
            await ev("tvBack()"); await w(600); res['out to the home screen'] = not await vod() and await ev("!!document.querySelector('#rows .card').offsetParent")
            # the other two libraries are as they were
            await ev("document.querySelector('[data-action=jf]').click()"); await w(2200); t = await ev("[...document.querySelectorAll('.vt-tab')].map(e=>e.textContent)"); res['VOD has its own tabs'] = t[0] == 'בית' and 'סרטים' in t and await on() == 'בית'
            await ev("tvBack()"); await w(300); await ev("document.querySelector('[data-action=search]').click()"); await w(300); await look('Queen'); await w(500); res['the search in everything finds concerts'] = any('הופעות' in x for x in await heads())
            await ev("document.getElementById('vod-q').blur();tvBack()"); await w(300)
            res['no errors'] = not errs; ok = all(res.values()); allok &= ok
            print(name, 'OK (%d)' % len(res) if ok else 'FAIL ' + str([k for k, v in res.items() if not v]) + str(errs[:2]), flush=True); await ctx.close()
        print('GIGS PASS' if allok else 'GIGS FAIL'); await b.close()
if __name__ == '__main__': asyncio.run(main())
