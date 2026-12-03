"""Prepare addressed actual two-device collection; never activate hardware here."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
CONTRACT = ROOT / 'docs/testing/R16-TWO-DEVICE-STUDIO-JOURNEY-V3.json'


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def main():
    contract = json.loads(CONTRACT.read_text(encoding='utf8'))
    source = ROOT / contract['baseHelper']
    assert sha(source) == contract['baseHelperSha256']
    old = source.read_text(encoding='utf8')
    patches = []
    def edit(original, replacement):
        nonlocal old
        assert old.count(original) == 1, original
        old = old.replace(original, replacement)
        patches.append(dict(original=original, replacement=replacement))
    edit('r16-current-scheduled-web-device', 'r16-two-device-studio')
    edit('const realStarts=[],cohortIds=new WeakMap();', 'const realStarts=[],realContexts=[],cohortIds=new WeakMap();')
    edit(' const context=new AudioContext(),create=context.createBufferSource.bind(context);', ' const context=new AudioContext(),create=context.createBufferSource.bind(context);realContexts.push(context);')
    edit("const diagnostics=[],starts=[],contexts=[];", "const diagnostics=[],starts=[],contexts=[];let observedInventory;")
    edit("assert(realStarts.length<96,'scheduled source trace overflow');", "assert(realStarts.length<160,'scheduled source trace overflow');")
    edit("const record={retired:false,starts:0};contexts.push(record);", "assert(contexts.every(c=>c.retired),'old endpoint must retire before new context');const record={retired:false,starts:0,endpoint};contexts.push(record);")
    anchor="const selected=inventory.devices.find(d=>d.isDefault&&d.available);assert(selected,'no concrete default endpoint available');"
    edit(anchor, """observedInventory=inventory;
if(${JSON.stringify(process.argv.includes('--inventory-only'))}){window.result={status:'PASS',inventory,actualWebAudioInventory:true,physicalJourney:'NOT_RUN',endpointCount:inventory.devices.filter(d=>d.available).length,contextsCreated:realContexts.length,starts:realStarts.length,decodes:output.work.decodes,publicProject:false};return;}
""" + anchor + """
const second=inventory.devices.find(d=>d.available&&d.id!==selected.id);
assert(second,'DEVICE_TWO_REQUIRED');
const realDevices=await navigator.mediaDevices.enumerateDevices();
const concrete=realDevices.filter(d=>d.kind==='audiooutput'&&d.deviceId!=='default'&&d.deviceId!=='communications');
assert(new Set(concrete.filter(d=>d.groupId).map(d=>d.groupId)).size>=2,'DEVICE_TWO_INDEPENDENT_GROUPS_REQUIRED');
const selection={a:selected.id,b:second.id,inventoryRevision:inventory.inventoryRevision};
""")
    anchor="const work=output.work;const closed=await request({op:'close'});"
    edit(anchor, """assert(realStarts.length===96,'real scheduled source count');
