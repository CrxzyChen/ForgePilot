"""Verify all archived source/binary epochs and current supplement without promoting frozen acceptance."""
import ast
import copy
import hashlib
import json
from pathlib import Path

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[3]
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()


record=read(HERE/'record.json');port=record['port'];model=port['currentModelReadDiagnostic'];layer=port['layerResourceSourceEpoch']
for p,h in record['protectedHashes'].items():assert digest(ROOT/p)==h,p
for p,h in record['beforeDocumentHashes'].items():assert digest(HERE/Path(p).name)==h
mirrors=read(HERE/'mirror-inputs.json');assert len(mirrors)==27
for p in mirrors:assert (ROOT/p).read_bytes()==(ROOT/'public/engine-functional'/p).read_bytes(),p
for name in record['documents'][:2]:
    old,new=read(HERE/Path(name).name),read(ROOT/name)
    assert new['currentOriginalRustIgnoredExecutions']==new['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement']==port
    for data in (old,new):data.pop('currentOriginalRustIgnoredExecutions');data['currentR16ClosingAssembly'].pop('originalRustIgnoredExecutionSupplement')
    assert old==new,name
name=record['documents'][2];old,new=read(HERE/Path(name).name),read(ROOT/name)
before=next(c for c in old['cases'] if c['id']=='P86-02-C3');after=next(c for c in new['cases'] if c['id']=='P86-02-C3')
for key,added in record['acceptanceAppend'].items():
    assert after[key]==before.get(key,[])+added
    if key in before:after[key]=copy.deepcopy(before[key])
    else:after.pop(key)
assert old==new
plan=read(ROOT/'docs/design/ENGINE-FUNCTIONAL-PLAN.json');assert plan['accepted']==33
r16=next(r for r in plan['rounds'] if r['code']=='R16');assert r16['accepted']==3
assert [t['status'] for t in r16['tasks']]==['PASSED','PASSED','PASSED','ACTIVE','PLANNED','PLANNED']
assert all(r['accepted']==0 and all(t['status']=='PLANNED' for t in r['tasks']) for r in plan['rounds'] if r['code'] in ['R17','R18'])
assert read(ROOT/'docs/testing/R17-CONSTRUCTION-WORK-ORDER-PROPOSAL.json')['ownerApproval'] is None
assert read(ROOT/port['cacheResidencySupplement']['exactFitBudgetMeasurementProposal'])['ownerApproval'] is None
closing=read(ROOT/port['originalLedger']);assert [c['status'] for c in closing['cases']]==['FAIL']*4
ledger=closing['cases'][2]['details']['originalRustIgnores'];assert len(ledger)==112
selected={(r['target'],r['name']) for r in port['selectedOriginalIgnoredIdentities']};assert len(selected)==port['selectedOriginalIgnoredIdentityCount']==96
assert selected<={(r['target'],r['name']) for r in ledger}
assert port['passedOriginalIgnoredIdentityCount']==93 and port['remainingWithoutSelectedCurrentNamedExecution']==16
assert [r['name'] for r in port['failedOriginalIgnoredIdentities']]==['animation_revision_test::animation_revision_closure_preserves_unaffected_resources','animation_node_residency_test::node_residency_pixels_work_and_validation','animation_draw::tests::renders_morph']
assert port['currentByteBoundOriginalIgnoredIdentityCount']==21 and port['priorSourceEpochOriginalIgnoredIdentityCount']==75
assert port['originalDefaultSuiteAndIgnoreAttributesUnchanged'] is True and port['qualification']=='NOT_RUN' and port['formalAdmission'] is False
assert port['physicalSecondOutput']=='DEFERRED_NOT_RUN'

