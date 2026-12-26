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
it = J['items'][0]
u = J['s'] + '/Audio/%s/stream.mp3?static=false&deviceId=x-ss&playSessionId=ssci1&audioCodec=mp3&audioBitRate=48000&audioChannels=1&maxAudioChannels=1&audioSampleRate=16000&startTimeTicks=%d&api_key=%s&ApiKey=%s' % (it['id'], 5 * 10**7, J['t'], J['t'])
try:
    r = urllib.request.urlopen(urllib.request.Request(u, headers={'Origin': 'https://x.test'}), timeout=60); d = r.read(); open('snd.mp3', 'wb').write(d)
    import subprocess; pr = subprocess.run('ffprobe -v error -show_entries stream=codec_name,sample_rate,channels:format=duration -of csv=p=0 snd.mp3', shell=True, capture_output=True, text=True).stdout.replace('\n', ' ')
    print("the film's sound alone:", r.status, len(d), pr, r.headers.get('Access-Control-Allow-Origin')); bad += not (r.status == 200 and 'mp3' in pr)
    urllib.request.urlopen(urllib.request.Request(J['s'] + '/Videos/ActiveEncodings?deviceId=x-ss&playSessionId=ssci1', method='DELETE', headers={'Authorization': 'MediaBrowser Token="%s"' % J['t']}))
except Exception as e: print("the film's sound alone: FAILED", e, getattr(e, 'read', lambda: b'')()[:200]); bad += 1
print('RANGE', 'FAIL' if bad else 'PASS'); raise SystemExit(bool(bad))
