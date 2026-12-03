import { changeSetCapacity } from '../../contracts/changeset-capacity.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import type { WorkbenchReviewFile, WorkbenchReviewRequest } from '../contracts.ts';
import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import type { CommandResult } from '../../contracts/commands/result.ts';
import type { DiffReviewPreferences } from '../../workspace/workspace-types.ts';
import { validateChangeSetFileReview } from './changeset-file-review.ts';
import { validateChangeSetResourceReview } from './changeset-resource-review.ts';
import { ChangeSetResourceReview } from './ChangeSetResourceReview.tsx';
import { DiffEditor } from './SourceEditor.tsx';
import { PagedChangeText } from './PagedChangeText.tsx';
import './complete-change-review.css';

const api = () => window.aiGameStudio.workspace.changeSets.review;
const unwrap = <T,>(result: CommandResult<T>): T => { if (!result.ok) throw Error(result.error.message); return result.value; };
async function sha(value: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), byte => byte.toString(16).padStart(2, '0')).join('');
}
const preferences: DiffReviewPreferences = { viewMode: 'auto', ignoreTrimWhitespace: false, wordWrap: false, hideUnchangedRegions: false, contextLineCount: 3 };

/** The common entry is mounted even when a specialized authoring dialog is open. */
export function CompleteChangeReview() {
  const [request, setRequest] = useState<WorkbenchReviewRequest | null>(null);
  const current = useRef<WorkbenchReviewRequest | null>(null);
  useEffect(() => {
    const unsubscribe = window.aiGameStudio.workspace.changeSets.onReviewRequested(value => { current.current = value; setRequest(value); });
    return () => { unsubscribe(); if (current.current) void api().cancel({ session: current.current.session }); };
  }, []);
  return request ? <ReviewDialog key={request.session} request={request} /> : null;
}

