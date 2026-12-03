"""Recover only an omitted output path from the original terminal child log; execute no native process."""
import copy
import hashlib
import json
from pathlib import Path
import re
import shutil
import sys

ROOT=Path(__file__).resolve().parents[2]
out=Path(sys.argv[1]).resolve();assert out.is_relative_to(ROOT/'artifacts/engine-functional/r16-original-player-socket-lighting-tests')
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()


def write(path,value):
    with Path(path).open('x',encoding='utf8') as stream:json.dump(value,stream,indent=2)


original=read(out/'result.json');contract=read(out/'contract.json')
for key in ['hashes','artifactHashes']:
    for p,h in original[key].items():assert digest(p)==h,p
assert len(original['cases'])==5 and all(c['status']=='PASS' and c['exitCode']==0 for c in original['cases'])
row=copy.deepcopy(original['cases'][1]);assert row['originalGeneratedOutput'] is None and row['outputCopies']==[]
stdout=out/'case-1/stdout.txt';text=stdout.read_text(encoding='utf8')
matches=re.findall(r'R15_POINT_LIGHT_GPU ([^\r\n]+)',text);assert len(matches)==1
output=Path(matches[0].strip()).resolve()
assert output.parent==ROOT/'artifacts/engine-functional/r15-point-light-gpu' and re.fullmatch(r'run-[0-9]+',output.name)
assert str(output) not in row['preexistingPointOutputs'] and output.is_dir()
folder=out/'case-1/point-output';folder.mkdir();copies=[]
for source in sorted(output.iterdir()):
    assert source.is_file() and not source.is_symlink()
    destination=folder/source.name;shutil.copyfile(source,destination);assert digest(source)==digest(destination)
    copies.append(dict(source=str(source),copy=str(destination),sha256=digest(source)))
assert len(copies)==11
row['originalGeneratedOutput']=str(output);row['outputCopies']=copies
row['outputMetadataRecoveredFromOriginalTerminalStdout']=True
row['outputRecoveryNativeExecutions']=0
write(out/'case-1-v2.json',row)
recovery=out/'output-recovery.json'
write(recovery,dict(identity='r16-socket-point-output-terminal-log-recovery/1',status='RECOVERED_ORIGINAL_TERMINAL_NATIVE_OUTPUT_METADATA_ONLY',
    originalReceipt=str(out/'result.json'),originalReceiptSha256=digest(out/'result.json'),originalCaseOutcome=str(out/'case-1.json'),
    originalCaseOutcomeSha256=digest(out/'case-1.json'),stdout=str(stdout),stdoutSha256=digest(stdout),pid=row['pid'],exitCode=0,
    originalGeneratedOutput=str(output),outputCopies=copies,nativeExecutions=0,originalNativeOutcomesUnchanged=True,
    productFixtureThresholdOracleBudgetsChanged=False,reason='Libtest printed the case prefix before the marker on the same line; anchored collector missed the otherwise unambiguous original child marker.'))
failure=out/'audit-v1-failure.json'
write(failure,dict(identity='r16-socket-point-output-collector-failure/1',status='PRESERVED_NATIVE_PASS_OUTPUT_COLLECTION_AND_AUDIT_FAILURE',
    nativeCases=5,nativePasses=5,auditExitCode=1,auditFailure='TypeError at auditor line93: originalGeneratedOutput None',
    collectorError='Start-of-line regex missed marker after libtest case prefix',originalReceipt=str(out/'result.json'),
    originalReceiptSha256=digest(out/'result.json'),nativeReruns=0,productChange=False,originalAssertionsFixturesThresholdsUnchanged=True))
result=copy.deepcopy(original);result['cases'][1]=row
result['hashes'][str(out/'result.json')]=digest(out/'result.json')
for p in [Path(__file__).resolve(),recovery,failure,out/'case-1-v2.json']:
    result['hashes'][str(p)]=digest(p)
for item in copies:
    result['artifactHashes'][item['source']]=item['sha256'];result['artifactHashes'][item['copy']]=item['sha256']
result['outputRecovery']=str(recovery);result['preservedOutputCollectionAuditFailure']=str(failure)
result['caseOutcomeOverrides']={'1':str(out/'case-1-v2.json')};result['additionalNativeExecutions']=0
write(out/'result-v2.json',result)
auditor=ROOT/'scripts/engine/check-r16-original-socket-lighting-v2.py'
write(out/'audit-contract-v2.json',dict(identity='r16-original-socket-lighting-audit/2',
    inputs={**read(out/'audit-contract.json')['inputs'],str(auditor):digest(auditor),str(recovery):digest(recovery),str(failure):digest(failure)},
    receipt=str(out/'result-v2.json'),runner=contract['runner'],outputRecovery=str(recovery),output=str(out/'audit-result.json')))
print(json.dumps(dict(status='RECOVERED_TERMINAL_OUTPUT_METADATA_ONLY',root=str(out),originalNativeCases=5,newNativeExecutions=0,outputCopies=len(copies))))
