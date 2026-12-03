"""Apply existing input/stage analyzers to the explicitly versioned larger trace."""
import hashlib,json,pathlib,subprocess,sys
root=pathlib.Path.cwd();raw_path=pathlib.Path(sys.argv[1]).resolve();raw=json.loads(raw_path.read_text(encoding='utf8'))
trace=raw['presentationInputTrace'];assert trace['version']=='n08-presentation-fence-timeline/3' and trace['capacity']==32768
assert trace['overflow']==0 and len(trace['rows'])<=32768
out=raw_path.parent/'candidate-analysis-tools';out.mkdir(exist_ok=False)
def sha(p):
 with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
records=[]
for name in ['analyze-input-latency.py','analyze-input-tail-trace.py']:
 source=root/'scripts/engine-product'/name;code=source.read_text(encoding='utf8')
 assert code.count("len(trace['rows'])<=16384")==1 if name=='analyze-input-latency.py' else code.count('len(trace[\'rows\']) <= 16384')==1
 old="len(trace['rows'])<=16384" if name=='analyze-input-latency.py' else "len(trace['rows']) <= 16384"
 new="trace['version']=='n08-presentation-fence-timeline/3' and trace['capacity']==32768 and len(trace['rows'])<=32768"
 target=out/name;target.write_bytes(code.replace(old,new).encode());records.append(dict(source=str(source),sourceSha256=sha(source),generated=str(target),generatedSha256=sha(target),replacement=dict(before=old,after=new)))
 result=subprocess.run([sys.executable,str(target),str(raw_path)],capture_output=True,text=True,encoding='utf8');log=out/(name+'.log');log.write_bytes((result.stdout+result.stderr).encode());records[-1].update(exit=result.returncode,log=str(log),logSha256=sha(log))
 (out/'derivation.json').write_bytes((json.dumps(dict(wrapper=str(pathlib.Path(__file__).resolve()),wrapperSha256=sha(__file__),raw=str(raw_path),records=records),indent=2)+'\n').encode())
 assert result.returncode==0,result.stdout+result.stderr
print(json.dumps(dict(status='ORIGINAL_ASSERTIONS_WITH_VERSIONED_TRACE_CAPACITY',rows=len(trace['rows']),derivation=str(out/'derivation.json'))))