function ReviewDialog({ request }: { request: WorkbenchReviewRequest }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [change, setChange] = useState<StudioChangeSet | null>(null);
  const [metadata, setMetadata] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [metadataConfirmed, setMetadataConfirmed] = useState(false);
  const [confirmed, setConfirmed] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const [file, setFile] = useState<{ evidence: WorkbenchReviewFile; text?: {before: string; after: string} } | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [viewPreferences, setViewPreferences] = useState(preferences);
  const markTextReady = useCallback(() => setReady(true), []);
  const active = useRef(true);
  const closing = useRef(false);
  useEffect(() => {
    active.current = true;
    const element = dialog.current!, previous = document.activeElement;
    element.showModal(); element.querySelector<HTMLButtonElement>('button')?.focus();
    return () => { active.current = false; element.close(); if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, []);
  const close = async () => {
    if (closing.current) return;
    closing.current = true;
    try { unwrap(await api().cancel({session: request.session})); }
    catch (reason) { if (active.current) { setError(String(reason)); closing.current = false; } }
  };
  useEffect(() => {
    let canceled = false;
    void (async () => {
      try {
        const parts: string[] = [];
        let length = 0;
        for (let index = 0; index < request.pageCount; index++) {
          if (canceled) return;
          const page = unwrap(await api().page({ session: request.session, index }));
          if (canceled) return;
          if (page.session !== request.session || page.snapshotHash !== request.snapshotHash || page.proposalHash !== request.proposalHash || page.baseFingerprint !== request.baseFingerprint || page.id !== request.id || page.index !== index || page.offset !== length || page.pageCount !== request.pageCount || page.fragmentHash !== await sha(page.jsonFragment))
            throw Error('提案页不完整或版本不一致，请重新发起审阅。');
          parts.push(page.jsonFragment); length += page.jsonFragment.length;
          if (canceled) return;
          unwrap(await api().acknowledgePage({session: request.session, index, nonce: page.nonce, fragmentHash: page.fragmentHash}));
        }
        const snapshot = parts.join('');
        if (snapshot.length !== request.utf16Units || new TextEncoder().encode(snapshot).length !== request.utf8Bytes || await sha(snapshot) !== request.snapshotHash)
          throw Error('完整提案内容校验失败。');
        const value = JSON.parse(snapshot) as StudioChangeSet;
        // Host admission selects source capacity plus up to 512 verified resource
        // files. This is only the display envelope, never source classification.
        if (value.id !== request.id || value.proposalHash !== request.proposalHash || value.baseFingerprint !== request.baseFingerprint || value.reviewProtocol !== 'changeset-review/2' || value.status !== 'awaitingApproval' || !Array.isArray(value.files) || value.files.length > changeSetCapacity(value.capacity).files + 512 || new Set(value.files.map(f=>f.path)).size !== value.files.length)
          throw Error('完整提案身份或文件集合无效。');
        if (!canceled) { setChange(value); setMetadata(JSON.stringify(value, null, 2)); }
      } catch (reason) { if (!canceled) setError(String(reason)); }
    })();
    return () => { canceled = true; };
  }, [request]);
  useEffect(() => {
    if (!change || selected === null) return;
    const path = selected, controller = new AbortController(), requestId = crypto.randomUUID();
    void (async () => {
      try {
        const evidence = unwrap(await api().readFile({session: request.session, path}, requestId));
        controller.signal.throwIfAborted();
        if (evidence.session !== request.session || evidence.path !== path || !/^[a-f0-9]{64}$/u.test(evidence.nonce)) throw Error('文件交付不属于此审阅。');
        if (evidence.kind === 'text') {
          const text = await validateChangeSetFileReview(change, path, evidence.value, controller.signal);
          controller.signal.throwIfAborted(); setFile({evidence, text});
        } else {
          await validateChangeSetResourceReview(change, path, evidence.value, controller.signal);
          if (evidence.value.mime === 'model/gltf-binary') {
            const model = evidence.model;
            if (!model || model.id !== change.id || model.proposalHash !== change.proposalHash || model.path !== path) throw Error('模型形状未完整取得。');
            for (const side of ['before','after'] as const) {
              const source=evidence.value[side], geometry=model[side];
              if (source.fileHash !== geometry.fileHash || (source.bytes === null) !== (geometry.model === null) || (geometry.model && (source.inspection?.kind !== 'static-glb' || source.inspection.parts !== geometry.model.draw.geometry.meshes.length || source.inspection.triangles !== geometry.model.draw.geometry.triangleCount))) throw Error('模型形状与资源提案不一致。');
            }
          }
          controller.signal.throwIfAborted(); setFile({evidence});
        }
      } catch (reason) { if (!controller.signal.aborted) setError(String(reason)); }
    })();
    return () => { controller.abort(); void window.aiGameStudio.workspace.cancelModelImportPreview(requestId); };
  }, [change, selected, request.session, attempt]);
  const confirm = async () => {
    if (!ready || pending || error) return;
    if (selected === null) { setMetadataConfirmed(true); return; }
    if (!file || file.evidence.path !== selected) return;
    setPending(true);
    try {
      unwrap(await api().confirmFile({session: request.session, path: selected, nonce: file.evidence.nonce}));
      if (active.current) setConfirmed(previous => [...new Set([...previous, selected])]);
    } catch (reason) { if (active.current) setError(String(reason)); }
    finally { if (active.current) setPending(false); }
  };
  const approve = async () => {
    if (!change || pending || !metadataConfirmed || confirmed.length !== change.files.length || error) return;
    setPending(true);
    try {
      const proof=unwrap(await api().complete({session: request.session,snapshotHash:request.snapshotHash}));
      unwrap(await api().approve({session:request.session,snapshotHash:request.snapshotHash,receipt:proof.receipt}));
    } catch (reason) { if (active.current) setError(String(reason)); }
    finally { if (active.current) setPending(false); }
  };
  const select = (path: string | null, retry = false) => {
    if (path === selected && !retry) return;
    setSelected(path); setReady(false); setFile(null); setError('');
    if (path !== null) setConfirmed(previous => previous.filter(item => item !== path));
    if (retry) setAttempt(value => value + 1);
  };
  const reviewed = selected === null ? metadataConfirmed : confirmed.includes(selected);
  return <dialog ref={dialog} className="studio-text-dialog complete-change-review" aria-labelledby="complete-review-title" onCancel={event=>{event.preventDefault();if(!pending)void close();}}>
    <header><div><strong id="complete-review-title">审阅并批准完整变更</strong><small>{change?.summary ?? '正在校验提案…'}</small></div><button aria-label="取消完整审阅" disabled={pending} onClick={()=>void close()}><X /></button></header>
    <div className="complete-review-body">
      <nav aria-label="完整变更内容"><button aria-current={selected===null?'page':undefined} onClick={()=>select(null)}>{metadataConfirmed?<Check/>:null}完整提案</button>
        {change?.files.map(item=><button key={item.path} title={item.path} aria-current={selected===item.path?'page':undefined} onClick={()=>select(item.path)}>{confirmed.includes(item.path)?<Check/>:null}<span>{item.path}</span></button>)}
      </nav>
      <div className="complete-review-content">
        {selected===null && change ? <DiffEditor key="metadata" path="proposal.json" before="" after={metadata} source="changeset" originalLabel="" modifiedLabel="完整提案" preferences={viewPreferences} onPreferencesChange={setViewPreferences} onReady={markTextReady}/> : file?.evidence.path===selected ? file.evidence.kind==='text' ? Math.max(file.text!.before.length, file.text!.after.length) > 1024 * 1024 ? <PagedChangeText key={file.evidence.nonce} before={file.text!.before} after={file.text!.after} onReady={setReady}/> : <DiffEditor key={file.evidence.nonce} path={selected!} before={file.text!.before} after={file.text!.after} source="changeset" originalLabel="变更前" modifiedLabel="变更后" preferences={viewPreferences} onPreferencesChange={setViewPreferences} onReady={markTextReady}/> : <ChangeSetResourceReview key={file.evidence.nonce} review={file.evidence.value} preparedModel={file.evidence.model} onReady={setReady}/> : <p className="complete-review-loading">正在读取完整内容…</p>}
      </div>
    </div>
    {error && <p className="change-review-error" role="alert">{error}{selected!==null&&<button disabled={pending} onClick={()=>select(selected,true)}>重新读取文件</button>}</p>}
    <footer><span>{confirmed.length} / {change?.files.length ?? 0} 个文件已确认 · 图片需显示，音频需试听，模型需显示形状</span><button data-review-action="confirm" disabled={!ready||pending||reviewed||Boolean(error)} onClick={()=>void confirm()}>{reviewed?'已确认':selected===null?'确认完整提案':'确认此文件内容'}</button><button data-review-action="approve" disabled={!change||pending||!metadataConfirmed||confirmed.length!==change.files.length||Boolean(error)} onClick={()=>void approve()}>{pending?'正在处理…':'批准完整变更'}</button></footer>
  </dialog>;
}
