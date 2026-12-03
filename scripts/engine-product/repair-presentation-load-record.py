"""Preserve and supersede a receipt that accidentally hashed its own in-flight log."""
import concurrent.futures
import hashlib
import json
import pathlib
import tempfile

root=pathlib.Path.cwd();read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
original=root/'artifacts/engine-product/N08/presentation-load-progress-6l4w8240/result.json'
record=read(original);hashes=record['hashes']
log=root/'artifacts/engine-product/N08/presentation-load-record.log'
writer=root/'scripts/engine-product/record-presentation-load-progress.py'
archive=root/'artifacts/engine-product/N08/record-presentation-load-progress-first.py'
log_key=next(p for p in hashes if pathlib.Path(p)==log)
writer_key=next(p for p in hashes if pathlib.Path(p)==writer)
assert hashes[log_key]==hashlib.sha256(b'').hexdigest() and sha(log)!=hashes[log_key]
assert sha(archive)==hashes[writer_key]
del hashes[log_key];del hashes[writer_key]
def verify(item):
    p,h=item;assert sha(p)==h,p
with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:list(pool.map(verify,hashes.items()))
for p in [original,log,writer,archive,pathlib.Path(__file__)]:hashes[str(p)]=sha(p)
record['identity']='n08-presentation-load-progress-corrected/1'
record['supersedes']=str(original)
record['evidenceRepair']={
    'reason':'Original writer glob included presentation-load-record.log while its redirected stdout was still empty; post-write verification correctly rejected the stale empty-file hash. This was a receipt-construction failure, not a runtime/gate failure.',
    'originalReceiptPreserved':True,'originalLogPreserved':True,'originalWriterArchived':str(archive),
    'change':'Exclude the active record log in the writer. This corrected receipt binds the completed original log, archived original writer, corrected writer and unchanged evidence. Do not rerun the plan-appending writer.',
    'qualification':'NOT_RUN','unchangedRemainingHashesVerified':len(hashes)-5}
out=pathlib.Path(tempfile.mkdtemp(prefix='presentation-load-progress-corrected-',dir=root/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert original.relative_to(root).as_posix() in task['evidence']
assert not any('presentation-load-progress-corrected-' in p for p in task['evidence'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('本轮证据写入器把仍在输出的自身日志误纳入哈希，写后核验发现空文件哈希过期；保留原记录、完整日志和原脚本，修正写入器排除该日志并追加纠正记录。全部运行数据和验收状态未变，纠正记录重新绑定已完成日志，旧记录仅作被替代的失败证据。')
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),boundFiles=len(hashes)),ensure_ascii=True))