catalog=port['animationCatalogSupplement']
assert catalog['status']=='PASS_ORIGINAL_ANIMATION_CATALOG_NODE_BATCH_PACKET_SNAPSHOT_EVIDENCE_ONLY'
assert catalog['currentExecutableSha256']==model['currentExecutableSha256'] and catalog['currentSourceInputCount']==1682
assert catalog['newCurrentByteBoundSelectedOriginalIdentities']==7 and catalog['currentByteBoundSelectedOriginalIdentities']==21 and catalog['priorSourceEpochOriginalIdentities']==75
assert len(catalog['nativeOutcomes'])==7 and all(c['status']=='PASS' and c['exitCode']==0 for c in catalog['nativeOutcomes'])
assert catalog['originalHistoricalTestBodyMacroAssertions']==46 and catalog['sourceTestIdentitiesRetained']==677 and catalog['sourceMacroAssertionsRetained']==4234
assert catalog['originalNeutralCopies']==48 and catalog['rootOnlyRelocations']==3 and catalog['currentTsComparisonsExact'] is True
assert catalog['snapshotCurrentTsImportRebuild']=='NOT_RUN'
assert catalog['retargetSamples']==5 and catalog['retargetMotionRgbaChannels']==14904 and len(catalog['independentExactRgbaComparisons'])==1
assert catalog['actualLoggedHardwareGpuContexts']==3 and catalog['directGpuHelpersWithoutExportedAdapterIdentity']==1
assert catalog['nodeCases']==14 and catalog['invalidNodeSources']==11 and catalog['batchInstances']==256 and catalog['batchUniqueSamples']==2
assert catalog['batchReusedSamples']==254 and catalog['batchPoseEntries']==768 and catalog['sourcePacketSamples']==3
assert catalog['originalGpuPacketPositionThreshold']==1e-5 and catalog['originalNodePositionThreshold']==1e-6 and catalog['originalPoseWeightThreshold']==1e-10
assert catalog['scopedAuditCaseCount']==5 and catalog['detachedControlCount']==45
assert catalog['productRebuilt'] is False and catalog['originalCriteriaOracleAndBudgetsUnchanged'] is True and catalog['historicalProjectSdkAdmission'] is False
assert catalog['qualification']=='NOT_RUN' and catalog['formalAdmission'] is False and catalog['StudioMemoryLeakRootCause']=='UNRESOLVED'
assert port['receipts'][-1]==catalog['receipt'] and read(ROOT/catalog['receipt'])['nativeOutcomes']==catalog['nativeOutcomes']


morph=port['morphMathSupplement']
assert morph['status']=='PASS_ORIGINAL_MORPH_GPU_PART_CAPTURE_LAYERS_MACHINE_SAMPLING_RETARGET_EVIDENCE_ONLY'
assert morph['currentExecutableSha256']==model['currentExecutableSha256'] and morph['currentSourceInputCount']==1682
assert morph['newCurrentByteBoundSelectedOriginalIdentities']==7 and morph['currentByteBoundSelectedOriginalIdentities']==14 and morph['priorSourceEpochOriginalIdentities']==75
assert len(morph['nativeOutcomes'])==7 and all(c['status']=='PASS' and c['exitCode']==0 for c in morph['nativeOutcomes'])
assert morph['originalHistoricalTestBodyMacroAssertions']==29 and morph['sourceTestIdentitiesRetained']==677 and morph['sourceMacroAssertionsRetained']==4234
assert morph['originalNeutralCopies']==18 and morph['rootOnlyRelocations']==1 and morph['currentTsComparisonsExact'] is True
assert morph['sampleCounts']==[65,65,None,216,274,1650,67] and morph['invalidSamplingResources']==10 and morph['invalidRetargetProfiles']==7
assert morph['originalGpuThresholds']==dict(partFrame=2e-6,inputFields=1e-6,readbackFields=2e-5) and morph['originalWeightThreshold']==1e-10
assert morph['actualLoggedHardwareGpuContexts']==0 and morph['directGpuHelpersWithoutExportedAdapterIdentity']==1
assert morph['scopedAuditCaseCount']==5 and morph['detachedControlCount']==42
assert morph['productRebuilt'] is False and morph['originalCriteriaOracleAndBudgetsUnchanged'] is True and morph['historicalProjectSdkAdmission'] is False
assert morph['qualification']=='NOT_RUN' and morph['formalAdmission'] is False and morph['StudioMemoryLeakRootCause']=='UNRESOLVED'
assert port['receipts'][-2]==morph['receipt'] and read(ROOT/morph['receipt'])['nativeOutcomes']==morph['nativeOutcomes']
assert len(morph['preservedPreparationFailures'])==2 and morph['preparationFailureNativeProcesses']==0
for path in morph['preservedPreparationFailures']:
    failure=read(path)
    assert failure['nativeProcesses']==0 and failure['productChange'] is False and failure['fixtureOracleThresholdsChanged'] is False
    assert digest(failure['immutableReferenceSnapshot'])==failure['beforeReferenceSha256']


