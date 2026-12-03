"""Exact Chromium main-frame/surface chain; no nearest-time content guesses."""
from collections import defaultdict, Counter
import json

def require(value,code):
    if not value:raise ValueError(code)

def inside(scope,event):
    # Serialized times are integer microseconds. Stay strictly inside the
    # enclosing same-thread function scope, never extend a timestamp tolerance.
    return (scope['pid']==event['pid'] and scope['tid']==event['tid']
            and scope['ts']<event['ts'] and event['ts']+event.get('dur',0)<=scope['ts']+scope['dur'])

def analyze(trace,raw):
    events=trace['traceEvents'];require(raw['traceComplete']['dataLossOccurred'] is False,'TRACE_DATA_LOSS')
    require(trace['metadata']['product-version']=='152.0.7977.65-64-devel','UNREVIEWED_CHROMIUM_VERSION')
    named=defaultdict(list);steps=defaultdict(list);surfaces=defaultdict(list);aggregations=defaultdict(list)
    for i,e in enumerate(events):
        named[e['name']].append(i)
        if e.get('ph') not in ('X','I'):continue
        a=e.get('args',{})
        if m:=a.get('main_frame_pipeline'):
            require(type(m['main_frame_id']) is int,'INEXACT_MAIN_FRAME_ID')
            steps[(e['pid'],m['main_frame_id'],m['step'])].append(i)
        if g:=a.get('chrome_graphics_pipeline'):
            if 'surface_frame_trace_id' in g:
                require(type(g['surface_frame_trace_id']) is int,'INEXACT_SURFACE_ID')
                surfaces[(g['surface_frame_trace_id'],g['step'])].append(i)
            if g['step']=='STEP_SURFACE_AGGREGATION':
                require(type(g['display_trace_id']) is int,'INEXACT_DISPLAY_ID')
                for s in g['aggregated_surface_frame_trace_ids']:aggregations[(s,g['display_trace_id'])].append(i)
    bracket={}
    for n in ['r18-compositor-start','r18-compositor-end']:
        require(len(named[n])==1,'BRACKET_MARK_COUNT');bracket[n]=events[named[n][0]]
    first,last=bracket.values();require(first['pid']==last['pid'] and first['tid']==last['tid'] and first['ts']<last['ts'],'BRACKET_IDENTITY')
    pid,tid=first['pid'],first['tid'];lo,hi=first['ts'],last['ts']
    frames={r['drawId']:r for r in raw['draws']['frames']};require(len(frames)==len(raw['draws']['frames']),'DUPLICATE_DRAW_ID')
    marks=defaultdict(dict)
    for name,indices in named.items():
        if name.startswith(('r18-draw-start:','r18-draw-end:')):
            require(len(indices)==1,'DUPLICATE_DRAW_MARK');phase,draw_id=name.split(':',1)
            require(draw_id in frames,'FOREIGN_DRAW_MARK');e=events[indices[0]]
            require((e['pid'],e['tid'])==(pid,tid),'DRAW_MARK_OWNER')
            marks[draw_id][phase]=indices[0]
    active={};reporters=[];unmatched=[]
    for i,e in sorted(enumerate(events),key=lambda x:(x[1].get('ts',-1),x[0])):
        if e['name']!='PipelineReporter' or e['ph'] not in ('b','e'):continue
        key=(e['pid'],e.get('scope'),json.dumps(e.get('id2',e.get('id')),sort_keys=True))
        if e['ph']=='b':
            require(key not in active,'REPORTER_TRACK_COLLISION');active[key]=i
        elif key not in active:unmatched.append(i)
        else:
            b=active.pop(key);f=events[b]['args']['frame_reporter']
            reporters.append(dict(begin=b,end=i,reporter=f,pid=e['pid']))
    unmatched.extend(active.values())
    require(not any(events[i]['pid']==pid and lo<=events[i]['ts']<=hi for i in unmatched),'UNPAIRED_MEASURED_REPORTER')
    report_by_surface=defaultdict(list);report_by_display=defaultdict(list)
    for r in reporters:
        if r['pid']==pid:
            report_by_surface[r['reporter'].get('surface_frame_trace_id')].append(r)
            report_by_display[r['reporter'].get('display_trace_id')].append(r)
    begins=[i for i in named['ProxyMain::BeginMainFrame'] if events[i]['ph']=='X' and events[i]['pid']==pid and events[i]['tid']==tid]
    rows=[]
    for draw_id,pair in marks.items():
        row=dict(draw=frames[draw_id],marks=pair,links=[]);rows.append(row)
        if set(pair)!={'r18-draw-start','r18-draw-end'}:row['status']='TRACE_BOUNDARY_INCOMPLETE_MARK';continue
        start,end=(events[pair[n]] for n in ['r18-draw-start','r18-draw-end'])
        require(start['ts']<end['ts'],'DRAW_MARK_ORDER')
        if not lo<=start['ts']<end['ts']<=hi:row['status']='TRACE_BOUNDARY_DRAW';continue
        enclosing=[i for i in begins if inside(events[i],start) and inside(events[i],end)]
        require(len(enclosing)<=1,'AMBIGUOUS_MAIN_SCOPE')
        if not enclosing:row['status']='OUTSIDE_BEGIN_MAIN_FRAME';continue
        bi=enclosing[0];m=events[bi]['args']['main_frame_pipeline']['main_frame_id'];row.update(mainBegin=bi,mainFrameId=m)
        chain={s:steps[(pid,m,s)] for s in ['COMMIT_ON_MAIN','COMMIT_ON_IMPL','ACTIVATE']};row['mainChain']=chain
        require(all(len(v)<=1 for v in chain.values()),'AMBIGUOUS_MAIN_CHAIN')
        if not all(chain.values()):row['status']='INCOMPLETE_MAIN_CHAIN';continue
        draws=steps[(pid,m,'DRAW')]
        if not draws:row['status']='MAIN_FRAME_NOT_DRAWN';continue
        for di in draws:
            scope=events[di]
            generate=[i for i in named['Graphics.Pipeline'] if events[i].get('ph')=='X' and events[i]['args'].get('chrome_graphics_pipeline',{}).get('step')=='STEP_GENERATE_COMPOSITOR_FRAME' and inside(scope,events[i])]
            require(len(generate)<=1,'GENERATE_SCOPE_AMBIGUOUS')
            if not generate:
                row['links'].append(dict(mainDraw=di,status='NO_STRICT_GENERATE_SCOPE',reporters=[]));continue
            si=events[generate[0]]['args']['chrome_graphics_pipeline']['surface_frame_trace_id']
            submit=[i for i in surfaces[(si,'STEP_SUBMIT_COMPOSITOR_FRAME')] if inside(scope,events[i])]
            require(len(submit)<=1,'SUBMIT_SCOPE_AMBIGUOUS')
            if not submit:
                row['links'].append(dict(mainDraw=di,generate=generate[0],status='NO_STRICT_SUBMIT_SCOPE',reporters=[]));continue
            candidates=report_by_surface[si];links=[]
            for report in candidates:
                f=report['reporter'];aggregation=aggregations.get((si,f.get('display_trace_id')),[])
                # Forked reporters can carry the original BeginFrame surface
                # while their display aggregated older content. Preserve these
                # candidates; only explicit aggregation establishes this join.
                links.append(dict(**report,aggregation=aggregation,
                                  association='EXACT_SURFACE_DISPLAY_AGGREGATION' if aggregation else 'UNPROVEN_SURFACE_DISPLAY'))
            displays=[]
            for (surface,display),ais in aggregations.items():
                if surface!=si or not ais:continue
                presented=[r for r in report_by_display[display] if r['reporter']['state'] in ('STATE_PRESENTED_ALL','STATE_PRESENTED_PARTIAL')]
                times={events[r['end']]['ts'] for r in presented}
                require(len(times)<=1,'CONFLICTING_DISPLAY_FEEDBACK')
                displays.append(dict(displayTraceId=display,aggregation=ais,reporters=presented,
                    reportedPresentationUs=next(iter(times)) if times else None,
                    status='EXACT_AGGREGATED_DISPLAY_FEEDBACK' if times else 'DISPLAY_FEEDBACK_NOT_CAPTURED'))
            row['links'].append(dict(mainDraw=di,generate=generate[0],submit=submit[0],surfaceFrameTraceId=si,reporters=links,displays=displays,status='EXACT_MAIN_FRAME_SURFACE_CHAIN'))
        row['status']='EXACT_MAIN_FRAME_SURFACE_CHAIN' if all(l['status']=='EXACT_MAIN_FRAME_SURFACE_CHAIN' for l in row['links']) else 'INCOMPLETE_STRICT_SURFACE_CHAIN'
    counter=Counter(r['status'] for r in rows)
    states=Counter(r['reporter']['state'] for r in reporters if r['pid']==pid and lo<=events[r['begin']]['ts'] and events[r['end']]['ts']<=hi)
    feedback=sum(any(d['status']=='EXACT_AGGREGATED_DISPLAY_FEEDBACK' for l in r['links'] for d in l.get('displays',[])) for r in rows)
    return dict(identity='r18-draw-compositor-bridge/1',status='EXACT_SCHEDULING_ASSOCIATION_NOT_PIXEL_OR_PHYSICAL_QUALIFICATION',
        rendererPid=pid,rendererTid=tid,bracketUs=[lo,hi],summary=dict(markedDraws=len(rows),statuses=dict(counter),drawsWithReportedDisplayFeedback=feedback,completePipelineStates=dict(states)),
        draws=rows,unmatchedReporterEvents=unmatched,allRendererReporterPairs=[r for r in reporters if r['pid']==pid],
        unmarkedDrawIds=[k for k in frames if k not in marks],qualification='NOT_RUN',formalAdmission=False)
