# Samsung (AVPlay) and Android TV: films from the Jellyfin server go straight to the TV's own player (HEVC/4K as it
# is, the server only repacks), the time bar / resume / subtitles work through it, and if the TV's player fails the
# film falls back to the page's player by itself. The TV players are faked.   usage: python3 native_film_test.py [tizen|android]
import asyncio, sys, json
from playwright.async_api import async_playwright
from common import launch
KIND = sys.argv[1] if len(sys.argv) > 1 else 'tizen'
SRV = 'http://127.0.0.1:8099/jf'
CREDS = "localStorage.setItem('tv.jf', JSON.stringify({s:'%s',t:'TOK1',u:'U1',n:'Hila',sn:'Omri'}));" % SRV
TIZEN = """window.__av=[];(function(){var L={},st='NONE',ms=0,t=null,url='';
window.webapis={avplay:{open:function(u){url=u;__av.push('open '+u);st='IDLE'},setStreamingProperty:function(){},setDisplayRect:function(){},setDisplayMethod:function(){},
 setListener:function(l){L=l},prepareAsync:function(ok,err){setTimeout(function(){if(window.__avHang&&new RegExp(window.__avHang).test(url)){L.onbufferingstart&&L.onbufferingstart();L.onbufferingcomplete&&L.onbufferingcomplete();return}
 if(window.__avFail&&new RegExp(window.__avFail).test(url)){err('PLAYER_ERROR_INVALID_URI');return}st='READY';ok()},200)},
 play:function(){st='PLAYING';__av.push('play');clearInterval(t);t=setInterval(function(){if(st==='PLAYING'){ms+=250;L.oncurrentplaytime&&L.oncurrentplaytime(ms)}},250)},
 pause:function(){st='PAUSED';__av.push('pause')},seekTo:function(m,ok){ms=m;__av.push('seek '+Math.round(m/1000));ok&&ok()},getState:function(){return st},
 getDuration:function(){return 180000},getCurrentTime:function(){return ms},stop:function(){st='IDLE';clearInterval(t);__av.push('stop')},close:function(){st='NONE'},
 getCurrentStreamInfo:function(){return [{type:'VIDEO',extra_info:'{"Width":"3840","Height":"2160"}'}]}}};})();"""
ANDROID = """window.__av=[];(function(){var s={pos:0,dur:0,playing:false,ready:false,buf:true,want:true,w:0,h:0},t=null;
window.AndroidApp={nAvail:()=>true,canBackground:()=>false,setPlaying:()=>{},nativeVer:()=>3,
 nPlay:(u)=>AndroidApp.nPlayAt(u,0),
 nPlayAt:(u,at)=>{__av.push('open '+u);if(at)__av.push('seek '+Math.round(at));s={pos:at||0,dur:180,playing:false,ready:false,buf:true,want:true,w:3840,h:2160};clearInterval(t);
   setTimeout(()=>{if(window.__avFail&&new RegExp(window.__avFail).test(u)){tvNative('error');return}s.ready=true;s.buf=false;s.playing=true;__av.push('play');
   t=setInterval(()=>{if(s.playing)s.pos+=.25},250);setTimeout(()=>tvNative('frame'),250)},200)},
 nStop:()=>{__av.push('stop');clearInterval(t);s.playing=false},nPause:(p)=>{s.playing=!p;__av.push(p?'pause':'play')},nSeek:(x)=>{s.pos=x;__av.push('seek '+Math.round(x))},
 nState:()=>JSON.stringify(s)};})();"""
