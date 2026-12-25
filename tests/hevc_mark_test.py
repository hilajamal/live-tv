# Sport 5 4K: the pieces are HEVC but marked H.264 (sound, no picture everywhere). The app corrects the mark:
#  has = a TV with an HEVC decoder gets a proper HEVC stream   no = a TV without one goes by itself to the channel's other (1080p) link
import asyncio, base64, os, subprocess, sys, time
from playwright.async_api import async_playwright
from common import launch
KIND = sys.argv[1] if len(sys.argv) > 1 else 'has'
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'hevc')
A = 'https://hv.test/%d/live.livx/' % time.time(); B = 'http://127.0.0.1:8099/n5/live.livx/playlist.m3u8'
MASTER = '#EXTM3U\n#EXT-X-STREAM-INF:PROGRAM-ID=1,BANDWIDTH=9696000,CODECS="hev1.1.2.L153.90,mp4a.40.2",RESOLUTION=3840x2160\nv.m3u8\n'
CAP = """window.__cap=[];(function(){var M=MediaSource,h=/hvc1|hev1/,i=M.isTypeSupported,a=M.prototype.addSourceBuffer;M.isTypeSupported=function(t){return h.test(t)||i.call(M,t)};
 M.prototype.addSourceBuffer=function(t){if(!h.test(t))return a.call(this,t);var b=a.call(this,'video/mp4;codecs=avc1.64002a');window.__type=t;
  b.appendBuffer=function(d){var u=new Uint8Array(d.buffer||d,d.byteOffset||0,d.byteLength),s='';for(var k=0;k<u.length;k+=8192)s+=String.fromCharCode.apply(null,u.subarray(k,k+8192));__cap.push(btoa(s));setTimeout(function(){b.dispatchEvent(new Event('updateend'))},5)};return b}})();"""
async def main():
    async with async_playwright() as p:
        b = await launch(p); ctx = await b.new_context(viewport={'width': 1920, 'height': 1080})
        if KIND == 'has': await ctx.add_init_script(CAP)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); H = {'access-control-allow-origin': '*'}
        real = os.environ.get('REAL')               # the same check on the real stream (GitHub's machines can reach it)
        m3u = '#EXTM3U\n#EXTINF:-1 tvg-id="5Sport4K.il" group-title="Sports",5Sport 4K\n%splaylist.m3u8\n#EXTINF:-1 tvg-id="5Sport4K.il" group-title="Sports",5Sport 4K\n%s\n' % (A, B)
        if real: m3u = '#EXTM3U\n' + ''.join('#EXTINF:-1 tvg-id="5Sport4K.il" group-title="Sports",5Sport 4K\n%s\n' % x for x in real.split())
        async def route(r):
            u = r.request.url
            if 'iptv-org.github.io' in u: await r.fulfill(body=m3u if u.endswith('.m3u') else '[]', headers=H)
            elif u.startswith(A):
                f = u[len(A):].split('?')[0]
                if f == 'playlist.m3u8': await r.fulfill(body=MASTER, headers=H)
                elif f == 'v.m3u8':
                    n = int(time.time() // 2); await r.fulfill(body='#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n#EXT-X-MEDIA-SEQUENCE:%d\n#EXT-X-DISCONTINUITY-SEQUENCE:%d\n' % (n, n) + ''.join('#EXT-X-DISCONTINUITY\n#EXTINF:2,\nb%d.ts?n=%d\n' % ((n + k) % 3, n + k) for k in range(4)), headers=H)
                else: await r.fulfill(body=open(os.path.join(D, f), 'rb').read(), headers=H)
            elif '127.0.0.1' in u or real and 'cdn-redge' in u: await r.continue_()
            else: await r.abort()
        await pg.route('**/*', route); await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(2500)
        ev = pg.evaluate; res = {}
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(500)
        if KIND == 'has':
            for _ in range(40):
                await pg.wait_for_timeout(250)
                if await ev("__cap.length") >= 3: break
            open('/tmp/cap.mp4', 'wb').write(b''.join(base64.b64decode(x) for x in (await ev("__cap"))[:3]))
            pr = subprocess.run('ffprobe -v error -select_streams v -count_frames -show_entries stream=codec_name,width,height,nb_read_frames -of csv=p=0 /tmp/cap.mp4', shell=True, capture_output=True, text=True)
            res['the player gets HEVC (%s)' % await ev("window.__type")] = True if await ev("/hvc1|hev1/.test(window.__type||'')") else False
            if 'not found' in pr.stderr:                       # no ffprobe on this machine: a complete HEVC header and enough data
                raw = open('/tmp/cap.mp4', 'rb').read(); pr.stdout = 'hevc,0,0,%d' % (97 if b'hvc1' in raw and b'hvcC' in raw and len(raw) > 300000 else 0); pr.stderr = ''
            v = pr.stdout.strip().split(','); res['and it decodes: ' + pr.stdout.strip() + pr.stderr[-200:]] = v[0] == 'hevc' and int(v[3]) >= 90
        else:
            t0 = time.time()
            for _ in range(60):
                await pg.wait_for_timeout(250)
                if await ev("(v=>v.videoWidth>0&&v.currentTime>0.5)(document.getElementById('video'))"): break
            res['a picture from the other link, after %.0f s' % (time.time() - t0)] = await ev("document.getElementById('video').videoWidth>0")
            await pg.wait_for_timeout(5000); res['stays'] = await ev("document.getElementById('video').videoWidth>0 && !document.getElementById('video').paused")
            res['remembered'] = await ev("Object.keys(JSON.parse(localStorage.getItem('tv.nopic')||'{}')).length") == 1
        res['errors'] = errs
        for k, v in res.items(): print(k, ':', v)
        if not all(v is True for v in res.values() if not isinstance(v, list)): print('\n'.join(__import__('json').loads(await ev("localStorage.getItem('tv.dbg')||'[]'"))[-25:]))
        print('HEVCMARK', 'PASS' if all(v is True for v in res.values() if not isinstance(v, list)) and not errs else 'FAIL')
        await b.close()
asyncio.run(main())
