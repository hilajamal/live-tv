#!/usr/bin/env python3
"""The Friday charts of Galgalatz (radio screen). Once a day on GitHub, beside the concerts: reads the station's own public
podcast lists (Omny) and keeps the whole charts that were broadcast on a Friday — not the yearly charts and not the weekly one.
  python3 tools/charts_daily.py <charts.json>"""
import datetime, json, re, sys, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
ORG = 'https://api.omny.fm/orgs/6dcbc33f-1fb6-49de-9ae2-ad8a00c01523/programs'
def get(u): return json.loads(urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'HilaTV/1 (github.com/hilajamal/live-tv)'}), timeout=30).read())
CHART = re.compile(r'מצעד|אירוו?יזיון')
NOT = re.compile(r'שנתי|שבועי|השבעי|הבינלאומי|הישראלי של|למצעד(?! העשור| ה-?\d| שנות)|אפטר|פוסט|סיכום|צבאי|נגד|משפחות|בגידות|מצעדת|המצעדים|מצעדי |הצדעה|המצעד הגדול|המצעד אל|אלטרנטיבי|מקווה|פודקאסט|שהאזנתם|test', re.I)
HOST = r'(עומר גפן|מתן לוי|אחינעם בר|דלית רצ.שטר|הדר מרקס|ערן אליקים|לבנת בן חמו|עמרי רונן|גידי שפרוט|רונית כפיר|אמיר אשר|תמיר קמחי|קוואמי|נדב רביד|נעמי רביע|אורלי וקוטנר|דורי בן זאב|עידו פורת|שרול|רואי שריקי)'
def local(u): d = datetime.datetime.fromisoformat(u[:19]); return d + datetime.timedelta(hours=3 if 4 <= d.month <= 10 else 2)
def name(t):
    t = re.sub(r'\s+', ' ', t.replace('׳', "'")).strip(); hosts = re.findall(HOST, t)
    t = re.sub(r'\s*\|?\s*\d{1,2}\.\d{1,2}\.\d{2,4}\s*', ' ', t)
    if 'מוזיקה מהמסך' in t or 'שירי הסרטים' in t or 'שירי הסדרות' in t: t = re.sub(r'^(?:מצעד )?מוזיקה מהמסך\s*-\s*', '', t)
    if 'אירוויזיון' in t or 'אירויזיון' in t: t = 'ספיישל אירוויזיון: השירים הגדולים' if 'גמר' not in t else 'שירי האירוויזיון הגדולים, לקראת הגמר'
    m = re.search(r'(?:מצעד )?(?:העשור )?(?:של )?(?:שנות )?ה-? ?(70|80|90|2000)', t)
    if m:
        y = m.group(1); o = t; p = re.search(r'(?:מקומות|ה-?)\s*(\d+)\s*-\s*(\d+)', t); t = 'מצעד שנות ה-' + y
        if p: a, b = sorted((int(p.group(1)), int(p.group(2)))); t += ', מקומות %d-%d' % (b, a)
        elif 'לא נכנסו' in o or 'חוזרים' in o: t += ', השירים שבחוץ'
    elif 'שכמעט נכנסו' in t: t = 'השירים שכמעט נכנסו למצעד העשור'
    else: t = re.sub(r'\s*(?:עם|:)?\s*' + HOST + r'.*$', '', t) or t
    return t.strip(' -:,|'), ' ו'.join(dict.fromkeys(hosts))
def first(d):                                                     # the beginning of the chart only: no telling who came first
    L = [re.sub(r'^מקום\s*\d+\s*[:\-]?\s*', '', x).strip() for x in (d or '').split('\n') if re.match(r'\s*מקום\s*(?:30|2[3-9])\b', x)]
    return 'בין השירים: ' + ', '.join(L[:5]) if len(L) >= 3 else ''
def clips(p):
    out, c, n = [], '', 0
    while n < 12:
        j = get('%s/%s/clips?pageSize=100%s' % (ORG, p['Id'], '&cursor=' + urllib.parse.quote(c) if c else '')); n += 1
        out += j['Clips']; c = j.get('Cursor')
        if not c: break
    return out
def main(path):
    try: old = json.load(open(path, encoding='utf-8'))
    except Exception: old = {'items': []}
    with ThreadPoolExecutor(6) as ex: A = [x for L in ex.map(clips, get(ORG)['Programs']) for x in L]
    items, seen = [], set()
    for x in sorted(A, key=lambda x: (x['PublishedUtc'], x['DurationSeconds']), reverse=True):
        d = local(x['PublishedUtc']); t = x['Title']
        if d.weekday() != 4 or x['DurationSeconds'] < 90 * 60 or not x.get('AudioUrl') or not CHART.search(t) or NOT.search(t) or x.get('Visibility') not in (None, 'Public'): continue
        n, h = name(t)
        if n in seen or any(i['h'] == h and i['day'] == d.date().isoformat() and i['t'].split(',')[0] == n.split(',')[0] for i in items if ',' not in n): continue
        seen.add(n); items.append({'id': x['Id'], 't': n, 'h': h, 'day': d.date().isoformat(), 'min': round(x['DurationSeconds'] / 60), 'u': x['AudioUrl'].split('?')[0], 'd': first(x.get('Description'))})
    # inside one Friday: a chart that came in parts goes from its first part (the far places) to the top
    num = lambda i: int((re.search(r'(?:מקומות |: )(\d+)', i['t']) or re.search(r'()$', i['t'])).group(1) or 0)
    items.sort(key=lambda i: (i['day'], num(i)), reverse=True)
    if len(items) < max(10, len(old['items']) * .7): print('only', len(items), 'found: the list stays as it was'); return
    json.dump({'items': items}, open(path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(len(items), 'charts')
    for i in items: print(i['day'], i['min'], i['t'], '|', i['h'], '|', i['d'][:60])
if __name__ == '__main__': main(sys.argv[1])