async def subs_check(ev, pg):
    out = {}
    drawn = """(t)=>{const h=document.getElementById('subs');const c=window.tvSubsTest(t);return c.map(line=>{const s=line;const r=document.createRange();const n=s.firstChild;
      const x=i=>{r.setStart(n,i);r.setEnd(n,i+1);const b=r.getBoundingClientRect();return (b.left+b.right)/2};const L=n.length;return {text:n.data,first:x(0),last:x(L-1),mid:(s.getBoundingClientRect().left+s.getBoundingClientRect().right)/2}})}"""
    head = 'WEBVTT\n\n00:00:00.000 --> 01:00:00.000\n'
    for name, txt in (('normal file', '- מה זה?\nזאת הייתה המאוחרת ביותר.'), ('file with a wrong direction mark', '\u202a- מה זה?\u202c\n\u200eזאת הייתה המאוחרת ביותר.'), ('old file with flipped punctuation', '?מה זה -\n.זאת הייתה המאוחרת ביותר')):
        d = await ev(drawn, head + txt + '\n')
        ok = [x['text'] for x in d] == ['- מה זה?', 'זאת הייתה המאוחרת ביותר.'] and all(x['first'] > x['last'] for x in d) and all(abs(x['mid'] - 960) < 30 for x in d)
        out['subtitles, ' + name + ': "." and "?" at the left end, centred'] = ok or str(d)
    return out
