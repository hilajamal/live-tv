# Showing it on a television: Chromecast from an Android phone, AirPlay from an iPhone (both faked: only the hand-over is checked).   python3 mirror_test.py
import asyncio, json
from playwright.async_api import async_playwright
from common import launch
import native_film_test as N
from phone_back_test import IP, AN
M3U = '#EXTM3U\n' + ''.join('#EXTINF:-1 tvg-id="X%d.il@SD" group-title="General",Ch %d\nhttp://127.0.0.1:8099/redir/ch%d/master.m3u8\n' % (i, i, 1 + i % 3) for i in range(9))
CAST = r"""(()=>{const L=window.__c={loads:[],cmd:[],on:false,ask:0};let sess=null;
 window.chrome=window.chrome||{};
 const mk=n=>class{constructor(...a){Object.assign(this,n(...a))}};
 window.__castInit=()=>{chrome.cast={AutoJoinPolicy:{PAGE_SCOPED:'p'},media:{DEFAULT_MEDIA_RECEIVER_APP_ID:'CC1AD845',MediaInfo:mk((u,t)=>({contentId:u,contentType:t})),GenericMediaMetadata:mk(()=>({})),LoadRequest:mk(m=>({media:m})),Track:mk((i,t)=>({trackId:i,type:t})),StreamType:{BUFFERED:'BUFFERED',LIVE:'LIVE'},TrackType:{TEXT:'TEXT'},TextTrackType:{SUBTITLES:'SUBTITLES'}}};
  const P=L.p={isConnected:false,isMediaLoaded:false,isPaused:false,currentTime:0}; setInterval(()=>{if(P.isMediaLoaded&&!P.isPaused)P.currentTime+=.25},250);
  const ctx={setOptions(){},getCurrentSession:()=>sess,requestSession(){L.ask++;sess={getCastDevice:()=>({friendlyName:'סלון'}),loadMedia(r){L.loads.push(JSON.parse(JSON.stringify(r)));if(L.fail)return Promise.reject('load_failed');P.currentTime=r.currentTime||0;P.isPaused=false;P.isMediaLoaded=true;return Promise.resolve()}};P.isConnected=true;return Promise.resolve()},endCurrentSession(){L.cmd.push('end');P.isConnected=false;P.isMediaLoaded=false;P.currentTime=0;sess=null}};L.ctx=ctx;
  window.cast={framework:{CastContext:{getInstance:()=>ctx},RemotePlayer:function(){return P},RemotePlayerController:function(){return{playOrPause(){P.isPaused=!P.isPaused;L.cmd.push('pp')},seek(){L.cmd.push('seek '+Math.round(P.currentTime))},stop(){P.isMediaLoaded=false;L.cmd.push('stop')}}}}};
  window.__onGCastApiAvailable(true)}})();"""
AIR = """(()=>{const V=HTMLVideoElement.prototype;window.__a={on:false,ask:0,src:[]};V.webkitShowPlaybackTargetPicker=function(){__a.ask++;__a.on=!__a.on;this.dispatchEvent(new Event('webkitcurrentplaybacktargetiswirelesschanged'))};
 Object.defineProperty(V,'webkitCurrentPlaybackTargetIsWireless',{get(){return __a.on}});
 const d=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'src');Object.defineProperty(HTMLMediaElement.prototype,'src',{get:d.get,set(u){if(this.id==='video')__a.src.push(u);d.set.call(this,u)}})})();"""
