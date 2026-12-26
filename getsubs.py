import json, os, subprocess, urllib.request, urllib.parse
os.makedirs('out', exist_ok=True); open('out/x','w').write('x')
def get(u, t=60): return urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'}), timeout=t).read()
q = 'mediatype:movies AND collection:feature_films AND format:SubRip'
r = json.loads(get('https://archive.org/advancedsearch.php?' + urllib.parse.urlencode({'q': q, 'fl[]': 'identifier', 'rows': 60, 'output': 'json', 'sort[]': 'downloads desc'})))
ids = [d['identifier'] for d in r['response']['docs']]; print(len(ids), ids[:60]); n = 0
for i in ids:
    if n >= 10: break
    try:
        m = json.loads(get('https://archive.org/metadata/' + i)); F = m['files']
        srt = [f for f in F if f['name'].lower().endswith('.srt')]; srt.sort(key=lambda f: f['name'].endswith('.asr.srt')); print(i, [f['name'] for f in srt][:3], len(F)); vid = sorted([f for f in F if f['name'].lower().endswith(('.mp4', '.ogv', '.avi', '.mkv'))], key=lambda f: int(f.get('size', 9e12)))
        if not srt or not vid: continue
        base = 'https://archive.org/download/%s/' % i
        s = get(base + urllib.parse.quote(srt[0]['name']))
        o = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', '600', '-t', '1500', '-i', base + urllib.parse.quote(vid[0]['name']), '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'libmp3lame', '-b:a', '32k', 'out/%d.mp3' % n], capture_output=True, text=True, timeout=300)
        if o.returncode: print(i, o.stderr[-200:]); continue
        open('out/%d.srt' % n, 'wb').write(s); print(n, i, srt[0]['name'], [f['name'] for f in srt][:6], vid[0]['name'], os.path.getsize('out/%d.mp3' % n)); n += 1
    except Exception as e: print(i, 'ERR', str(e)[:100])
