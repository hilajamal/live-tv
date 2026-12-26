# Local test server: the app under /app/, mock streams (redirects, HLS, radio mp3) elsewhere, ~120ms per request like a CDN.
import http.server, time, os
HERE=os.path.dirname(os.path.abspath(__file__))
ROOT=os.path.join(HERE,'srv'); APP=os.environ.get('APP_DIR', os.path.join(HERE,'..','www'))
class H(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, p):
        p=p.split('?')[0]
        if p.startswith('/app/'): return APP+p[4:]
        return ROOT+p
    def end_headers(self):
        self.send_header('Access-Control-Allow-Origin','*'); self.send_header('Cache-Control','max-age=60' if self.path.endswith(('.m4s','.mp4')) else 'no-cache'); super().end_headers()
    def do_GET(self):
        if not self.path.startswith('/app/'): time.sleep(0.12)
        if self.path.startswith('/flaky/'):     # a stream that is down for its first few requests, then fine
            k=self.path.split('/')[2]; H.FL[k]=H.FL.get(k,0)+1
            if H.FL[k]<=int(k.split('-')[-1]): self.send_response(404); self.end_headers(); return
            self.path='/live/'+self.path.split('/',3)[3]; return self.do_GET()
        if '/live.livx/' in self.path:          # a live stream that keeps up to 12 hours (like the real Israeli streams)
            import urllib.parse as up, math
            q=up.parse_qs(up.urlparse(self.path).query); dvr=int(q.get('dvr',['0'])[0] or 0)
            if '/fourk/' in self.path and self.path.split('?')[0].endswith('playlist.m3u8'):
                body='#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=15000000,RESOLUTION=3840x2160\nindex.m3u8?l=0\n#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720\nindex.m3u8?l=1\n'
            elif self.path.split('?')[0].endswith('playlist.m3u8'):
                body='#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720\nindex.m3u8'+(('?dvr=%d'%dvr) if dvr else '')+'\n'
            else:
                if 'l=' in self.path: H.QC['lv'+q.get('l',['?'])[0]]=1
                n=int(time.time()//2); cnt=min(21600, max(6, dvr//2000)) if dvr else 6; first=n-cnt+1
                L=['#EXTM3U','#EXT-X-VERSION:7','#EXT-X-TARGETDURATION:2','#EXT-X-MEDIA-SEQUENCE:%d'%first,'#EXT-X-DISCONTINUITY-SEQUENCE:%d'%(first//15),'#EXT-X-MAP:URI="/ch1/init.mp4"']
                for sq in range(first,n+1):
                    if sq%15==0 and sq!=first: L.append('#EXT-X-DISCONTINUITY')
                    L+=['#EXTINF:2.000000,','/ch1/index%d.m4s'%(sq%15)]
                body='\n'.join(L)+'\n'
            b=body.encode(); self.send_response(200); self.send_header('Content-Type','application/vnd.apple.mpegurl'); self.send_header('Content-Length',str(len(b))); self.end_headers(); self.wfile.write(b); return
        if '/Manifest.ism/' in self.path:        # a 2-minute on-demand programme (like Kan's archive)
            if self.path.split('?')[0].endswith('playlist.m3u8'):
                body='#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720\nindex.m3u8\n'
            else:
                # a real server converts first: the first answer for a film comes only after a while
                k='slow-'+self.path.split('/')[2]
                if k!='slow-x' and not H.QC.get(k): H.QC[k]=1; import time as _t; _t.sleep(9)
                L=['#EXTM3U','#EXT-X-VERSION:7','#EXT-X-TARGETDURATION:2','#EXT-X-PLAYLIST-TYPE:VOD','#EXT-X-MEDIA-SEQUENCE:0','#EXT-X-MAP:URI="/ch1/init.mp4"']
                for sq in range(60):
                    if sq%15==0 and sq: L.append('#EXT-X-DISCONTINUITY')
                    L+=['#EXTINF:2.000000,','/ch1/index%d.m4s'%(sq%15)]
                body='\n'.join(L)+'\n#EXT-X-ENDLIST\n'
            b=body.encode(); self.send_response(200); self.send_header('Content-Type','application/vnd.apple.mpegurl'); self.send_header('Content-Length',str(len(b))); self.end_headers(); self.wfile.write(b); return
        if self.path.startswith('/jf/'): return self.jf('GET')
        if self.path.startswith('/redir/'):
            self.send_response(302); self.send_header('Location','/'+self.path[7:]); self.end_headers(); return
        super().do_GET()
    def do_POST(self):
        if self.path.startswith('/jf/'): return self.jf('POST')
        self.send_response(404); self.end_headers()
    def do_OPTIONS(self):
        self.send_response(204); self.send_header('Access-Control-Allow-Methods','GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers','Authorization, X-Emby-Authorization, X-Emby-Token, Content-Type'); self.end_headers()
    # a small Jellyfin media server: two libraries (films, series), Quick Connect and user/password sign-in
    QC={'polls':0}
    @staticmethod
    def tile():
        from PIL import Image, ImageDraw; import io
        im=Image.new('RGB',(3200,1800)); d=ImageDraw.Draw(im)
        for i in range(18): x,y=i%10*320,i//10*180; d.rectangle((x,y,x+319,y+179),fill=(20+i*12,60,200-i*10)); d.text((x+140,y+80),str(i),fill=(255,255,255))
        o=io.BytesIO(); im.save(o,'PNG'); return o.getvalue()
    PNG=None
    @staticmethod
    def poster():                            # a plain poster picture, made once
        if H.PNG is None:
            import io
            from PIL import Image, ImageDraw
            im=Image.new('RGB',(280,420),(40,90,160)); ImageDraw.Draw(im).rectangle([30,160,250,260],fill=(240,200,80))
            bb=io.BytesIO(); im.save(bb,'PNG'); H.PNG=bb.getvalue()
        return H.PNG
    FL={}
    def jf(self, method):
        import json, urllib.parse as up
        u=up.urlparse(self.path); p=u.path[3:]; q=up.parse_qs(u.query)
        n=int(self.headers.get('Content-Length') or 0); body=json.loads(self.rfile.read(n) or b'{}') if n else {}
        tok=self.headers.get('X-Emby-Token') or q.get('api_key',[''])[0]
        def out(o,code=200):
            b=json.dumps(o,ensure_ascii=False).encode(); self.send_response(code); self.send_header('Content-Type','application/json'); self.send_header('Content-Length',str(len(b))); self.end_headers(); self.wfile.write(b)
        AUTH={'AccessToken':'TOK1','User':{'Id':'U1','Name':'omri'}}
        if p=='/System/Info/Public': return out({'Id':'srv1','ServerName':'השרת של עמרי'})
        if p=='/QuickConnect/Initiate': H.QC['polls']=0; return out({'Code':'482913','Secret':'sec1'})
        if p=='/QuickConnect/Authorize': return out(True)
        if p=='/Sessions/Logout': return out({})
        if p=='/QuickConnect/Connect': H.QC['polls']+=1; return out({'Authenticated':H.QC['polls']>=2})
        if p=='/Users/AuthenticateWithQuickConnect': return out(AUTH)
        if p.startswith('/Users/Authenticate') and not (self.headers.get('Authorization') or '').startswith('MediaBrowser'): return out({},400)
        if p=='/Users/AuthenticateByName': return out(AUTH) if (body.get('Username'),body.get('Pw')) in (('omri','pw'),('hila','correct horse')) else out({},401)
        if p.startswith('/Items/') and '/Images/' in p:
            b=H.poster(); self.send_response(200); self.send_header('Content-Type','image/png'); self.send_header('Content-Length',str(len(b))); self.end_headers(); self.wfile.write(b); return
        if p.startswith('/Videos/') and p.endswith('Stream.vtt'):
            b='WEBVTT\n\n00:00:00.000 --> 01:00:00.000\nכתובית בעברית.\n\n02:00:00.000 --> 02:00:01.000\n- מה זה?\n'.encode(); self.send_response(200); self.send_header('Content-Type','text/vtt'); self.send_header('Content-Length',str(len(b))); self.end_headers(); self.wfile.write(b); return
        if '/Trickplay/' in p: H.QC['trick']=self.path; self.send_response(200); self.send_header('Content-Type','image/png'); b=H.tile(); self.send_header('Content-Length',str(len(b))); self.end_headers(); self.wfile.write(b); return
        if p.startswith('/Videos/'):
            if p.endswith('master.m3u8'):
                if q.get('api_key',[''])[0]!='TOK1': return out({},401)
                if 'hevc' in q.get('VideoCodec',[''])[0]: H.QC['hevc']=H.QC.get('hevc',0)+1; return out({},404)   # this TV "can" play HEVC, but it fails
                b=('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=8000000,RESOLUTION=1920x1080\nmain.m3u8?api_key=TOK1\n').encode()
            else:
                # a real server converts first: the first answer for a film comes only after a while
                k='slow-'+self.path.split('/')[2]
                if k!='slow-x' and not H.QC.get(k): H.QC[k]=1; import time as _t; _t.sleep(9)
                L=['#EXTM3U','#EXT-X-VERSION:7','#EXT-X-TARGETDURATION:2','#EXT-X-PLAYLIST-TYPE:VOD','#EXT-X-MEDIA-SEQUENCE:0','#EXT-X-MAP:URI="/ch1/init.mp4"']
                for sq in range(90):
                    if sq%15==0 and sq: L.append('#EXT-X-DISCONTINUITY')
                    L+=['#EXTINF:2.000000,','/ch1/index%d.m4s'%(sq%15)]
                b=('\n'.join(L)+'\n#EXT-X-ENDLIST\n').encode()
            self.send_response(200); self.send_header('Content-Type','application/vnd.apple.mpegurl'); self.send_header('Content-Length',str(len(b))); self.end_headers(); self.wfile.write(b); return
        if p=='/Playback/BitrateTest':
            n=int(q.get('Size',['1000000'])[0]); self.send_response(200); self.send_header('Content-Type','application/octet-stream'); self.send_header('Content-Length',str(n)); self.end_headers(); self.wfile.write(b'\0'*n); return
        if p.startswith('/Sessions/'): self.send_response(204); self.end_headers(); return
        if p=='/__qc': return out(H.QC)
        if p.startswith('/Items/') and p.endswith('/PlaybackInfo'):
            if 'AudioStreamIndex' in q: H.QC['aud']=q['AudioStreamIndex'][0]
            if 'SubtitleStreamIndex' in q: H.QC['sub']=q['SubtitleStreamIndex'][0]
            if tok!='TOK1': return out({},401)
            iid=p.split('/')[2]; vc=((body.get('DeviceProfile') or {}).get('TranscodingProfiles') or [{}])[0].get('VideoCodec','h264')
            return out({'PlaySessionId':'ps1','MediaSources':[{'Id':iid,'Container':'mkv','Bitrate':9000000,'MediaStreams':[{'Index':0,'Type':'Video','Codec':'hevc','BitDepth':10},{'Index':1,'Type':'Audio','Codec':'eac3','Language':'eng','IsDefault':True},{'Index':2,'Type':'Audio','Codec':'eac3','Language':'heb'},{'Index':3,'Type':'Subtitle','Language':'heb','Codec':'subrip','IsTextSubtitleStream':True,'IsExternal':True,'DeliveryMethod':'External','DeliveryUrl':'/Videos/%s/%s/Subtitles/3/0/Stream.vtt'%(iid,iid)}],'TranscodingUrl':'/Videos/%s/master.m3u8?MediaSourceId=%s&VideoCodec=%s&api_key=TOK1'%(iid,iid,vc.replace(',','%2C'))}]})
        if tok!='TOK1': return out({},401)
        def mov(i): return {'Id':'M%d'%i,'Name':'סרט מספר %d'%i,'Type':'Movie','ProductionYear':1985+i if i<=7 else 2000+i,'Genres':['Action'] if i<=8 else ['Comedy'] if i<=11 else ['Drama'],'ProductionLocations':['Israel'] if 12<=i<=19 else ['United States of America'],'CommunityRating':5+i*0.2,'RunTimeTicks':6e10,'Overview':'תקציר של סרט %d'%i,'ImageTags':{'Primary':'t'},'MediaType':'Video','IsFolder':False,'UserData':{'PlayedPercentage':40 if i==3 else 0,'PlaybackPositionTicks':600000000 if i==3 else 0}}
        def ser(i): return {'Id':'S%d'%i,'Name':'סדרה %d'%i,'Type':'Series','ProductionYear':2010+i,'Overview':'סדרה','ImageTags':{'Primary':'t'},'IsFolder':True,'UserData':{}}
        def ep(i): return {'Id':'E%d'%i,'Name':'שם הפרק %d'%i,'Type':'Episode','SeriesName':'סדרה 1','ParentIndexNumber':1,'IndexNumber':i,'ImageTags':{'Primary':'t'},'MediaType':'Video','IsFolder':False,'UserData':{'Played':i<=2}}
        if p.startswith('/MediaSegments/'): return out({'Items':[]})
        if 'Trickplay' in self.path and p.startswith('/Users/U1/Items/'): i=p.split('/')[-1]; return out({'Id':i,'Trickplay':{i:{'320':{'Width':320,'Height':180,'TileWidth':10,'TileHeight':10,'ThumbnailCount':18,'Interval':10000,'Bandwidth':1}}}})
        if p=='/Users/U1/Views': return out({'Items':[{'Id':'vm','Name':'סרטים','CollectionType':'movies'},{'Id':'vt','Name':'סדרות','CollectionType':'tvshows'},{'Id':'vmu','Name':'מוזיקה','CollectionType':'music'}]})
        if p=='/Users/U1/Items/Resume': return out({'Items':[mov(3)]})
        if p=='/Shows/NextUp': return out({'Items':[ep(3)]})
        if p=='/Shows/S1/Episodes': return out({'Items':[ep(i) for i in range(1,9)]})
        if p=='/Genres':
            return out({'Items':[{'Id':'g1','Name':'Action'},{'Id':'g2','Name':'Comedy'}] if q.get('ParentId',[''])[0]=='vm' else []})
        if p=='/Users/U1/Items':
            if 'searchTerm' in q: return out({'Items':[mov(i) for i in (7,17) if q['searchTerm'][0] in 'סרט 7 17']})
            pid=q.get('ParentId',[''])[0]
            if 'GenreIds' in q: return out({'Items':[mov(i) for i in range(1,9 if q['GenreIds'][0]=='g1' else 4)]})
            if pid=='vm': return out({'Items':[mov(i) for i in range(1,21)]})
            if pid=='vt': return out({'Items':[ser(i) for i in range(1,4)]})
            return out({'Items':[]})
        return out({},404)
    def log_message(self,*a): pass
http.server.ThreadingHTTPServer(('127.0.0.1',8099),H).serve_forever()
