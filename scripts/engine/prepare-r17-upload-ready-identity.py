"""Correct distinct native owner identities in a new frozen measurement epoch."""
import hashlib,json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
profile=json.loads((ROOT/'docs/testing/R17-PLAYER-UPLOAD-OBSERVER-PAIR-v3.json').read_text(encoding='utf8'))
profile['identity']='r17-player-upload-observer-pair/4'
profile['priorFailures'].append('artifacts/engine-functional/r17-player-upload-observer-pair/matrix-mlw4o9_e/result.json')
profile['method'][1]=profile['method'][1].replace('matching owned source session','matching control reply owner and stable nonempty source session/generation (distinct native identities)')
profile['identityCorrection']='v3 wrongly equated independently generated resource-decode/control owner and native simulation sourceSession. Retain100 readiness observations, zero sampling slots and forced owned-process cleanup as failed harness evidence. v4 verifies the response control owner, stable positive sourceGeneration and nonempty sourceSession across two advancing complete snapshots. No product or workload change, no numerical criterion change.'
profile['identitySourceBindings']={p:hashlib.sha256((ROOT/p).read_bytes()).hexdigest() for p in ['crates/player/src/main.rs','crates/player/src/native_player.rs','crates/player/src/resource_decode_live.rs','crates/player/src/player_control_stdio.rs']}
destination=ROOT/'docs/testing/R17-PLAYER-UPLOAD-OBSERVER-PAIR-v4.json';assert not destination.exists();destination.write_text(json.dumps(profile,indent=2)+'\n',encoding='utf8')
source=(ROOT/'scripts/engine/measure-r17-player-upload-ready-pair.py').read_text(encoding='utf8')
source=source.replace('PAIR-v3.json','PAIR-v4.json').replace('def ready(data,owner):','def ready(data):').replace("data['sourceSession']==owner", "isinstance(data['sourceSession'],str) and bool(data['sourceSession']) and isinstance(data['sourceGeneration'],int) and data['sourceGeneration']>0")
source=source.replace("assert v['requestId']==request_id", "assert v['requestId']==request_id and v['owner']==row['owner']")
source=source.replace("ready(data,row['owner'])",'ready(data)')
source=source.replace("data['deviceGeneration']==last_ready['deviceGeneration']:","data['deviceGeneration']==last_ready['deviceGeneration'] and data['sourceSession']==last_ready['sourceSession'] and data['sourceGeneration']==last_ready['sourceGeneration']:")
destination=ROOT/'scripts/engine/measure-r17-player-upload-ready-pair-v4.py';assert not destination.exists();destination.write_text(source,encoding='utf8')
print(json.dumps({'profile':profile['identity'],'actor':str(destination)}))
