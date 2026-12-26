import json, os, subprocess, urllib.request, urllib.parse
os.makedirs('out', exist_ok=True); open('out/x','w').write('x')
def get(u, t=60): return urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'}), timeout=t).read()
q = 'mediatype:movies AND collection:feature_films AND format:SubRip'
r = json.loads(get('https://archive.org/advancedsearch.php?' + urllib.parse.urlencode({'q': q, 'fl[]': 'identifier', 'rows': 60, 'output': 'json', 'sort[]': 'downloads desc'})))
ids = [d['identifier'] for d in r['response']['docs']]
import concurrent.futures as cf, sys
def one(i):
    try:
        F = json.loads(get('https://archive.org/metadata/' + i, 40))['files']
        srt = [f for f in F if f['name'].lower().endswith('.srt')]; srt.sort(key=lambda f: f['name'].endswith('.asr.srt'))
        vid = sorted([f for f in F if f['name'].lower().endswith(('.mp4', '.mp3', '.ogv')) and int(f.get('size', 0)) > 2e7], key=lambda f: int(f['size']))
        if not srt or not vid: return (i, 'nothing')
        base = 'https://archive.org/download/%s/' % i; t = '/tmp/' + i
        subprocess.run(['curl', '-sL', '-m', '240', '-o', t, base + urllib.parse.quote(vid[0]['name'])])
        o = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', '300', '-t', '1500', '-i', t, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'libmp3lame', '-b:a', '32k', 'out/%s.mp3' % i], capture_output=True, text=True, timeout=200)
        open('out/%s.srt' % i, 'wb').write(get(base + urllib.parse.quote(srt[0]['name']))); os.remove(t)
        return (i, srt[0]['name'], vid[0]['name'], vid[0]['size'], os.path.getsize('out/%s.mp3' % i), o.stderr[-100:])
    except Exception as e: return (i, 'ERR', str(e)[:100])
with cf.ThreadPoolExecutor(10) as ex:
    for x in ex.map(one, ids[:26]): print(x, flush=True)
