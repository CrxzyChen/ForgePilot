"""Freeze private parsed-graph branding and exact host routing changes."""
import hashlib,json,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-ui-json-owner'
out=Path(tempfile.mkdtemp(prefix='branded-',dir=BASE))
source=ROOT/'studio/resource-validation/native-ui-publication-v2.ts'
original=source.read_text(encoding='utf8');candidate=original;edits=[]
def replace(before,after):
 global candidate
 assert candidate.count(before)==1,before
 candidate=candidate.replace(before,after);edits.append(dict(before=before,after=after))
replace('const reject: (field: string) => never = rejectNativeUiPublicationV2;',
 'const reject: (field: string) => never = rejectNativeUiPublicationV2;\nconst privateParsedUiValues = new WeakSet<object>();\n/** Trusted native client decoder only; never applied to a caller override. */\nexport function privateClaimParsedUiReply<T>(value: T): T {\n  if (value && typeof value === "object") privateParsedUiValues.add(value);\n  return value;\n}')
replace('  if (Reflect.ownKeys(value).length !== fields.length)\n    reject("record fields");',
 '  if (privateParsedUiValues.has(value)) {\n    if (Object.keys(value).length !== fields.length) reject("record fields");\n    for (const key of fields) {\n      if (!Object.hasOwn(value, key)) reject("record field " + key);\n      privateClaimParsedUiReply((value as Record<string, unknown>)[key]);\n    }\n    return value as Record<string, unknown>;\n  }\n  if (Reflect.ownKeys(value).length !== fields.length)\n    reject("record fields");')
replace('  if (Reflect.ownKeys(value).length !== value.length + 1)\n    reject("array fields");',
 '  // Branding descends only through admitted fresh JSON data properties.\n  if (privateParsedUiValues.has(value)) {\n    for (let i = 0; i < value.length; i++) privateClaimParsedUiReply(value[i]);\n    return value;\n  }\n  if (Reflect.ownKeys(value).length !== value.length + 1)\n    reject("array fields");')
append='''\n/** Private byte-only microprobe; public copy admission remains strict. */\nexport function privateParseNativeUiPublicationV2(frame: string): NativeUiPublicationV2 {\n  if (typeof frame !== "string") reject("frame");\n  const value: unknown = JSON.parse(frame);\n  return copyNativeUiPublicationV2(privateClaimParsedUiReply(value));\n}\n'''
candidate+=append
host=ROOT/'studio/runtime-host/native-ui-host-v2.ts'
hostOriginal=host.read_text(encoding='utf8');hostCandidate=hostOriginal;hostEdits=[]
def hostreplace(before,after):
 global hostCandidate
 assert hostCandidate.count(before)==1,before
 hostCandidate=hostCandidate.replace(before,after);hostEdits.append(dict(before=before,after=after))
hostreplace('  copyNativeUiWorkV2,','  copyNativeUiWorkV2,\n  privateClaimParsedUiReply,')
hostreplace('import { createNativeUiClientV2 } from "./adapters/native-ui-client-v2.ts";',
 'import { createNativeUiClientV2 } from "./adapters/native-ui-client-v2.ts";\nimport { NativeRuntimeClient } from "./adapters/native-runtime-client.ts";\nconst privateOriginalUiRequest = NativeRuntimeClient.prototype.request;\nconst privateOriginalUiDecode = NativeRuntimeClient.prototype.requestDecoded;')
hostreplace('''          value = await this.#client.request({
            ...owned,
            session: this.#token,
            revision: this.#revision,
          });''', '''          const command = { ...owned, session: this.#token, revision: this.#revision };
          // An overridden request/decoder may return caller graphs. Keep their
          // original strict descriptor validation and do not execute a clone.
          const native = this.#client.request === privateOriginalUiRequest
            && this.#client.requestDecoded === privateOriginalUiDecode;
          value = await (native
            ? this.#client.requestDecoded(command, value => value,
                { command, decode: privateClaimParsedUiReply })
            : this.#client.request(command));''')
for name,p,old,new in [('validator',source,original,candidate),('host',host,hostOriginal,hostCandidate)]:
 (out/(name+'-original.ts')).write_bytes(p.read_bytes())
 (out/(name+'-candidate.ts')).write_bytes(new.encode('utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
contract=dict(identity='r16-private-branded-fresh-json-ui-validator/1',status='FROZEN_BEFORE_EXECUTION',task='P85-01-C4',source=str(source),sourceSha256=sha(source),original=str(out/'validator-original.ts'),candidate=str(out/'validator-candidate.ts'),edits=edits,append=append,hostSource=str(host),hostSourceSha256=sha(host),hostOriginal=str(out/'host-original.ts'),hostCandidate=str(out/'host-candidate.ts'),hostEdits=hostEdits,
 ownership='Only exact original request/requestDecoded route receives the native client freshly parsed result. All overridden ports use original request and strict descriptor admission. WeakSet brands contain no strong graph cache and descend during existing value/field validation. Detached frozen output copying/value constraints/host transition/delivery/abort/retirement are unchanged. Initial cold prepared open still uses strict admission.',
 cost=dict(repetitions=3,independentProcesses=6,order=['baseline','candidate','candidate','baseline','baseline','candidate'],warmupPublications=600,measuredPublicationsPerProcess=18000,metric='cumulative V8 allocation sampling4096bytes;notRSS',materialReductionPercent=10),
 productChanged=False,qualification='NOT_RUN',decision='Require semantic and allocation microprobe, unchanged original full UI host/strict validator/transition tests plus explicit caller override no-getter and delivery cancellation before any adoption. Then require current ordinary Workbench evidence; micro allocations do not prove RSS causality.')
(out/'contract.json').write_text(json.dumps(contract,indent=2)+'\n',encoding='utf8')
files=[source,host,*out.glob('*.ts'),out/'contract.json',Path(__file__)]
(out/'preparation-bindings.json').write_text(json.dumps({str(p):sha(p) for p in files},indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(out=str(out),contract=str(out/'contract.json'))))
