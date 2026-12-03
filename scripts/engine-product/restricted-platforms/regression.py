from pathlib import Path
import subprocess,sys,json
binding,attempt=sys.argv[1:]
out=Path('artifacts/engine-product/N13')/('restricted-regression-'+attempt)
out.mkdir(); rows=[]
suites=[('audio-advanced','audio-advanced/ordinary'),('audio','audio/ordinary'),('navigation-world','navigation-world/ordinary'),('navigation','navigation/ordinary'),('physics','physics/ordinary'),('mixed','vertical/mixed'),('physics-advanced','physics-advanced/ordinary'),('imaging','advanced-imaging/ordinary'),('fonts','fonts/ordinary'),('media','media-devices/ordinary'),('extensions','extensions/ordinary')]
for suite,script in suites:
 with (out/(suite+'.log')).open('x',encoding='utf8')as f:
  code=subprocess.call(['node','scripts/engine-product/'+script+'.mjs',binding,'n13-restricted-'+attempt],stdout=f,stderr=subprocess.STDOUT)
 rows.append({'suite':suite,'script':script,'exit':code});print(suite,code,flush=True)
 (out/'progress.json').write_text(json.dumps(rows,indent=2)+'\n')
 assert code==0,(suite,code)
(out/'result.json').write_text(json.dumps({'status':'PASS','runs':rows},indent=2)+'\n')
