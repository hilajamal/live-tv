# the mock "site" with newer and newer versions, shared by the update tests
import re
from common import APP_DIR
m3u = eval(re.search(r"^m3u=(.*)$", open('update2.py', encoding='utf-8').read(), re.M).group(1))
def router(pub):
    base = open(APP_DIR + '/bundle.html', encoding='utf-8').read(); H = {'access-control-allow-origin': '*'}
    async def route(r):
        u = r.request.url
        if 'iptv-org.github.io' in u: await r.fulfill(body=m3u if u.endswith('.m3u') else '[]', headers=H)
        elif 'hilajamal.github.io/live-tv/version.json' in u: await r.fulfill(body='{"v":%d}' % pub['v'], headers=H)
        elif 'hilajamal.github.io/live-tv/bundle.html' in u: await r.fulfill(body=re.sub(r'window\.APP_V = \d+', 'window.APP_V = %d' % pub['v'], base).replace("window.APP_VER = '", "window.APP_VER = '9."), headers={**H, 'content-type': 'text/html'})
        elif '127.0.0.1' in u: await r.continue_()
        else: await r.abort()
    return route