mesh=port['meshBindingSupplement']
assert mesh['status']=='PASS_ORIGINAL_MESH_EVENT_LAYER_MACHINE_AND_MAPPING_EVIDENCE_ONLY'
assert mesh['currentExecutableSha256']==model['currentExecutableSha256'] and mesh['currentSourceInputCount']==1682
assert mesh['newCurrentByteBoundSelectedOriginalIdentities']==6 and mesh['currentByteBoundSelectedOriginalIdentities']==7 and mesh['priorSourceEpochOriginalIdentities']==75
assert len(mesh['nativeOutcomes'])==6 and all(c['status']=='PASS' and c['exitCode']==0 for c in mesh['nativeOutcomes'])
assert mesh['originalHistoricalTestBodyMacroAssertions']==45 and mesh['sourceTestIdentitiesRetained']==677 and mesh['sourceMacroAssertionsRetained']==4234
assert mesh['originalNeutralCopies']==77 and mesh['rootOutputRelocationsOnly'] is True and mesh['currentTsComparisonsExact'] is True
assert len(mesh['independentExactRgbaComparisons'])==2 and mesh['weightEditRgbaPixels']==428
assert mesh['actualLoggedHardwareGpuContexts']==8 and mesh['directGpuHelpersWithoutExportedAdapterIdentity']==3
assert mesh['editedLayerCases']==9 and mesh['advancedMachineCases']==5 and mesh['validMeshWeightCases']==mesh['rejectedMeshWeightCases']==3
assert mesh['scopedAuditCaseCount']==5 and mesh['detachedControlCount']==39
assert mesh['productRebuilt'] is False and mesh['originalCriteriaOracleAndBudgetsUnchanged'] is True and mesh['historicalProjectSdkAdmission'] is False
assert mesh['qualification']=='NOT_RUN' and mesh['formalAdmission'] is False and mesh['StudioMemoryLeakRootCause']=='UNRESOLVED'
assert port['receipts'][-3]==mesh['receipt'] and read(ROOT/mesh['receipt'])['nativeOutcomes']==mesh['nativeOutcomes']

assert model['sourceTestIdentitiesRetained']==677 and model['sourceMacroAssertionsRetained']==4234
assert model['sceneMotionRgbaPixels']==1285 and model['actualHardwareGpuContexts']==7
assert len(model['nativeOutcomes'])==3 and all(c['status']=='PASS' and c['exitCode']==0 for c in model['nativeOutcomes'])
assert len(model['originalIgnoredNativeOutcomes'])==1 and len(model['targetedDefaultUnitOutcomes'])==2
assert model['originalModelAndDescriptorMutations']=='ORIGINAL_ASSERTIONS_REACHED_AND_PASSED_ALL_RESOURCE_INPUTS_RESTORED'
assert model['previousNativeFailurePreserved'] is True and model['originalCriteriaOracleAndBudgetsUnchanged'] is True
assert model['StudioMemoryLeakRootCause']=='UNRESOLVED' and model['publicSdkSupportEstablished'] is False
build=read(ROOT/model['currentTestBuildBinding']);assert len(build['sourceHashes'])==1682
assert build['sha256']==model['currentExecutableSha256'] and digest(build['snapshot'])==build['sha256']
assert build['compilerProfile']==model['compilerProfile'] and build['profile']=='debug' and build['compilerProfile']['opt_level']=='3'
for p,h in build['sourceHashes'].items():assert digest(p)==h,p
aliases={
    (str((ROOT/layer['source']).resolve()),layer['beforeSha256']):ROOT/layer['beforeSnapshot'],
    (str((ROOT/model['source']).resolve()),model['beforeSha256']):ROOT/model['beforeSnapshot'],
    (str(Path(model['mutableCargoTestBuildOutput']).resolve()),layer['priorExecutableSha256']):ROOT/layer['priorExecutableSnapshot'],
    (str(Path(model['mutableCargoTestBuildOutput']).resolve()),model['priorExecutableSha256']):Path(model['priorExecutableSnapshot']),
}
assert digest(ROOT/layer['source'])==layer['afterSha256']
assert digest(ROOT/model['source'])==model['afterSha256']
assert digest(model['mutableCargoTestBuildOutput'])==model['currentExecutableSha256']
for (_,h),snapshot in aliases.items():assert digest(snapshot)==h
bindings={};used_aliases=set()


