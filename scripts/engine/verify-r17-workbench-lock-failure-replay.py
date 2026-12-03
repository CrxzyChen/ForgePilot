"""Independent fixed failed-prefix GUI diagnosis, never full-matrix qualification."""
import gzip,hashlib,json,sys,tempfile
from pathlib import Path
from r17_authoring_source_oracle import NAV,SCENE,digest,verify_transition
from r17_authoring_pair_source_oracle import verify_stored_transition
read=lambda p:json.loads(Path(p).read_bytes())
lines=lambda p:[json.loads(s) for s in Path(p).read_text(encoding='utf-8').splitlines()]
def sha(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def ref(p):return {'path':str(Path(p).resolve()),'sha256':sha(p)}
path=Path(sys.argv[1]).resolve();matrix=read(path);matrix_digest=sha(path)
assert matrix['status']=='COLLECTED_FAILURE_PREFIX_DIAGNOSTIC_REQUIRES_REVIEW'
assert matrix['mode']=='FAILED_PREFIX_DIAGNOSTIC' and matrix['changedInputs']==[]
assert matrix['qualification']=='NOT_RUN' and matrix['formalAdmission'] is False
for p,h in matrix['bindings'].items():assert sha(p)==h,p
for p,h in matrix['artifacts'].items():assert sha(p)==h,p
for p,s in matrix['sources'].items():assert sha(s['path'])==s['sha256']==matrix['bindings'][p]
profile=read(matrix['profile']['path']);assert ref(matrix['profile']['path'])==matrix['profile']
for k in ['failedMatrix','failedCell','diagnosticAudit','prepared']:assert ref(profile[k]['path'])==profile[k]==matrix['prerequisite'][k]
failed=read(profile['failedCell']['path']);failed_matrix=read(profile['failedMatrix']['path']);seed=Path(profile['sourceRoot'])
assert failed['status']=='FAIL' and failed_matrix['status']=='FAIL'
retained={p.relative_to(seed).as_posix():sha(p) for p in seed.rglob('*') if p.is_file()}
assert retained==matrix['retainedProject'] and len(retained)==1619
assert len(matrix['cells'])==2 and [c['captureMode'] for c in matrix['cells']]==['common','full']
reports=[];total_replies=0
for cell in matrix['cells']:
    folder=Path(cell['result']).parent;r=read(cell['result']);assert sha(cell['result'])==cell['sha256']
    assert cell['status']==r['status']=='PASS' and r['preset']=='mixed'
    assert r['projectClose']=={'ok':True,'value':None} and r['applicationExit']=={'code':0,'signal':None} and r['forcedCleanup'] is False
    assert len(r['actions'])==7 and len(r['transactions'])==len(r['undos'])==1
    assert r['initial']==failed['failureSource']==r['undos'][0]['restored']
    assert r['initial']!=failed['initial']
    source_now={p.relative_to(folder/'project').as_posix():sha(p) for p in (folder/'project').rglob('*') if p.is_file() and '.aigame' not in p.relative_to(folder/'project').parts}
    assert source_now==r['initial']
    for name in ['actions','transactions','undos']:assert lines(folder/(name+'.jsonl'))==r[name]
    assert len(lines(folder/'action-starts.jsonl'))==7
    actions=r['actions'];assert [a['spec']['kind'] for a in actions]==['propose','metadata','metadata-confirm','file','file-confirm','approve','undo']
    assert all((a['phase'],a['batch'],a['cycle'],a['ordinal'],a['slot'])==('diagnostic',0,1,88,7) for a in actions)
    previous=-1
    for a in actions:
        t=a['timing'];assert a['status']=='PASS' and t['error']=='' and t['visibility']=='visible'
        assert previous<=t['startedMs']<=t['settledMs']<=t['firstAnimationFrameMs']<=t['secondAnimationFrameMs'];previous=t['secondAnimationFrameMs']
        for g in [t['resultGeometry']]+([t['buttonGeometry']] if a['spec'].get('button') else []):
            assert g['fullyVisible'] and g['hit'];b,c=g['rect'],g['clip'];assert b['width']>0 and b['height']>0
            assert c['left']<=b['left']<b['right']<=c['right'] and c['top']<=b['top']<b['bottom']<=c['bottom']
    is_full=r['captureMode']=='full';payloads={};starts={};ends={}
    if is_full:
        journal=lines(folder/'ipc.jsonl')
        for e in journal:
            dest=starts if e['kind']=='start' else ends;assert e['id'] not in dest;dest[e['id']]=e
        assert set(starts)==set(ends) and len(starts)==r['observerClose']['calls']
        for i,e in ends.items():
            assert not e['threw'] and 0<e['bytes']<=profile['limits']['singleReplyBytes']
            blob=Path(e['blob']);assert blob.parent.resolve()==(folder/'ipc-payloads').resolve()
            with gzip.open(blob,'rb') as stream:raw=stream.read(e['bytes']+1)
            assert len(raw)==e['bytes'] and hashlib.sha256(raw).hexdigest()==e['sha256']
            payloads[i]=json.loads(raw);assert payloads[i]['ok'] is True
        for a in actions:
            for e in a['ipc']:assert e==(starts if e['kind']=='start' else ends)[e['id']]
        total_replies+=len(ends)
    else:
        assert not (folder/'ipc.jsonl').exists() and all(a['ipc']==[] for a in actions)
        assert r['observerClose']['calls']==r['observerClose']['persistedBytes']==0
    assert r['observerClose']['status']=='CLOSED'
    def payload(i):return payloads[i]
    def call(action,channel,method=None):
        selected=[e for e in action['ipc'] if e['kind']=='start' and e['channel']==channel and (method is None or e['args'][0]==method)]
        assert len(selected)==1;return selected[0],payload(selected[0]['id'])['value']
    transaction=r['transactions'][0];proposal=transaction['proposal'];scoped=actions[:-1]
    assert transaction['before']==r['initial'] and transaction['op']==failed['actions'][-1]['spec']['input']['operations'][0]
    assert scoped[0]['spec']['input']==failed['actions'][-1]['spec']['input']
    assert scoped[0]['timing']['reply']=={'ok':True,'value':proposal}
    texts_before={p:(seed/p).read_bytes().decode('utf-8') for p in [SCENE,NAV]}
    assert all(digest(v)==r['initial'][p] for p,v in texts_before.items())
    stored=Path(transaction['storedProposal']['path']);receipt=Path(transaction['transactionReceipt']['path'])
    assert stored.parent.resolve()==(folder/'project/.aigame/local/changes').resolve()
    assert stored.name==proposal['id'].replace(':','_')+'.json'
    assert receipt.parent.resolve()==(folder/'project/.aigame/local/transaction-receipts').resolve()
    assert ref(stored)==transaction['storedProposal'] and ref(receipt)==transaction['transactionReceipt']
    texts=verify_stored_transition(transaction,'mixed',texts_before,read(stored),read(receipt))
    if is_full:
        _, actual = call(scoped[0], 'studio:changeset:propose')
        assert actual == proposal
        request, approved = call(scoped[1], 'studio:changeset:request-approval')
        assert request['args'][0] == proposal['id'] and approved['status'] == 'approved'
        pages = [v for v in scoped[1]['ipc'] if v['kind'] == 'start' and v['channel'] == 'studio:changeset:review-action' and v['args'][0] == 'page']
        acknowledgements = [v for v in scoped[1]['ipc'] if v['kind'] == 'start' and v['channel'] == 'studio:changeset:review-action' and v['args'][0] == 'acknowledgePage']
        assert pages and len(pages) == len(acknowledgements)
        fragments = []
        for index, (page_call, ack_call) in enumerate(zip(pages, acknowledgements, strict=True)):
            page, ack = payload(page_call['id'])['value'], payload(ack_call['id'])['value']
            assert page['index'] == index and page['pageCount'] == len(pages)
            assert hashlib.sha256(page['jsonFragment'].encode()).hexdigest() == page['fragmentHash']
            assert ack_call['args'][1] == {k: page[k] for k in ['session', 'index', 'nonce', 'fragmentHash']}
            assert ack == {'acknowledged': index, 'approvalGranted': False}
            fragments.append(page['jsonFragment'])
        assert json.loads(''.join(fragments)) == proposal
        assert hashlib.sha256(''.join(fragments).encode()).hexdigest() == page['snapshotHash']
        for index, file in enumerate(proposal['files']):
            assert transaction['before'].get(file['path']) == file['beforeHash'] and transaction['after'].get(file['path']) == file['afterHash']
            _, delivered = call(scoped[3 + index * 2], 'studio:changeset:review-action', 'readFile')
            assert verify_transition(transaction, r['preset'], texts_before, delivered) == texts
            confirmed, confirmed_value = call(scoped[4 + index * 2], 'studio:changeset:review-action', 'confirmFile')
            assert delivered['path'] == file['path'] and confirmed['args'][1] == {k: delivered[k] for k in ['session', 'path', 'nonce']}
            assert confirmed_value == {'path': file['path'], 'confirmed': True, 'approvalGranted': False}
        _, complete = call(scoped[-1], 'studio:changeset:review-action', 'complete')
        approved_call, approved = call(scoped[-1], 'studio:changeset:review-action', 'approve')
        _, applied = call(scoped[-1], 'studio:changeset:apply')
        assert complete['approvalGranted'] is False and complete['fileConfirmations'] == len(proposal['files']) and complete['deliveredPages'] == len(pages)
        assert approved_call['args'][1]['receipt'] == complete['receipt']
        assert approved['status'] == 'approved' and applied['status'] == 'applied'
        assert approved['proposalHash'] == applied['proposalHash'] == proposal['proposalHash']
    for kind in ['changeset.propose','changeset.approve','changeset.apply']:
        events=[e for e in transaction['events'] if e['action']==kind and e['status']=='ok' and e['proposalHash']==proposal['proposalHash']]
        assert len(events)==1
        if kind=='changeset.apply':assert events[0]['approvalAuthority']['kind']=='human'
    received=[e for e in lines(folder/'renderer-delivery.jsonl') if e['kind']=='end'];assert len(received)==r['deliveryAfter']['sequence']==1
    a=actions[-1];t=a['timing'];wire=json.loads(received[0]['replyJson']);assert wire['ok']
    reply=call(a,'studio:workspace:execute','history.undo')[1] if is_full else wire['value'];assert reply==wire['value'] and reply['changed']
    receipt={k:v for k,v in received[0].items() if k not in ['senderId','receivedInMainMs','kind','replyJson']}
    assert t['beforeDelivery']['sequence']==0 and t['receipt']==receipt and receipt['sequence']==1
    assert t['rendererTimeOrigin']==receipt['timeOrigin'] and t['startedMs']<=receipt['startedMs']<=receipt['receivedMs']<=t['settledMs']
    assert t['consoleAfter'].splitlines()[-1]=='[change] '+reply['message']
    assert t['endpoint']=='ACTUAL_REPLY_AND_VISIBLE_CONFIRMATION_NOT_NEW_DOM_MUTATION'
    assert t['consoleTextChanged']==(t['consoleBefore']!=t['consoleAfter'])
    stored_all=list((folder/'project/.aigame/local/changes').glob('*.json'));assert len(stored_all)==776
    for p,h in retained.items():
        if p.startswith('.aigame/local/changes/') or p.startswith('.aigame/local/transaction-receipts/'):assert sha(folder/'project'/p)==h
    reports.append({'cell':r['id'],'captureMode':r['captureMode'],'actions':7,'forward':1,'undos':1,'retainedChanges':776,'completeReplies':len(ends),'restoredToFailedPrefix':True,'restoredToOriginalInitial':False,'normalExit':True,'screenshot':ref(folder/'diagnostic-undo.png'),'visualReview':'Assistant inspected mixed project overview,776retained change cards, ordinary undo console and clean worktree UI; actual source restoration is checked by hashes above.'})
assert sha(path)==matrix_digest
out=Path(tempfile.mkdtemp(prefix='verified-',dir=path.parent.parent))
report={'identity':'r17-workbench-lock-failure-replay-verification/1','status':'SCOPED_FAILED_PREFIX_REPLAY_VERIFIED','matrix':ref(path),'verifier':ref(__file__),'sourceOracles':[ref(Path(__file__).with_name(n)) for n in ['r17_authoring_source_oracle.py','r17_authoring_pair_source_oracle.py']],'coverage':{'cells':2,'actions':14,'forward':2,'verifiedUndos':2,'completeReplies':total_replies,'requiredSkips':0},'cells':reports,'conclusion':'Exact failed operation succeeds in two fresh process/path clones with775existing change records. The original failure is not reproduced; no root-cause or repair claim. Original15not-yet-undone operations remain part of the restored starting state.','qualification':'NOT_RUN','formalAdmission':False}
(out/'verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8');print(json.dumps({'report':ref(out/'verification.json'),'coverage':report['coverage']},ensure_ascii=False))