async def main():
    async with async_playwright() as p:
        b = await launch(p); allok = True
        for name, ua, js, vw, vh in (('android', AN, CAST, 412, 915), ('iphone', IP, AIR, 390, 844), ('android app', AN, 'window.AndroidApp={};', 412, 915)):
            ctx = await b.new_context(viewport={'width': vw, 'height': vh}, is_mobile=True, has_touch=True, user_agent=ua, device_scale_factor=2)
            await ctx.add_init_script(N.CREDS + js); pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); nosub = [False]; stuck = [False]
            async def route(r):
                u = r.request.url
                if 'cast_sender.js' in u: await r.fulfill(body='__castInit()', content_type='text/javascript')
                elif 'iptv-org.github.io' in u: await r.fulfill(body=M3U if u.endswith('.m3u') else '[]', headers={'access-control-allow-origin': '*'})
                elif 'SubtitleMethod=Hls' in u and stuck[0]: return
                elif 'SubtitleMethod=Hls' in u and nosub[0]: await r.fulfill(status=500, body='')
                elif '127.0.0.1' in u: await r.continue_()
                else: await r.abort()
            await pg.route('**/*', route); await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(3000)
            ev = pg.evaluate; w = pg.wait_for_timeout; res = {}; vid = lambda k: ev("document.getElementById('video').%s" % k)
            async def tap(sel):                                   # where a finger can really reach it
                q = await ev("s=>{const e=document.querySelector(s),r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,t=document.elementFromPoint(x,y);return [x,y,!!t&&e.contains(t)&&r.left>=0&&r.right<=innerWidth]}", sel)
                if not q[2]: return False
                await pg.touchscreen.tap(q[0], q[1]); await w(500); return True
            async def controls():
                sel = await ev("document.body.classList.contains('filmt')?'fp':'stage'"); await w(100)
                if not await ev("document.getElementById('fp').classList.contains('on')||document.getElementById('stage').classList.contains('ctrl')"): await pg.touchscreen.tap(vw / 2, vh * .3); await w(350)
                return sel
            async def fcast():
                a = await tap('#fp [data-p=cast]'); await w(1200); return a and await tap('#tvpick [data-tv=mir]')
            async def film():
                await ev("document.querySelector('[data-action=jf]').click()"); await w(2300); await ev("[...document.querySelectorAll('.vt-tab')].find(e=>/סרטים/.test(e.textContent)).click()"); await w(700); await ev("document.querySelectorAll('#vod-rows .vc')[1].click()"); await w(600)
                if await ev("!document.getElementById('vod-ask').classList.contains('hidden')"): await ev("document.querySelector('#vod-ask button').click()")
                for _ in range(60):
                    await w(300)
                    if await ev("(()=>{const v=document.getElementById('video');return v.readyState>=3&&v.currentTime>.5&&document.body.classList.contains('filmt')&&!document.body.classList.contains('jfl')})()"): break
            await ev("document.querySelectorAll('#rows .card')[0].click()"); await w(3000)
            if not await ev("document.body.classList.contains('player')"): await ev("document.querySelector('[data-t=full]').click()"); await w(1500)
            await controls(); hit = await tap('#tctrl [data-t=cast]'); await w(1500); res['a channel: the button is there and answers'] = hit
            await pg.screenshot(path='/tmp/mir_%s_ch.png' % name.replace(' ', ''))
            if name == 'android':
                C = lambda k: ev('__c.' + k); one = await C('loads[0]')
                res['the channel goes to the television'] = bool(one) and one['media']['contentId'].startswith('http') and 'm3u8' in one['media']['contentId'] and one['media']['streamType'] == 'LIVE' and await C('loads.length') == 1
                res['the phone is quiet, and says where it plays'] = await vid('paused') and 'סלון' in await ev("document.getElementById('mir-on').textContent")
                await ev("document.querySelector('[data-t=next]').click()"); await w(4000); L = await C('loads'); res['next channel: the television follows'] = len(L) == 2 and L[1]['media']['contentId'] != L[0]['media']['contentId'] and await vid('paused')
                res['a stop button in reach'] = await ev("(()=>{const e=document.getElementById('mir-stop'),r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;return e.contains(document.elementFromPoint(x,y))&&r.height>=40&&r.left>=0&&r.right<=innerWidth})()"); await tap('#mir-stop'); await w(3500); res['let go: the channel plays on the phone, with sound'] = not await vid('paused') and not await vid('muted')
                await ev("document.querySelector('[data-t=close]').click()"); await w(600); await film(); await controls(); await ev("document.getElementById('video').currentTime=40"); await w(1200); await controls()
                res['a film: the button is there'] = await fcast(); await w(2500); f = (await C('loads'))[-1]; await pg.screenshot(path='/tmp/mir_android_film.png')
                res['the film from the same moment (%s)' % f.get('currentTime')] = abs(f.get('currentTime', 0) - 42) < 4 and f['media']['streamType'] == 'BUFFERED' and '/Videos/' in f['media']['contentId']
                tr = (f['media'].get('tracks') or [{}])[0]; res['subtitles as a track of their own, shown'] = tr.get('type') == 'TEXT' and 'Stream.vtt' in tr.get('trackContentId', '') and f.get('activeTrackIds') == [1]; res['not converted for them'] = 'SubtitleMethod=Encode' not in f['media']['contentId']
                res['no second copy of the subtitles on the phone'] = (await ev("document.getElementById('subs').textContent")) == ''
                a = await ev("document.getElementById('fp-now').textContent"); await w(2200); res['the bar follows the television (%s → %s)' % (a, await ev("document.getElementById('fp-now').textContent"))] = a != await ev("document.getElementById('fp-now').textContent")
                res['+10 there'] = await tap('[data-p=fwd]'); await w(900); res['pause there'] = await tap('[data-p=pp]') and await C('p.isPaused') and (await C('cmd'))[-2].startswith('seek 5'); await tap('[data-p=pp]')
                q = await ev("(()=>{const r=document.getElementById('fp-track').getBoundingClientRect();return [r.left+r.width*.6,r.top+22]})()")
                for k in ('pointerdown', 'pointermove', 'pointerup'): await ev("([k,x,y])=>document.getElementById('fp-track').dispatchEvent(new PointerEvent(k,{bubbles:true,cancelable:true,clientX:x,clientY:y,pointerId:1}))", [k, *q])
                await w(600); s = (await C('cmd'))[-1]; res['dragging moves the television (%s)' % s] = s in ('seek 107', 'seek 108', 'seek 109'); n = await C('loads.length')
                await w(3000); res['and nothing is opened again for it'] = await C('loads.length') == n
                await ev("__c.ctx.endCurrentSession(true)"); await w(2500); t = await vid('currentTime'); res['let go: goes on here from there (%.0f)' % t] = 106 < t < 120 and not await vid('paused')
                await w(600); res['subtitles are on the phone again'] = 'כתובית' in await ev("document.getElementById('subs').textContent")
                await ev("__c.fail=1"); await controls(); await fcast(); await w(3500); res['a television that can\'t: back to the phone'] = not await vid('paused') and 'end' in await C('cmd')
                await ev("__c.fail=0"); await controls(); await fcast(); await w(2500); await controls()
                for _ in range(4): await tap('[data-p=back]')
                await w(1500); await tap('[data-p=close]'); await w(1200); res['out of the film: the television stops'] = (await C('cmd'))[-1] == 'stop'
                pos = await ev("Object.values(JSON.parse(localStorage.getItem('tv.vodpos')||'{}')).map(x=>x.t)"); res['the place is kept %s' % pos] = any(60 < x < 118 for x in pos)
            elif name == 'iphone':
                n0 = await ev('__a.src.length'); res['AirPlay list opened, the channel is not opened again'] = await ev('__a.ask') == 1 and await vid('muted') is False
                await w(1500); await pg.screenshot(path='/tmp/mir_iphone_ch.png'); res['nothing changed in the channel'] = await ev('__a.src.length') == n0
                res['a stop button in reach'] = await ev("(()=>{const e=document.getElementById('mir-stop'),r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;return e.contains(document.elementFromPoint(x,y))&&r.height>=40&&r.left>=0&&r.right<=innerWidth})()"); await tap('#mir-stop'); await w(900); res['it opens the iPhone\'s list, and is gone once let go'] = await ev('__a.ask') == 2 and await ev("document.getElementById('mir-on').classList.contains('hidden')")
                await ev("__a.on=false;document.querySelector('[data-t=close]').click()"); await w(600); await film(); await w(1000); n0 = await ev('__a.src.length'); res['subtitles on the phone first'] = 'כתובית' in await ev("document.getElementById('subs').textContent")
                await ev("document.getElementById('video').currentTime=40"); await w(1500); await controls(); res['a film: the button is there'] = await fcast(); await w(3000)
                S = await ev('__a.src'); t = await vid('currentTime'); res['the same film with the subtitles beside it'] = len(S) == n0 + 1 and 'SubtitleMethod=Hls' in S[-1] and 'SubtitleStreamIndex=' in S[-1] and 'Encode' not in S[-1]
                res['from the same moment (%.0f)' % t] = 40 < t < 50 and not await vid('paused'); res['the phone does not draw them too'] = (await ev("document.getElementById('subs').textContent")) == ''
                await ev("__a.on=false"); await w(1200); res['let go: the phone draws them again, nothing reopened'] = 'כתובית' in await ev("document.getElementById('subs').textContent") and len(await ev('__a.src')) == n0 + 1
                await ev("tvBack()"); await w(800); nosub[0] = True; await ev("document.querySelectorAll('#vod-rows .vc')[2].click()"); await w(600)
                if await ev("!document.getElementById('vod-ask').classList.contains('hidden')"): await ev("document.querySelector('#vod-ask button').click()")
                await w(14000); await ev("__a.on=true"); await w(5000); S = await ev('__a.src'); res['a server that can\'t list them: the film goes on without'] = 'SubtitleMethod=Hls' in S[-2] and 'SubtitleMethod=Hls' not in S[-1] and not await vid('paused')
                # one that takes it, gives up and lets go (her Samsung, Dec 2026): said, and the next try goes without the subtitles
                await ev("__a.on=false;tvBack()"); await w(800); nosub[0] = False; stuck[0] = True; await ev("document.querySelectorAll('#vod-rows .vc')[4].click()"); await w(600)
                if await ev("!document.getElementById('vod-ask').classList.contains('hidden')"): await ev("document.querySelector('#vod-ask button').click()")
                await w(12000); await ev("__a.on=true"); await w(4000); await ev("__a.on=false"); await w(3800); tx = await ev("document.getElementById('toast').textContent"); await w(3000); S = await ev('__a.src'); g = await vid('paused'); await ev("__a.on=true"); await w(3000); S2 = await ev('__a.src')
                res['a television that lets go: said, the phone goes on, next time without'] = 'בשיקוף' in tx and 'SubtitleMethod=Hls' not in S[-1] and not g and len(S2) == len(S); stuck[0] = False
                # a television that takes the stream but never starts it: 20 seconds, then without the subtitles
                await ev("__a.on=false;tvBack()"); await w(800); nosub[0] = False; stuck[0] = True; await ev("document.querySelectorAll('#vod-rows .vc')[3].click()"); await w(600)
                if await ev("!document.getElementById('vod-ask').classList.contains('hidden')"): await ev("document.querySelector('#vod-ask button').click()")
                await w(12000); await ev("__a.on=true"); await w(9000); S = await ev('__a.src'); early = 'SubtitleMethod=Hls' in S[-1]; await w(17000); S = await ev('__a.src'); t1 = await vid('currentTime'); await w(2000)
                res['a television that never starts it: waits, then goes on without'] = early and 'SubtitleMethod=Hls' in S[-2] and 'SubtitleMethod=Hls' not in S[-1] and await vid('currentTime') > t1 + 1
            else: res['says what to do'] = 'Chrome' in await ev("document.getElementById('toast').textContent")
            res['errors %s' % errs[:2]] = not errs; print(name)
            for k, v in res.items(): print('  ' if v else 'XX', k); allok = allok and bool(v)
            if not all(res.values()): print(await ev("JSON.parse(localStorage.getItem('tv.dbg')||'[]').slice(-14)"))
            await ctx.close()
        print('MIRROR', 'PASS' if allok else 'FAIL'); await b.close()
asyncio.run(main())