def bind(p,h):
    p=str(Path(p).resolve());key=(p,h)
    if key in bindings:return
    if key in aliases:assert digest(aliases[key])==h;used_aliases.add(key)
    else:assert digest(p)==h,p
    bindings[key]=h


checks=controls=0
assert len(port['receipts'])==26
for path in port['receipts']:
    audit=read(ROOT/path);assert digest(ROOT/path)==port['receiptSha256'][path]
    assert not audit['failures'] and not audit['skips'] and not audit['changedInputs']
    assert all(c['status']=='PASS' for c in audit['cases']) and all(c['status']=='PASS' for c in audit['controls'])
    assert audit['formalAdmission'] is False and audit['qualification']=='NOT_RUN'
    checks+=len(audit['cases']);controls+=len(audit['controls'])
    for p,h in audit['hashes'].items():bind(p,h)
classification=read(ROOT/port['residencyIntegritySupplement']['nodeBaselineClassification'])
for p,h in classification['hashes'].items():bind(p,h)
for p,h in aliases:bind(p,h)
bind(model['mutableCargoTestBuildOutput'],model['currentExecutableSha256'])
assert used_aliases==set(aliases)
assert checks==port['scopedAuditCases']==121 and controls==port['detachedFalseExecutionRejections']==810
assert port['directOriginalHarnessCaseExecutions']==114 and port['nestedOriginalReplayHelperExecutions']==4 and port['additionalTargetedDefaultNativeUnitProcesses']==2
assert port['scopedNativeTestProcesses']==114+4+2==120
assert port['directOriginalHarnessExecutionsEligibleForScopedOriginalOutcomes']==112 and port['diagnosticOnlyOriginalHarnessExecutions']==2
by_path={}
for p,h in bindings:by_path.setdefault(p,set()).add(h)
assert {p for p,values in by_path.items() if len(values)>1}=={str((ROOT/layer['source']).resolve()),str((ROOT/model['source']).resolve()),str(Path(model['mutableCargoTestBuildOutput']).resolve())}
scripts=['scripts/engine/prepare-r16-original-animation-catalog.py','scripts/engine/run-r16-original-animation-catalog.py','scripts/engine/check-r16-original-animation-catalog.py','scripts/engine/record-r16-original-animation-catalog.py','scripts/engine/verify-r16-original-animation-catalog-record.py']
for p in scripts:ast.parse((ROOT/p).read_text(encoding='utf8'),filename=p)
result=dict(status='PASS_RECORD_INTEGRITY_AND_EXPLICIT_SOURCE_EPOCHS_ONLY',mirrors=27,PythonSyntaxChecks=5,verifiedUniqueInputPaths=len(by_path),verifiedUniquePathHashBindings=len(bindings),explicitPriorSourceAndExecutableAliases=4,
    selectedOriginalIdentities=96,latestSelectedNativePassed=93,unresolvedOriginalNativeFailures=3,originalCasesWithNoSelectedNamedExecution=16,currentByteBoundOriginalIdentities=21,priorSourceEpochOriginalIdentities=75,
    directOriginalHarnessExecutions=114,nestedHelpers=4,additionalTargetedDefaultUnitProcesses=2,totalScopedNativeTestProcesses=120,scopedAuditCases=checks,detachedFalseExecutionControls=controls,
    currentSourceOriginalSceneFullCasePassed=True,original677TestIdentitiesAnd4234SourceMacrosPreserved=True,oneErrorContextSourceChange=True,sixNewCurrentSourceOriginalMeshBindingCasesPassed=True,sevenNewCurrentSourceOriginalMorphCasesPassed=True,sevenNewCurrentSourceOriginalAnimationCatalogCasesPassed=True,twoPreparationCollectorFailuresPreserved=True,productReleasePlayerUnchanged=True,globalCurrentSourceQualification='NOT_RUN',
    formalProgress=33,R17OwnerApproval=None,fixtureBudgetOwnerApproval=None,physicalSecondOutput='DEFERRED_NOT_RUN',StudioMemoryLeakRootCause='UNRESOLVED',qualification='NOT_RUN',formalAdmission=False)
with (HERE/'post-write-verification.json').open('x',encoding='utf8') as f:json.dump(result,f,indent=2)
print(json.dumps(result))
