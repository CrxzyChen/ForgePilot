"""Pair actual UI protocol processes across Text ownership migration."""
import argparse,json,subprocess
from pathlib import Path
from sources import ROOT,sha,write_new,native_sources
p=argparse.ArgumentParser();p.add_argument('attempt');p.add_argument('--exe',required=True);a=p.parse_args()
out=ROOT/('artifacts/engine-product/N11/text-ui-wire-'+a.attempt);out.mkdir(exist_ok=False);exe=(ROOT/a.exe).resolve();before=native_sources()
def document(policy='reject',face='font:noto-sans-sc',fallback='reject'):
 return {'version':'native-ui-document/2','font':{'face':face,'missingFace':fallback,'missingGlyph':policy},'nodes':[{'id':id,'parent':None,'kind':'button' if i==0 else 'label','anchors_min':[0,0],'anchors_max':[1,0],'offsets':[10,10+i*150,-10,140+i*150],'visible':True,'enabled':True,'clip_children':False,'text':'北岸货站 Timber depot delivering cargo through the northern forest and returning to the harbor with supplies','text_style':{'size':24,'align':'left',**({'flow':{'version':'native-ui-text-flow/1','wrap':id,'overflow':'ellipsis','max_lines':3}} if i<2 else {})},'image':None,'fixed_list':None} for i,id in enumerate(['word','grapheme','legacy'])]}
requests=[];responses=[]
def run(doc,commands):
 child=subprocess.Popen([str(exe)],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,cwd=ROOT)
 rows=[];rev=0
 def ask(command):
  nonlocal rev
  envelope={'protocol':'native-ui-session/2','command':command};raw=json.dumps(envelope,ensure_ascii=False).encode()+b'\n';child.stdin.write(raw);child.stdin.flush();reply=json.loads(child.stdout.readline());requests.append(envelope);responses.append(reply);rows.append(reply)
  if reply['ok']:rev=reply['value'].get('revision',rev)
  return reply
 try:
  initial=ask({'op':'open','session':'ui-session:text','document':doc,'viewport':[320,480],'observe_work':True})
  if initial['ok']:
   for cmd in commands:ask(dict(cmd,session='ui-session:text',revision=rev))
 finally:
  child.stdin.close();code=child.wait(timeout=10);assert code==0;assert not child.stderr.read()
 return rows
commands=[{'op':'snapshot'},{'op':'input','event':{'type':'pointer_down','point':[20,30]}},{'op':'input','event':{'type':'pointer_up','point':[20,30]}},{'op':'resize','viewport':[220,480]},{'op':'patch','id':'word','text':'New shipment\r\n新货物'},{'op':'patch','id':'word','text':'\U0010ffff'},{'op':'snapshot'}]+[{'op':'snapshot'}]*120
rows=run(document(),commands);initial=rows[0]['value']['nodes'];assert initial[0]['text_layout']['truncated'] and initial[0]['text_layout']['text'].endswith('…');assert 'text_layout' not in initial[2]
assert rows[3]['value']['routed']['activated']=='word';assert not rows[6]['ok'];assert rows[7]['value']['nodes'][0]['text']=='New shipment\r\n新货物';assert rows[7]['value']['nodes'][0]['text_layout']['text']=='New shipment\n新货物';assert all(row==rows[7] for row in rows[8:])
assert not run(document(face='font:unavailable'),[])[0]['ok'];assert run(document(face='font:unavailable',fallback='bundled-default'),[])[0]['ok']
replacement=document('replacement');replacement['nodes'][0]['text']='中\U0010ffff';r=run(replacement,[])[0];assert r['ok'] and r['value']['nodes'][0]['text_layout']['text']=='中\ufffd'
write_new(out/'requests.json',requests);write_new(out/'responses.json',responses);write_new(out/'result.json',{'status':'PASS','commands':len(requests),'executable':str(exe),'executableSha256':sha(exe),'responsesSha256':sha(out/'responses.json'),'sourcesUnchanged':before==native_sources(),'scope':'Real protocol process; wrapping/ellipsis, source/CRLF, missing glyph/font, hit activation, atomic failure, 120 unchanged snapshots and process exit. Exact before/after response equality checked separately.'});print(out,len(requests),'PASS')
