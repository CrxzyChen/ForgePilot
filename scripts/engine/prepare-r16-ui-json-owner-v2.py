"""Freeze a private fresh-JSON admission experiment; no product mutation."""
import hashlib,json,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-ui-json-owner'
BASE.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='prepared-',dir=BASE))
source=ROOT/'studio/resource-validation/native-ui-publication-v2.ts'
original=source.read_text(encoding='utf8')
candidate=original
edits=[]
def replace(before,after):
 global candidate
 assert candidate.count(before)==1,before
 candidate=candidate.replace(before,after)
 edits.append(dict(before=before,after=after))
replace('const reject: (field: string) => never = rejectNativeUiPublicationV2;',
 'const reject: (field: string) => never = rejectNativeUiPublicationV2;\nlet privateParsedJsonAdmission = false;')
replace('  if (Reflect.ownKeys(value).length !== fields.length)\n    reject("record fields");',
 '  if (privateParsedJsonAdmission) {\n    if (Object.keys(value).length !== fields.length) reject("record fields");\n    for (const key of fields) if (!Object.hasOwn(value, key)) reject("record field " + key);\n    return value as Record<string, unknown>;\n  }\n  if (Reflect.ownKeys(value).length !== fields.length)\n    reject("record fields");')
replace('  if (Reflect.ownKeys(value).length !== value.length + 1)\n    reject("array fields");',
 '  // JSON.parse without a reviver creates dense ordinary arrays with data fields.\n  if (privateParsedJsonAdmission) return value;\n  if (Reflect.ownKeys(value).length !== value.length + 1)\n    reject("array fields");')
append='''\n/** Private experiment: the only optimized entry accepts bytes as a string,\n * performs its own JSON.parse without a reviver, and returns the original\n * validator's detached deeply frozen copy. No caller graph, override, callback,\n * proxy or accessor can enter the synchronous optimized scope. */\nexport function privateParseNativeUiPublicationV2(frame: string): NativeUiPublicationV2 {\n  if (typeof frame !== "string") reject("frame");\n  const value: unknown = JSON.parse(frame);\n  if (privateParsedJsonAdmission) reject("reentrant JSON admission");\n  privateParsedJsonAdmission = true;\n  try { return copyNativeUiPublicationV2(value); }\n  finally { privateParsedJsonAdmission = false; }\n}\n'''
candidate+=append
back=candidate[:-len(append)]
for e in reversed(edits):
 assert back.count(e['after'])==1
 back=back.replace(e['after'],e['before'])
assert back==original
(out/'original.ts').write_bytes(source.read_bytes())
(out/'candidate.ts').write_text(candidate,encoding='utf8')
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
contract=dict(identity='r16-private-fresh-json-ui-validator/1',status='FROZEN_BEFORE_EXECUTION',task='P85-01-C4',source=str(source),sourceSha256=sha(source),original=str(out/'original.ts'),candidate=str(out/'candidate.ts'),edits=edits,append=append,productChanged=False,
 scope='First isolate exact-field descriptor allocation in the actual current UI validator. All value/capacity/source-independent validations and detached immutable copying remain. Only private fresh JSON parse entry bypasses impossible accessor/symbol/hidden/hole checks; strict public entry is byte-identical outside branch.',
 cost=dict(repetitions=3,independentProcesses=6,order=['baseline','candidate','candidate','baseline','baseline','candidate'],warmupPublications=600,measuredPublicationsPerProcess=18000,metric='cumulative V8 allocation sampling at4096bytes;includescollectedobjects;notRSS',materialReductionPercent=10),
 decision='Do not adopt a product optimization or rerun RSS from this microprobe alone. If semantic checks and material allocation pass, separately integrate at a private native client ownership boundary and verify full host/override/error/retirement behavior first.',
 originalQualificationFailuresRetained=True,qualification='NOT_RUN')
(out/'contract.json').write_text(json.dumps(contract,indent=2)+'\n',encoding='utf8')
(out/'preparation-bindings.json').write_text(json.dumps({str(p):sha(p) for p in [source,out/'original.ts',out/'candidate.ts',out/'contract.json',Path(__file__)]},indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(out=str(out),contract=str(out/'contract.json'))))
