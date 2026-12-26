# a real server must let the app read small pieces of a film's own file (the index of full pictures), also from another address
import json, urllib.request
J = json.load(open('real_jf.json')); bad = 0
for it in J['items']:
    src = json.loads(urllib.request.urlopen(urllib.request.Request(J['s'] + '/Items/%s/PlaybackInfo?UserId=%s' % (it['id'], J['u']), headers={'Authorization': 'MediaBrowser Token="%s"' % J['t']})).read())['MediaSources'][0]
    u = J['s'] + '/Videos/%s/stream.%s?static=true&mediaSourceId=%s&ApiKey=%s' % (it['id'], src['Container'].split(',')[0], src['Id'], J['t'])
    o = urllib.request.urlopen(urllib.request.Request(u, method='OPTIONS', headers={'Origin': 'https://x.test', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'range'}))
    r = urllib.request.urlopen(urllib.request.Request(u, headers={'Origin': 'https://x.test', 'Range': 'bytes=0-1023'}))
    n = len(r.read()); ok = r.status == 206 and n == 1024 and r.headers.get('Access-Control-Allow-Origin') and 'range' in (o.headers.get('Access-Control-Allow-Headers') or '').lower() or o.headers.get('Access-Control-Allow-Headers') == '*'
    print(it['name'], src['Container'], r.status, n, dict(o.headers).get('Access-Control-Allow-Headers'), r.headers.get('Access-Control-Allow-Origin')); bad += not ok
# mirroring from an iPhone: the same stream with the text subtitles listed beside the picture — the chosen one on, the picture not converted for them
import re, urllib.parse
get = lambda u: urllib.request.urlopen(urllib.request.Request(u, headers={'Origin': 'https://x.test'}), timeout=90).read().decode('utf-8', 'replace')
it = [x for x in J['items'] if 'Charlie' in x['name']][0]
src = json.loads(urllib.request.urlopen(urllib.request.Request(J['s'] + '/Items/%s/PlaybackInfo?UserId=%s' % (it['id'], J['u']), headers={'Authorization': 'MediaBrowser Token="%s"' % J['t']})).read())['MediaSources'][0]
sub = [x['Index'] for x in src['MediaStreams'] if x['Type'] == 'Subtitle'][0]
u = J['s'] + '/Videos/%s/master.m3u8?MediaSourceId=%s&DeviceId=mir&PlaySessionId=mir1&ApiKey=%s&VideoCodec=h264&AudioCodec=aac&SegmentContainer=ts&MinSegments=1&BreakOnNonKeyFrames=true&SubtitleStreamIndex=%d&SubtitleMethod=Hls' % (it['id'], src['Id'], J['t'], sub)
m = get(u); print(m[:900]); line = [l for l in m.splitlines() if 'TYPE=SUBTITLES' in l and 'DEFAULT=YES' in l]
ok = len(line) == 1 and 'SUBTITLES="subs"' in m
if ok:
    s1 = urllib.parse.urljoin(u, re.search(r'URI="([^"]+)"', line[0]).group(1)); pl = get(s1); seg = [l for l in pl.splitlines() if l and l[0] != '#'][0]; v = get(urllib.parse.urljoin(s1, seg)); print(v[:200]); ok = v.lstrip('\ufeff').startswith('WEBVTT') and 'שלום' in v
    main = urllib.parse.urljoin(u, [l for l in m.splitlines() if l and l[0] != '#'][0]); seg = [l for l in get(main).splitlines() if l and l[0] != '#'][0]
    n = len(urllib.request.urlopen(urllib.parse.urljoin(main, seg), timeout=90).read())
    ss = json.loads(urllib.request.urlopen(urllib.request.Request(J['s'] + '/Sessions', headers={'Authorization': 'MediaBrowser Token="%s"' % J['t']})).read()); ti = [x.get('TranscodingInfo') for x in ss if x.get('TranscodingInfo')]
    print('picture piece', n, 'bytes', ti); ok = ok and n > 1000
    import subprocess; lg = subprocess.run("docker exec jf sh -c 'cat /config/log/FFmpeg*' | grep -a 'codec:v:0'", shell=True, capture_output=True, text=True).stdout; print(lg[-700:]); ok = ok and '-codec:v:0 copy' in lg and 'subtitles=' not in lg
print('MIRROR LIST', 'ok' if ok else 'FAIL'); bad += not ok
print('RANGE', 'FAIL' if bad else 'PASS'); raise SystemExit(bool(bad))
