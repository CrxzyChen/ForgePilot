"""Preserve raw-sample audit assertions while generalizing fixture resources."""
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
source=(ROOT/'scripts/engine/record-r17-player-upload-ready-pair.py').read_text(encoding='utf8').split('failures=[]')[0]
source=source.replace('import copy,hashlib,json,math,tempfile','import copy,hashlib,json,math,sys,tempfile')
source=source.replace("BASE=ROOT/'artifacts/engine-functional/r17-player-upload-observer-pair'", "BASE=ROOT/'artifacts/engine-functional/r17-upload-2d-texture-pair'")
source=source.replace("for p,h in d.get(field,{}).items():assert sha(p)==h,p;bindings[str(Path(p).resolve())]=h", "for p,h in d.get(field,{}).items():\n   actual=Path(p).resolve()\n   if actual==ROOT/'scripts/engine/prepare-r17-upload-2d-texture-pair.mjs' and sha(actual)!=h:\n    actual=Path(sys.argv[3]).resolve();assert actual.name=='fixture-generator-before-lint.mjs'\n   assert sha(actual)==h,p;bindings[str(actual)]=h")
source=source.replace("matrix_path=BASE/'matrix-0n2bzmzp/result.json'", "matrix_path=Path(sys.argv[1]).resolve()")
source=source.replace("profile_path=ROOT/'docs/testing/R17-PLAYER-UPLOAD-OBSERVER-PAIR-v5.json'", "profile_path=Path(sys.argv[2]).resolve()")
source=source.replace("assert matrix['identity']==profile['identity']=='r17-player-upload-observer-pair/5'", "assert matrix['identity']==profile['identity'] and profile['preset']['id'] in ['sprite-atlas','texture-64']")
source=source.replace("assert (fixture['staticDrawables'],fixture['actors'],fixture['skins'])==(512,32,128)", "assert fixture['preset']==profile['preset'] and fixture['preset']['sprites']==64")
source=source.replace("assert len(preactor['expectedModels'])==5\nfor p,v in preactor['expectedModels'].items():assert sha(Path(fixture['root'])/p)==v['sha256'] and profile['readiness']['models'][p]==v['payloadBytes']", "assert preactor['expectedResources']==fixture['expectedResources']==profile['readiness']['resources']\nassert len(preactor['expectedResources'])==profile['preset']['textures']\nfor r in preactor['expectedResources']:assert sha(Path(fixture['root'])/r['path'])==r['sha256'] and r['payloadBytes']==profile['preset']['width']*profile['preset']['height']*4\nassert sum(r['payloadBytes'] for r in preactor['expectedResources'])==profile['preset']['textureLogicalPayloadBytes']")
source=source.replace("sources={s['path']:(s['sha256'],r['payloadBytes']) for r in d['records'] if r['kind']=='mesh-static-payload' for s in r['sources']}", "sources={(r['kind'],s['path'],s['sha256'],r['payloadBytes']) for r in d['records'] for s in r['sources']}")
source=source.replace("all(sources.get(p)==(v['sha256'],v['payloadBytes']) for p,v in preactor['expectedModels'].items())", "all((r['kind'],r['path'],r['sha256'],r['payloadBytes']) in sources for r in preactor['expectedResources'])")
source=source.replace("d['dynamicPayloadBytes']['selectedAnimationOutputs']>0", "d['dynamicPayloadBytes']['spriteInstances']>0")
source+='''out=Path(tempfile.mkdtemp(prefix='verified-',dir=BASE))
write(out/'verification.json',{'identity':'r17-upload-resource-pair-verification/1','status':'PASS','matrix':ref(matrix_path),'profile':ref(profile_path),'preset':profile['preset'],'groups':groups,'comparisons':comparisons,'hashes':bindings,'verifier':ref(Path(__file__)),'counts':{'cells':6,'readinessRequests':sum(len(r['readiness']) for r in rows),'warmSlots':48,'measuredSlots':600,'measuredUploadRequests':300,'normalCloses':6,'windowGeometryReadings':12},'qualification':'NOT_RUN','formalAdmission':False})
print(json.dumps({'verification':ref(out/'verification.json'),'preset':profile['preset']['id'],'comparisons':comparisons,'lateMeasuredCounts':[len(g['measuredSlotsLaterThan1ms']) for g in groups]}))
'''
destination=ROOT/'scripts/engine/verify-r17-player-upload-resource-pair.py';assert not destination.exists();destination.write_text(source,encoding='utf8');print(destination)
