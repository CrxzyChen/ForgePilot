"""Resolve compositor surfaces by exact first-draw BeginFrame identity."""
from collections import defaultdict,Counter
from r18_draw_compositor_bridge import inside,require

def integer(value):return type(value) is int and value>=0

def associate(trace,prior):
    require(trace['metadata']['product-version']=='152.0.7977.65-64-devel','UNREVIEWED_CHROMIUM_VERSION')
    es=trace['traceEvents'];pid=prior['rendererPid'];named=defaultdict(list);origins=defaultdict(list);graphics=defaultdict(list);aggregations=defaultdict(list);by_display=defaultdict(list)
    for i,e in enumerate(es):
        named[e['name']].append(i);a=e.get('args',{})
        if e['name']=='PipelineReporter' and e['ph']=='b' and e['pid']==pid:
            f=a['frame_reporter'];keys=['frame_source','frame_sequence','layer_tree_host_id','surface_frame_trace_id']
            require(all(integer(f.get(k)) for k in keys),'INEXACT_REPORTER_ID')
            origins[tuple(f[k] for k in keys[:3])].append(i)
        if e.get('ph') not in ('X','I'):continue
        g=a.get('chrome_graphics_pipeline')
        if not g:continue
        if 'surface_frame_trace_id' in g:
            require(integer(g['surface_frame_trace_id']),'INEXACT_SURFACE_ID')
            graphics[(e['pid'],e['tid'],g['surface_frame_trace_id'],g['step'])].append(i)
        if g['step']=='STEP_SURFACE_AGGREGATION':
            require(integer(g.get('display_trace_id')) and all(integer(s) for s in g['aggregated_surface_frame_trace_ids']),'INEXACT_AGGREGATION_ID')
            for s in g['aggregated_surface_frame_trace_ids']:aggregations[s].append(i)
    for r in prior['allRendererReporterPairs']:
        f=es[r['begin']]['args']['frame_reporter'];require(f==r['reporter'],'PRIOR_REPORTER_CHANGED')
        if f['state'] in ('STATE_PRESENTED_ALL','STATE_PRESENTED_PARTIAL'):
            require(integer(f.get('display_trace_id')),'INEXACT_FEEDBACK_ID');by_display[f['display_trace_id']].append(r)
    rows=[]
    for original in prior['draws']:
        row=dict(drawId=original['draw']['drawId'],priorStatus=original['status'],links=[]);rows.append(row)
        if 'mainBegin' not in original:row['status']='NO_VALIDATED_MAIN_LIFECYCLE';continue
        begin=es[original['mainBegin']];mid=original['mainFrameId'];require(begin['args']['main_frame_pipeline']['main_frame_id']==mid,'PRIOR_MAIN_ID_CHANGED')
        anchor=[i for i in named['BeginMainThreadFrame'] if inside(begin,es[i])]
        require(len(anchor)<=1,'AMBIGUOUS_MAIN_LAYER_ANCHOR')
        if not anchor:row['status']='MISSING_MAIN_LAYER_ANCHOR';continue
        a=es[anchor[0]]['args'];tree,source_frame=a['layerTreeId'],a['data']['frameId'];require(integer(tree) and integer(source_frame),'INEXACT_LAYER_ANCHOR')
        activation=original['mainChain']['ACTIVATE'];require(len(activation)==1,'ACTIVATION_IDENTITY_MISSING')
        active=es[activation[0]];require(active['args']['main_frame_pipeline']['main_frame_id']==mid,'PRIOR_ACTIVATION_CHANGED')
        activated=[i for i in named['ActivateLayerTree'] if inside(active,es[i]) and es[i]['args']==dict(frameId=source_frame,layerTreeId=tree)]
        require(len(activated)<=1,'AMBIGUOUS_ACTIVE_LAYER_ANCHOR')
        if not activated:row['status']='MISSING_MATCHING_ACTIVE_LAYER';continue
        row.update(mainFrameId=mid,layerTreeId=tree,sourceFrameNumber=source_frame,mainAnchor=anchor[0],activeAnchor=activated[0])
        for old_link in original['links']:
            di=old_link['mainDraw'];draw=es[di];m=draw['args']['main_frame_pipeline']
            require(draw['pid']==pid and m['main_frame_id']==mid and m['step']=='DRAW','FOREIGN_MAIN_DRAW')
            link=dict(mainDraw=di);row['links'].append(link)
            first=m.get('last_begin_frame_id_during_first_draw')
            if first is None:link['status']='NON_FIRST_REDRAW_NO_EXPLICIT_BEGIN_ID';continue
            source,sequence=first['source_id'],first['sequence_number'];require(integer(source) and integer(sequence),'INEXACT_FIRST_DRAW_ID')
            oi=origins[(source,sequence,tree)];surfaces={es[i]['args']['frame_reporter']['surface_frame_trace_id'] for i in oi}
            require(len(surfaces)<=1,'AMBIGUOUS_BEGIN_FRAME_SURFACE')
            if not surfaces:link['status']='MISSING_BEGIN_FRAME_ORIGIN';continue
            surface=next(iter(surfaces))
            frame_draws=[i for i in named['DrawFrame'] if es[i]['pid']==pid and es[i]['tid']==draw['tid'] and es[i]['args']==dict(frameSeqId=sequence,layerTreeId=tree)]
            require(len(frame_draws)<=1,'AMBIGUOUS_DRAW_FRAME_ID')
            generate=graphics[(pid,draw['tid'],surface,'STEP_GENERATE_COMPOSITOR_FRAME')];submit=graphics[(pid,draw['tid'],surface,'STEP_SUBMIT_COMPOSITOR_FRAME')]
            require(len(generate)<=1 and len(submit)<=1,'AMBIGUOUS_SURFACE_STEP')
            if not frame_draws or not generate or not submit:link['status']='MISSING_EXACT_SURFACE_STEP';continue
            displays=[]
            for ai in aggregations[surface]:
                display=es[ai]['args']['chrome_graphics_pipeline']['display_trace_id'];feedback=by_display[display];times={es[f['end']]['ts'] for f in feedback}
                require(len(times)<=1,'CONFLICTING_DISPLAY_FEEDBACK')
                displays.append(dict(displayTraceId=display,aggregation=ai,feedback=feedback,reportedPresentationUs=next(iter(times)) if times else None))
            link.update(status='EXACT_FIRST_DRAW_SURFACE_IDENTITY',beginFrameSource=source,beginFrameSequence=sequence,originReporters=oi,
                surfaceFrameTraceId=surface,drawFrame=frame_draws[0],generate=generate[0],submit=submit[0],displays=displays)
        row['status']='EXACT_FIRST_DRAW_SURFACE_IDENTITY' if row['links'] and all(l['status']=='EXACT_FIRST_DRAW_SURFACE_IDENTITY' for l in row['links']) else 'INCOMPLETE_IDENTITY_CHAIN'
    feedback=sum(any(d['reportedPresentationUs'] is not None for l in r['links'] for d in l.get('displays',[])) for r in rows)
    return dict(identity='r18-draw-compositor-identity/2',status='EXACT_SCHEDULING_IDENTITY_NOT_CONTENT_QUALIFICATION',draws=rows,
        summary=dict(draws=len(rows),statuses=dict(Counter(r['status'] for r in rows)),withReportedDisplayFeedback=feedback),qualification='NOT_RUN',formalAdmission=False)
