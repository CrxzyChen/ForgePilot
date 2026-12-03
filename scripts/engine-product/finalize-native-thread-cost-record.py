"""Seal the recorder's output after it closes; retain the pre-finalization record."""
from pathlib import Path
import hashlib,json,shutil,sys
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
result=Path(sys.argv[1]).resolve()
record=json.loads(result.read_text(encoding='utf-8-sig'))
log=Path('artifacts/engine-product/N08/native-thread-cost-record.log').resolve()
assert record['hashes'][str(log)]==hashlib.sha256(b'').hexdigest()
lines=log.read_text(encoding='utf-8-sig').strip().splitlines()
assert len(lines)==1 and Path(json.loads(lines[0])['result'])==result
original=result.with_name('result-before-log-finalization.json')
assert not original.exists()
shutil.copyfile(result,original)
record['hashes'][str(log)]=sha(log)
record['hashes'][str(original)]=sha(original)
record['hashes'][str(Path(__file__).resolve())]=sha(__file__)
record['logFinalization']={
    'reason':'Recorder bound its output while empty; bind the completed output after process exit.',
    'originalRecord':str(original),'originalRecordSha256':sha(original),
    'onlyExistingBindingChanged':str(log),'measurementsAndPlanSummaryChanged':False}
result.write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({'result':str(result),'status':'LOG_FINALIZED'}))