const stages=[];
for(const [tick,device] of [[137,second.id],[149,selected.id]]){
 snapshot.tick=tick;output.update(snapshot,'running');
 const previous=contexts.length,before=starts.length;
 const reply=await request({op:'select',device});
 assert(reply.status==='ready'&&!reply.error,'actual switch rejected:'+JSON.stringify(reply));
 await wait(()=>output.work.activeVoices===32||diagnostics.length);
 assert(!diagnostics.length&&contexts.length===previous+1,'one new device owner');
 assert(contexts[previous-1].retired&&contexts[previous].starts===32&&starts.length===before+32,'one restart after retirement');
 assert(output.work.decodes===4&&output.work.loads===4&&output.work.residentBytes===1536000,'same shared PCM on switch');
 for(const start of starts.slice(-32)){const voice=payload.voices.find(v=>v.id===start.id).state;const clip=expected.find(c=>c.id===voice.clipId);assert(Math.abs(start.seconds-((tick*clip.sample_rate)%(clip.frames*60))/(60*clip.sample_rate))<1e-9,'switched current committed phase');}
 const context=realContexts[contexts.length-1],lastDeadline=Math.max(...realStarts.slice(-32).map(row=>row.when));
 await wait(()=>context.state==='running'&&context.currentTime>lastDeadline);
 stages.push({tick,device,reply,starts:starts.length,work:output.work,actualContextClock:context.currentTime,lastDeadline});
}
assert(contexts.length===5&&contexts[2].endpoint===contexts[4].endpoint&&contexts[2].endpoint!==contexts[3].endpoint,'actual A-to-B-to-A endpoint identity');
const a=concrete.find(d=>d.deviceId===contexts[2].endpoint),b=concrete.find(d=>d.deviceId===contexts[3].endpoint);
assert(a&&b&&a.groupId&&b.groupId&&a.groupId!==b.groupId,'different physical browser groups');
""" + anchor)
    edit("assert(realStarts.length===96,'real scheduled source count');\nassert(realStarts.every", "assert(realStarts.length===160,'full A-to-B-to-A source count');\nassert(realStarts.every")
    edit('publicProject:false,distinctDeviceSwitch:false};', 'publicProject:false,distinctDeviceSwitch:true,selection,stages,physicalGroups:{a:a.groupId,b:b.groupId}};')
    edit('snapshot:control?.snapshot(),diagnostics,starts,contexts};', 'snapshot:control?.snapshot(),inventory:observedInventory,physicalJourney:\'NOT_RUN\',diagnostics,starts,contexts};')
    edit("  'audio2-scheduled-web-device',", "  process.argv.includes('--inventory-only')?'two-device-studio-inventory':'two-device-studio-journey',")
    edit("  'ACTUAL_WEB_AUDIO_NO_LOOPBACK_NOT_PUBLIC',", "  process.argv.includes('--inventory-only')?'READ_ONLY_ACTUAL_DEVICE_INVENTORY_NOT_ACCEPTANCE':'ACTUAL_DISTINCT_WEB_ENDPOINTS_NO_LOOPBACK_NOT_PUBLIC',")
    edit("id: '32-voices-concrete-default-pause-recover-phase-retirement',", "id: process.argv.includes('--inventory-only')?'actual-concrete-inventory-without-context-activation':'32-voices-concrete-default-pause-recover-phase-retirement',")
    edit('          voices: 32,', "          voices: process.argv.includes('--inventory-only')?0:32,\n          endpointCount:result.endpointCount??result.inventory.devices.filter(d=>d.available).length,\n          physicalJourney:process.argv.includes('--inventory-only')?'NOT_RUN':'COLLECTED_NOT_WHOLE_C3_ACCEPTED',")
    edit('          recoveries: 2,', "          recoveries: process.argv.includes('--inventory-only')?0:2,")
    edit('          actualWebAudio: true,', "          actualWebAudio: !process.argv.includes('--inventory-only'),")
    edit("        assert.equal(result.status, 'PASS');", "        assert.equal(result.status, 'PASS');\n        if(process.argv.includes('--inventory-only')){assert.equal(result.contextsCreated,0);assert.equal(result.starts,0);assert.equal(result.decodes,0);assert.equal(result.physicalJourney,'NOT_RUN');}")
    edit('await runEngineGate(', "if(process.argv.includes('--prepare-only')){console.log(JSON.stringify({status:'BUILT_NOT_EXECUTED',out,main,renderer,inputs:Object.keys(bundled.metafile.inputs),files:generated,fixtureFiles:fixture.files}));}else await runEngineGate(")
    # Every mutation is addressable and reversible to the exact old helper.
    restored = old
    for patch in reversed(patches):
        assert restored.count(patch['replacement']) == 1
        restored = restored.replace(patch['replacement'], patch['original'])
    assert restored == source.read_text(encoding='utf8')
    base = ROOT / 'artifacts/engine-functional/r16-two-device-studio'
    base.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='prepared-', dir=base))
    generated = out / 'cases.ts'
    generated.write_text(old, encoding='utf8')
    method = dict(identity=contract['identity'],status='PREPARED_NOT_EXECUTED',physicalJourney='NOT_RUN',
        contract=str(CONTRACT),hashes={str(p):sha(p) for p in [CONTRACT,source,Path(__file__).resolve(),
        ROOT/'studio/electron/renderer/native-audio-output-v2.ts',ROOT/'studio/electron/renderer/native-audio-web-device-v2.ts']},
        generated=str(generated),generatedSha256=sha(generated),patches=patches,qualification='NOT_RUN',
        commands=dict(prepare=['node',str(generated),'--prepare-only'],inventory=['node',str(generated),'--inventory-only'],
                      actual=['node',str(generated)]),productChanged=False)
    (out/'method.json').write_text(json.dumps(method,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps(dict(out=str(out),method=str(out/'method.json'),helper=str(generated),status=method['status'])))


if __name__ == '__main__':
    main()
