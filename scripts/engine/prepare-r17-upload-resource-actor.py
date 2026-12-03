"""Derive a resource-generic actor while preserving the measured animation actor."""
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
source=(ROOT/'scripts/engine/measure-r17-player-upload-ready-pair-v5.py').read_text(encoding='utf8')
source=source.replace("PROFILE=ROOT/'docs/testing/R17-PLAYER-UPLOAD-OBSERVER-PAIR-v5.json'", "PROFILE=Path(sys.argv[1]).resolve()")
source=source.replace("base=ROOT/'artifacts/engine-functional/r17-player-upload-observer-pair'", "base=ROOT/'artifacts/engine-functional/r17-upload-2d-texture-pair'")
source=source.replace('inputs=[PROFILE,', "inputs=[PROFILE,ROOT/profile['contract'],ROOT/'docs/testing/R17-PLAYER-UPLOAD-OBSERVER-PAIR-v5.json',")
source=source.replace("expected_models={p:{'sha256':sha(Path(fixture['root'])/p),'payloadBytes':b} for p,b in profile['readiness']['models'].items()}", "expected_resources=profile['readiness']['resources']\nassert expected_resources==fixture['expectedResources']\nfor resource in expected_resources:assert sha(Path(fixture['root'])/resource['path'])==resource['sha256']")
source=source.replace("'expectedModels':expected_models", "'expectedResources':expected_resources")
source=source.replace("sources={s['path']:(s['sha256'],r['payloadBytes']) for r in data['records'] if r['kind']=='mesh-static-payload' for s in r['sources']}", "sources={(r['kind'],s['path'],s['sha256'],r['payloadBytes']) for r in data['records'] for s in r['sources']}")
source=source.replace("all(sources.get(p)==(v['sha256'],v['payloadBytes']) for p,v in expected_models.items())", "all((r['kind'],r['path'],r['sha256'],r['payloadBytes']) in sources for r in expected_resources)")
source=source.replace("data['dynamicPayloadBytes']['selectedAnimationOutputs']>0", "data['dynamicPayloadBytes'][profile['readiness']['dynamicPayload']]>0")
destination=ROOT/'scripts/engine/measure-r17-player-upload-resource-pair.py';assert not destination.exists();destination.write_text(source,encoding='utf8')
print(destination)
