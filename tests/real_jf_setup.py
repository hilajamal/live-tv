# Prepares a REAL Jellyfin server (docker, see .github/workflows/jellyfin-real.yml): first-run wizard, a films library
# with the test films, sign-in. Writes the address/key/user to real_jf.json.  Only a throw-away server inside CI.
import json, time, urllib.request, urllib.parse
B = 'http://127.0.0.1:8096'
AUTH = 'MediaBrowser Client="CI", Device="CI", DeviceId="ci-1", Version="1"'
def req(m, path, body=None, tok=None):
    h = {'Content-Type': 'application/json', 'Authorization': AUTH + (', Token="%s"' % tok if tok else '')}
    r = urllib.request.Request(B + path, method=m, headers=h, data=json.dumps(body).encode() if body is not None else None)
    with urllib.request.urlopen(r, timeout=60) as x: t = x.read()
    return json.loads(t) if t and t[:1] in b'{[' else None
for _ in range(90):
    try:
        info = req('GET', '/System/Info/Public')
        if info and info.get('Version'): break
    except Exception: pass
    time.sleep(2)
print('Jellyfin', info.get('Version'))
for _ in range(30):
    try: req('GET', '/Startup/User'); break
    except Exception as e: print('waiting for the wizard', e); time.sleep(2)
req('POST', '/Startup/Configuration', {'UICulture': 'en-US', 'MetadataCountryCode': 'US', 'PreferredMetadataLanguage': 'en'})
req('POST', '/Startup/User', {'Name': 'ci', 'Password': 'ci-throwaway'})
req('POST', '/Startup/RemoteAccess', {'EnableRemoteAccess': True, 'EnableAutomaticPortMapping': False})
req('POST', '/Startup/Complete')
a = req('POST', '/Users/AuthenticateByName', {'Username': 'ci', 'Pw': 'ci-throwaway'}); tok, uid = a['AccessToken'], a['User']['Id']
req('POST', '/Library/VirtualFolders?' + urllib.parse.urlencode({'name': 'Movies', 'collectionType': 'movies', 'refreshLibrary': 'true', 'paths': '/media/movies'}), {'LibraryOptions': {'Enabled': True, 'PathInfos': [{'Path': '/media/movies'}]}}, tok)
print('libraries:', [(v['Name'], v.get('Locations')) for v in req('GET', '/Library/VirtualFolders', tok=tok)])
req('POST', '/Library/Refresh', tok=tok)
items = []
for _ in range(90):
    items = req('GET', '/Users/%s/Items?Recursive=true&IncludeItemTypes=Movie&Fields=MediaStreams' % uid, tok=tok)['Items']
    if len(items) >= 3 and all(i.get('MediaStreams') for i in items): break
    time.sleep(2)
for i in items: print(i['Name'], [(s['Type'], s.get('Codec'), s.get('Channels') or s.get('BitDepth'), s.get('Language')) for s in i.get('MediaStreams', [])])
if len(items) < 3: raise SystemExit('the server found %d of the 3 test films' % len(items))
json.dump({'s': B, 't': tok, 'u': uid, 'n': 'ci', 'sn': 'CI', 'items': [{'id': i['Id'], 'name': i['Name']} for i in items]}, open('real_jf.json', 'w'))
