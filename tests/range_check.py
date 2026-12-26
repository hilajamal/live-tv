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
print('RANGE', 'FAIL' if bad else 'PASS'); raise SystemExit(bool(bad))
