"""Diagnostic adapter: original untraced workload, one explicit post-workload dump.

The ordinary auditor deliberately rejects any Tracing.start source. Preserve
that check and its failed run; this separate contract admits only this runner's
sequential tracing tail, after all six original process/heap observations.
"""
from pathlib import Path
import sys

original=Path('scripts/engine/check-r16-current-lifecycle-evidence.py')
source=original.read_text(encoding='utf8')
old="    for name in ['HeapProfiler.collectGarbage','HeapProfiler.takeHeapSnapshot','Memory.prepareForLeakDetection','Memory.getDOMCountersForLeakDetection','Memory.forciblyPurgeJavaScriptMemory','Memory.simulatePressureNotification','Tracing.start','HeapProfiler.startSampling']:\n        assert name not in probe"
new="""    for name in ['HeapProfiler.collectGarbage','HeapProfiler.takeHeapSnapshot','Memory.prepareForLeakDetection','Memory.getDOMCountersForLeakDetection','Memory.forciblyPurgeJavaScriptMemory','Memory.simulatePressureNotification','HeapProfiler.startSampling']:
        assert name not in probe
    marker='// The original six RSS samples are complete before starting native tracing.'
    assert probe.count(marker)==1 and probe.count('Tracing.start')==1
    before,tail=probe.split(marker)
    assert before.rstrip().endswith('}') and "for(let cycle=0;cycle<6;cycle++){" in before
    assert "write('cycles',cycles);console.log" in before
    assert 'Tracing.start' not in before
    assert tail.index("await command('Tracing.start'") < tail.index("await command('Tracing.requestMemoryDump'")
    assert "deterministic:false,levelOfDetail:'detailed'" in tail
    assert tail.index("await command('Tracing.end'") < tail.index("cases.push({id:")
    dump=read(root/'post-workload-dump.json')
    assert dump['afterCycles']==len(cycles)==6 and dump['forcedGc'] is False and dump['dump']['success']
    policy=read(root/'requested-policy.json')
    assert policy['mode'] in ['default','4'] and policy['jsFlags']==('--max-semi-space-size=4' if policy['mode']=='4' else '')
    inputs.extend([root/'post-workload-dump.json',root/'requested-policy.json'])"""
assert source.count(old)==1
source=source.replace(old,new)
source=source.replace("inputs=[Path(__file__),gate_path]", "inputs=[Path(__file__),Path('scripts/engine/check-r16-current-lifecycle-evidence.py'),Path('docs/testing/R16-STUDIO-NURSERY-POLICY.json'),gate_path]")
source=source.replace("r16-current-lifecycle-evidence", "r16-nursery-lifecycle-evidence")
source=source.replace("check('precise-unforced-heap-dom-boundaries-and-process-attribution'", "check('precise-unforced-workload-counters-and-separate-post-workload-trace'")
source=source.replace("Six diagnostic cycles and precise unforced heap/DOM state.", "Six diagnostic cycles with unchanged workload counters; one native trace starts only after all six original RSS samples. Isolated startup flags are not product policy.")
exec(compile(source,str(original),'exec'),{'__name__':'__main__','__file__':__file__,'sys':sys})