async def main():
    async with async_playwright() as p:
        b = await launch(p)
        ua = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/537.36 (KHTML, like Gecko) 76.0.3809.146/6.0 TV Safari/537.36' if KIND == 'tizen' else None
        ctx = await b.new_context(viewport={'width': 1920, 'height': 1080}, **({'user_agent': ua} if ua else {}))
        await ctx.add_init_script(CREDS + (TIZEN if KIND == 'tizen' else ANDROID))
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e) + ' @ ' + (e.stack or '')[:300]))
        async def route(r):
            u = r.request.url
            if 'iptv-org.github.io' in u: await r.fulfill(body='#EXTM3U\n#EXTINF:-1 tvg-id="Kan11.il@SD" group-title="General",Kan 11\nhttp://127.0.0.1:8099/live/kan11/live.livx/playlist.m3u8\n' if u.endswith('.m3u') else '[]', headers={'access-control-allow-origin': '*'})
            elif '127.0.0.1' in u: await r.continue_()
            else: await r.abort()
        await pg.route('**/*', route)
        await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(2500)
        ev = pg.evaluate; key = pg.keyboard.press; res = {}
        async def open_film(down=0):
            await ev("document.querySelector('[data-action=jf]').click()"); await pg.wait_for_timeout(2500)
            for _ in range(down): await key('ArrowDown'); await pg.wait_for_timeout(120)
            await key('Enter'); await pg.wait_for_timeout(1500)
            if await ev("!document.getElementById('vod-ask').classList.contains('hidden')"):
                await key('Enter'); await pg.wait_for_timeout(300)
        await open_film()
        for _ in range(30):
            await pg.wait_for_timeout(300)
            if await ev("document.body.classList.contains('native') && document.getElementById('video').currentTime > 1"): break
        log = await ev("__av")
        res['film → the TV\'s own player (' + KIND + ')'] = await ev("document.body.classList.contains('native')") and any(x.startswith('open ') for x in log)
        res['the film\'s own file, nothing prepared by the server'] = 'stream.mkv?static=true' in next((x for x in log if x.startswith('open ')), '')
        res['carry on from where you stopped → TV player jumps there'] = any(x.startswith('seek ') and int(x.split()[1]) > 30 for x in log)
        res['loading screen gone once it plays'] = await ev("document.getElementById('jfload').classList.contains('hidden')")
        res['page\'s own player idle (no double download)'] = await ev("!document.getElementById('video').getAttribute('src')")
        t1 = await ev("document.getElementById('video').currentTime"); await pg.wait_for_timeout(1200); t2 = await ev("document.getElementById('video').currentTime")
        res['time moves (read from the TV player)'] = t2 > t1
        res['Hebrew subtitles over the TV player'] = await ev("document.getElementById('subs').textContent.includes('כתובית')")
        # time bar: OK pauses, ◀ scrubs → the TV player seeks
        await key('Enter'); await pg.wait_for_timeout(300); await key('Enter'); await pg.wait_for_timeout(400)
        res['time bar OK → TV player pauses'] = 'pause' in await ev("__av")
        await key('Enter'); await pg.wait_for_timeout(300)
        n0 = len([x for x in await ev("__av") if x.startswith('seek ')])
        await key('ArrowRight'); await pg.wait_for_timeout(1500)
        res['time bar ◀▶ → TV player seeks'] = len([x for x in await ev("__av") if x.startswith('seek ')]) > n0
        res['still on the TV player'] = await ev("document.body.classList.contains('native')")
        await pg.screenshot(path='native_film_%s.png' % KIND)
        # back to the library → TV player stops
        for _ in range(3): await key('Escape'); await pg.wait_for_timeout(400)
        res['back → TV player stopped, page not see-through'] = (await ev("__av"))[-1] == 'stop' or 'stop' in await ev("__av.slice(-3)")
        res['back → not see-through'] = await ev("!document.body.classList.contains('native')")
        # ways that don't work on this TV: the next one is tried by itself, and it is remembered
        async def play_first():
            if not await ev("!document.getElementById('vod').classList.contains('hidden')"):
                await ev("document.querySelector('[data-action=jf]').click()"); await pg.wait_for_timeout(1500)
            for _ in range(10): await key('ArrowUp'); await pg.wait_for_timeout(50)
            await key('ArrowDown'); await pg.wait_for_timeout(200); await key('Enter'); await pg.wait_for_timeout(1000)
            if await ev("!document.getElementById('vod-ask').classList.contains('hidden')"): await key('Enter')
        async def wait_for(js, n=60):
            for _ in range(n):
                if await ev(js): return True
                await pg.wait_for_timeout(300)
            return False
        opens = lambda: ev("__av.filter(x=>x.startsWith('open ')).map(x=>/static=true/.test(x)?'file':/hevc/.test(x)?'repack':'conv')")
        async def leave():
            for _ in range(4):
                if not await ev("document.body.classList.contains('player')"): break
                await key('Escape'); await pg.wait_for_timeout(400)
        if KIND == 'tizen': await ev("window.__avHang='static=true'; __av.length=0")       # the real Samsung case: buffers, then never starts
        else: await ev("window.__avFail='static=true'; __av.length=0")
        import time; t0 = time.time(); await play_first()
        ok = await wait_for("document.body.classList.contains('native') && document.getElementById('video').currentTime > 1")
        res['file doesn\'t start → repacked, plays (%ds)' % (time.time() - t0)] = ok and await opens() == ['file', 'repack'] and time.time() - t0 < 15
        res['from the same moment'] = await ev("document.getElementById('video').currentTime > 30")
        await leave(); await ev("__av.length=0"); await play_first(); await wait_for("document.body.classList.contains('native')")
        res['next time: straight to the way that works'] = await opens() == ['repack']
        await leave(); await ev("window.__avHang=''; window.__avFail='hevc'; __av.length=0"); await play_first(); await wait_for("document.body.classList.contains('native')")
        res['repacked fails too → converted, still in the TV player'] = await opens() == ['repack', 'conv']
        await leave(); await ev("window.__avFail='.'; __av.length=0"); await play_first()
        res['TV player can\'t at all → the page player plays the film'] = await wait_for("!document.body.classList.contains('native') && document.getElementById('video').getAttribute('src') !== null && document.getElementById('video').currentTime > 1", 100)
        # subtitles as drawn on the screen: where the full stop / question mark / dash really are
        res.update(await subs_check(ev, pg))
        res['errors'] = errs
        for k, v in res.items(): print(k, ':', v)
        print('NATFILM', 'PASS' if all(v is True for v in res.values() if not isinstance(v, list)) and not errs else 'FAIL')
        await b.close()
if __name__ == '__main__': asyncio.run(main())
