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
selected={(r['target'],r['name']) for r in port['selectedOriginalIgnoredIdentities']};assert len(selected)==port['selectedOriginalIgnoredIdentityCount']==107
assert selected<={(r['target'],r['name']) for r in ledger}
assert port['passedOriginalIgnoredIdentityCount']==104 and port['remainingWithoutSelectedCurrentNamedExecution']==5
assert [r['name'] for r in port['failedOriginalIgnoredIdentities']]==['animation_revision_test::animation_revision_closure_preserves_unaffected_resources','animation_node_residency_test::node_residency_pixels_work_and_validation','animation_draw::tests::renders_morph']
assert port['currentByteBoundOriginalIgnoredIdentityCount']==32 and port['priorSourceEpochOriginalIgnoredIdentityCount']==75
assert port['originalDefaultSuiteAndIgnoreAttributesUnchanged'] is True and port['qualification']=='NOT_RUN' and port['formalAdmission'] is False
assert port['physicalSecondOutput']=='DEFERRED_NOT_RUN'

resources=port['resourceSceneSupplement']
assert resources['status']=='PASS_ORIGINAL_RESOURCE_GPU_AND_SCENE_PERSISTENCE_EVIDENCE_ONLY'
assert resources['currentExecutableSha256']==model['currentExecutableSha256'] and resources['currentSourceInputCount']==1682
assert resources['newCurrentByteBoundSelectedOriginalIdentities']==2 and resources['currentByteBoundSelectedOriginalIdentities']==32
assert resources['priorSourceEpochOriginalIdentities']==75 and resources['compilerProfile']==model['compilerProfile'] and resources['buildProfile']=='debug'
assert len(resources['nativeOutcomes'])==resources['nativeProcessCount']==4 and all(c['status']=='PASS' and c['exitCode']==0 for c in resources['nativeOutcomes'])
assert len({c['id'] for c in resources['nativeOutcomes']})==2
assert resources['historicalProofBodyCount']==0 and resources['sourceTestIdentitiesRetained']==677 and resources['sourceMacroAssertionsRetained']==4234
for case in resources['postR10CurrentSourceCases']:assert case['currentCompiledSourceBinding'] is True and digest(ROOT/case['source'])==case['sha256']
assert len(resources['postR10CurrentSourceCases'])==2
assert resources['freshProjectCount']==len(resources['freshProjects'])==2 and resources['installedSdkTemplateVersion']=='2.0.0-preview.10'
assert resources['historicalProjectCopied'] is False and resources['currentCompilerAdmissionObserved'] is True
assert resources['actualLoggedHardwareGpuContexts']==len(resources['actualAdapterRaw'])==4
assert resources['originalResourceBudgetBytes']==402653184
assert resources['originalEndpointRssLimits']==dict(hotDelta=16777216,hotPeak=1073741824,cycleDelta=33554432)
report=resources['resourceReport']
assert report['objects']==1024 and report['sharedMeshes']==4 and report['sharedImages']==8
assert len(report['ticks'])==600 and len(report['cycles'])==30 and len(report['generations'])==4
assert report['residentGpuPayloadBytes']==532992 and report['lastReferenceGpuPayloadBytes']==0
assert report['generations'][0]['work']==[128,128,128,256,256,256] and all(r['work']==[4,4,4,8,8,8] for r in report['generations'][1:])
assert [r['stage'] for r in resources['sceneReports']]==['switch','writer','reader'] and [len(r['rows']) for r in resources['sceneReports']]==[30,3,3]
assert len(resources['completeStoredStateComparisons'])==3 and all(r['restoredFullStateEqual'] and r['continuationFullStateEqual'] for r in resources['completeStoredStateComparisons'])
assert resources['r13ExternalMemoryHandshake']=='NOT_RUN_BRANCH_DISABLED' and resources['renderedSceneFrames']==resources['completeReleasePerformanceQualification']=='NOT_RUN'
assert resources['scopedAuditCaseCount']==5 and resources['detachedControlCount']==35 and resources['additionalNativeExecutions']==0
assert resources['productRebuilt'] is False and resources['productReleaseRebuilt'] is False and resources['originalCriteriaOracleAndBudgetsUnchanged'] is True
assert resources['StudioMemoryLeakRootCause']=='UNRESOLVED' and resources['qualification']=='NOT_RUN' and resources['formalAdmission'] is False
assert port['receipts'][-1]==resources['receipt']
audit=read(ROOT/resources['receipt']);raw=read(ROOT/resources['immutableRawAudit'])
expected=copy.deepcopy(audit)
for key in ['projectionOfImmutableAudit','projectionNativeReruns','preservedAuditPreflightCorrection']:expected.pop(key)
for p in [str(ROOT/resources['immutableRawAudit']),resources['preservedAuditPreflightCorrection']]:expected['hashes'].pop(p)
assert expected==raw
assert audit['resourceReport']==resources['resourceReport'] and audit['nativeOutcomes']==resources['nativeOutcomes']
assert audit['sceneReports']==resources['sceneReports'] and len(audit['cases'])==5 and len(audit['controls'])==35
resource_correction=read(resources['preservedAuditPreflightCorrection'])
assert resource_correction['status']=='CORRECTED_BEFORE_AUDIT_EXECUTION' and resource_correction['additionalNativeExecutions']==resource_correction['auditExecutions']==0
assert resource_correction['originalNativeTestSourceOracleBudgetThresholdsChanged'] is False
for key in ['originalAuditor','correctedAuditor','originalContract']:assert digest(resource_correction[key])==resource_correction[key+'Sha256']

audio=port['audioImageSupplement']
assert audio['status']=='PASS_ORIGINAL_AUDIO_PACKAGES_AND_PRIVATE_MATERIAL_DATA_EVIDENCE_ONLY'
assert audio['currentExecutableSha256']==model['currentExecutableSha256'] and audio['currentSourceInputCount']==1682
assert audio['newCurrentByteBoundSelectedOriginalIdentities']==3 and audio['currentByteBoundSelectedOriginalIdentities']==30
assert audio['priorSourceEpochOriginalIdentities']==75 and audio['compilerProfile']==model['compilerProfile']
assert len(audio['nativeOutcomes'])==3 and all(c['status']=='PASS' and c['exitCode']==0 for c in audio['nativeOutcomes'])
assert audio['originalHistoricalTestBodyCount']==2 and audio['originalHistoricalTestBodyMacroAssertions']==7
assert audio['sourceTestIdentitiesRetained']==677 and audio['sourceMacroAssertionsRetained']==4234
material=audio['additionalCurrentSourceBoundMaterialTest']
assert material['historical677Proof'] is False and material['currentCompiledSourceBinding'] is True and digest(ROOT/material['source'])==material['sha256']
assert audio['freshProjectCount']==len(audio['freshAudioProjects'])==3 and audio['installedSdkTemplateVersion']=='2.0.0-preview.10'
assert audio['historicalProjectCopied'] is False and audio['currentCompilerAdmissionObserved'] is True
assert audio['actualNativePackageVerifierPassed'] is True and audio['actualAudioCatalogNativePassed'] is True
assert audio['originalNeutralMaterialCopies']==5 and audio['materialSourceFrames']==7 and audio['unchangedRepeatsPerFrame']==4
assert audio['originalSamplingTolerances']==dict(linear=1e-5,srgb=0.001) and audio['originalScalarBytes']==148 and audio['scalarGroupAllocations']==0
assert audio['actualLoggedHardwareGpuContexts']==len(audio['actualAdapterRaw'])==1
assert audio['rawResidencyCounterStream']=='NOT_EXPORTED' and audio['nativePlayback']==audio['complete600FrameQualification']=='NOT_RUN'
assert audio['physicalSecondOutput']=='DEFERRED_NOT_RUN' and audio['StudioMemoryLeakRootCause']=='UNRESOLVED'
assert audio['scopedAuditCaseCount']==5 and audio['detachedControlCount']==21
assert audio['productRebuilt'] is False and audio['productReleaseRebuilt'] is False and audio['originalCriteriaOracleAndBudgetsUnchanged'] is True
assert audio['qualification']=='NOT_RUN' and audio['formalAdmission'] is False
assert port['receipts'][-2]==audio['receipt']
audit=read(ROOT/audio['receipt'])
assert audit['nativeOutcomes']==audio['nativeOutcomes'] and audit['materialReport']==audio['materialReport'] and audit['freshAudioProjects']==audio['freshAudioProjects']
assert len(audit['cases'])==5 and len(audit['controls'])==21
audio_failure=read(audio['preservedPreparationFailure'])
assert digest(audio['preservedPreparationFailure'])==audio['preservedPreparationFailureSha256']
assert audio_failure['nativeProcesses']==audio_failure['originalNativeTestExecutions']==audio['preparationFailureOriginalNativeProcesses']==0
assert audio_failure['producerExitCode']==1 and audio_failure['productChange'] is False and audio_failure['fixtureOracleBudgetThresholdsChanged'] is False
for key in ['originalProducer','correctedProducer','originalPreparationScript','correctedPreparationScript','originalContract','stderr']:
    assert digest(audio_failure[key])==audio_failure[key+'Sha256']

skin=port['skinTimestampSupplement']
assert skin['status']=='PASS_ORIGINAL_SKIN_TIMESTAMP_EVIDENCE_ONLY'
assert skin['currentExecutableSha256']==model['currentExecutableSha256'] and skin['currentSourceInputCount']==1682
assert skin['newCurrentByteBoundSelectedOriginalIdentities']==1 and skin['currentByteBoundSelectedOriginalIdentities']==27
assert skin['priorSourceEpochOriginalIdentities']==75 and skin['buildProfile']=='debug'
assert skin['compilerProfile']==model['compilerProfile']
assert len(skin['nativeOutcomes'])==1 and skin['nativeOutcomes'][0]['status']=='PASS' and skin['nativeOutcomes'][0]['exitCode']==0
assert skin['originalHistoricalTestBodyCount']==1 and skin['originalHistoricalTestBodyMacroAssertions']==5
assert skin['sourceTestIdentitiesRetained']==677 and skin['sourceMacroAssertionsRetained']==4234
assert skin['measuredGpuSamples']==270 and skin['warmupDispatches']==30 and skin['totalDispatches']==300
assert skin['originalAnalyticVertexReadbacksReached']==600 and skin['originalPositionTolerance']==1e-5
assert skin['rawTimestampSamples']==skin['rawVertexReadbacks']=='NOT_EXPORTED'
assert skin['completeReleasePerformanceQualification']==skin['StudioMainPassGpuQualification']=='NOT_RUN'
assert skin['actualHardwareGpuContexts']==1 and skin['adapter']['deviceType']=='DiscreteGpu' and skin['adapter']['backend']=='Vulkan'
assert skin['productRebuilt'] is False and skin['productReleaseRebuilt'] is False and skin['originalCriteriaOracleAndBudgetsUnchanged'] is True
assert skin['StudioMemoryLeakRootCause']=='UNRESOLVED' and skin['qualification']=='NOT_RUN' and skin['formalAdmission'] is False
assert port['receipts'][-3]==skin['receipt']
audit=read(ROOT/skin['receipt']);raw=read(ROOT/skin['immutableRawAudit'])
assert audit['nativeOutcomes']==skin['nativeOutcomes'] and audit['report']==skin['producerReport']
expected=copy.deepcopy(audit)
for key in ['controls','nativeOutcomes','changedInputs','projectionOfImmutableAudit','projectionNativeReruns','preservedAuditPreflightCorrection']:expected.pop(key)
for p in [str(ROOT/skin['immutableRawAudit']),skin['preservedAuditPreflightCorrection']]:expected['hashes'].pop(p)
assert expected==raw
assert audit['controls']==raw['detachedFalseExecutionRejections'] and len(audit['controls'])==16
assert len(audit['cases'])==5 and skin['scopedAuditCaseCount']==5 and skin['detachedControlCount']==16
assert audit['projectionNativeReruns']==skin['additionalNativeExecutions']==0
correction=read(skin['preservedAuditPreflightCorrection'])
assert correction['status']=='CORRECTED_BEFORE_NATIVE_OR_AUDIT_EXECUTION' and correction['nativeExecutions']==correction['auditExecutions']==0
assert correction['originalNativeSourceFixtureOracleBudgetThresholdsChanged'] is False
assert digest(correction['originalAuditor'])==correction['originalAuditorSha256']
assert digest(correction['correctedAuditor'])==correction['correctedAuditorSha256']
assert digest(correction['originalContract'])==correction['originalContractSha256']

socket=port['socketLightingSupplement']
assert socket['status']=='PASS_ORIGINAL_SOCKET_IK_AMBIENT_AND_POINT_PIPELINE_EVIDENCE_ONLY'
assert socket['currentExecutableSha256']==model['currentExecutableSha256'] and socket['currentSourceInputCount']==1682
assert socket['newCurrentByteBoundSelectedOriginalIdentities']==5 and socket['currentByteBoundSelectedOriginalIdentities']==26 and socket['priorSourceEpochOriginalIdentities']==75
assert len(socket['nativeOutcomes'])==5 and all(c['status']=='PASS' and c['exitCode']==0 for c in socket['nativeOutcomes'])
assert socket['originalHistoricalTestBodyCount']==4 and socket['originalHistoricalTestBodyMacroAssertions']==23
point=socket['additionalCurrentSourceBoundPointTest']
assert point['historical677Proof'] is False and point['currentCompiledSourceBinding'] is True and digest(ROOT/point['source'])==point['sha256']
assert socket['sourceTestIdentitiesRetained']==677 and socket['sourceMacroAssertionsRetained']==4234
assert socket['originalNeutralCopies']==52 and socket['rootOnlyRelocations']==6 and socket['currentTsSocketMatricesExact'] is True
assert socket['ambientFrames']==27 and socket['pointFrames']==10 and len(socket['independentExactRgbaComparisons'])==10
assert socket['pointRecreation']['centerExact'] is True and socket['pointRecreation']['differingRgbaChannels']==0
assert socket['actualLoggedHardwareGpuContexts']==3 and socket['ikCombinations']==4 and socket['savedSocketRootLayerBranchExecuted'] is True
assert socket['originalAmbientSrgbChannelTolerance']==2 and socket['originalSocketMatrixTolerance']==1e-12 and socket['originalRootSocketMatrixTolerance']==1e-8
assert socket['sourceLightingAdmission']=='NOT_IMPLEMENTED' and socket['completeLighting600FrameQualification']=='NOT_RUN'
assert socket['scopedAuditCaseCount']==5 and socket['detachedControlCount']==36 and socket['additionalNativeExecutions']==0
assert socket['productRebuilt'] is False and socket['originalCriteriaOracleAndBudgetsUnchanged'] is True and socket['historicalProjectSdkAdmission'] is False
assert socket['qualification']=='NOT_RUN' and socket['formalAdmission'] is False and socket['StudioMemoryLeakRootCause']=='UNRESOLVED'
assert port['receipts'][-4]==socket['receipt'] and read(ROOT/socket['receipt'])['nativeOutcomes']==socket['nativeOutcomes']
recovery=read(socket['outputRecovery']);failure=read(socket['preservedOutputCollectionAuditFailure'])
assert recovery['nativeExecutions']==0 and recovery['originalNativeOutcomesUnchanged'] is True and recovery['productFixtureThresholdOracleBudgetsChanged'] is False
assert failure['nativePasses']==5 and failure['auditExitCode']==1 and failure['nativeReruns']==0 and failure['productChange'] is False
assert digest(recovery['originalReceipt'])==recovery['originalReceiptSha256'] and len(recovery['outputCopies'])==11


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
assert port['receipts'][-5]==catalog['receipt'] and read(ROOT/catalog['receipt'])['nativeOutcomes']==catalog['nativeOutcomes']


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
assert port['receipts'][-6]==morph['receipt'] and read(ROOT/morph['receipt'])['nativeOutcomes']==morph['nativeOutcomes']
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
assert port['receipts'][-7]==mesh['receipt'] and read(ROOT/mesh['receipt'])['nativeOutcomes']==mesh['nativeOutcomes']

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
assert len(port['receipts'])==30
for path in port['receipts']:
    audit=read(ROOT/path);assert digest(ROOT/path)==port['receiptSha256'][path]
    assert not audit['failures'] and not audit['skips'] and not audit['changedInputs']
    assert all(c['status']=='PASS' for c in audit['cases']) and all(c['status']=='PASS' for c in audit['controls'])
    assert audit['formalAdmission'] is False and audit['qualification']=='NOT_RUN'
    checks+=len(audit['cases']);controls+=len(audit['controls'])
    for p,h in audit['hashes'].items():bind(p,h)
bind(audio['preservedPreparationFailure'],audio['preservedPreparationFailureSha256'])
for key in ['originalProducer','correctedProducer','originalPreparationScript','correctedPreparationScript','originalContract','stderr']:bind(audio_failure[key],audio_failure[key+'Sha256'])
classification=read(ROOT/port['residencyIntegritySupplement']['nodeBaselineClassification'])
for p,h in classification['hashes'].items():bind(p,h)
for p,h in aliases:bind(p,h)
bind(model['mutableCargoTestBuildOutput'],model['currentExecutableSha256'])
assert used_aliases==set(aliases)
assert checks==port['scopedAuditCases']==141 and controls==port['detachedFalseExecutionRejections']==918
assert port['directOriginalHarnessCaseExecutions']==127 and port['nestedOriginalReplayHelperExecutions']==4 and port['additionalTargetedDefaultNativeUnitProcesses']==2
assert port['scopedNativeTestProcesses']==127+4+2==133
assert port['directOriginalHarnessExecutionsEligibleForScopedOriginalOutcomes']==125 and port['diagnosticOnlyOriginalHarnessExecutions']==2
by_path={}
for p,h in bindings:by_path.setdefault(p,set()).add(h)
assert {p for p,values in by_path.items() if len(values)>1}=={str((ROOT/layer['source']).resolve()),str((ROOT/model['source']).resolve()),str(Path(model['mutableCargoTestBuildOutput']).resolve())}
scripts=['scripts/engine/'+name+'-r16-original-resource-scenes.py' for name in ['prepare','run','check','record']]+['scripts/engine/check-r16-original-resource-scenes-v2.py','scripts/engine/verify-r16-original-resource-scenes-record.py']
for p in scripts:ast.parse((ROOT/p).read_text(encoding='utf8'),filename=p)
result=dict(status='PASS_RECORD_INTEGRITY_AND_EXPLICIT_SOURCE_EPOCHS_ONLY',mirrors=27,PythonSyntaxChecks=6,verifiedUniqueInputPaths=len(by_path),verifiedUniquePathHashBindings=len(bindings),explicitPriorSourceAndExecutableAliases=4,
    selectedOriginalIdentities=107,latestSelectedNativePassed=104,unresolvedOriginalNativeFailures=3,originalCasesWithNoSelectedNamedExecution=5,currentByteBoundOriginalIdentities=32,priorSourceEpochOriginalIdentities=75,
    directOriginalHarnessExecutions=127,nestedHelpers=4,additionalTargetedDefaultUnitProcesses=2,totalScopedNativeTestProcesses=133,scopedAuditCases=checks,detachedFalseExecutionControls=controls,
    currentSourceOriginalSceneFullCasePassed=True,original677TestIdentitiesAnd4234SourceMacrosPreserved=True,oneErrorContextSourceChange=True,sixNewCurrentSourceOriginalMeshBindingCasesPassed=True,sevenNewCurrentSourceOriginalMorphCasesPassed=True,sevenNewCurrentSourceOriginalAnimationCatalogCasesPassed=True,fiveNewCurrentSourceOriginalSocketLightingCasesPassed=True,twoOriginalResourceSceneIdentitiesFourProcessesPassed=True,threeOriginalAudioImageTestsPassed=True,currentSdkFreshExportsPassed=True,originalDispatchTimestampTestPassed=True,debugOpt3ScopeExplicit=True,pointOutputCollectionFailureRecoveredWithoutNativeReruns=True,twoPreparationCollectorFailuresPreserved=True,productReleasePlayerUnchanged=True,globalCurrentSourceQualification='NOT_RUN',
    formalProgress=33,R17OwnerApproval=None,fixtureBudgetOwnerApproval=None,physicalSecondOutput='DEFERRED_NOT_RUN',StudioMemoryLeakRootCause='UNRESOLVED',qualification='NOT_RUN',formalAdmission=False)
with (HERE/'post-write-verification.json').open('x',encoding='utf8') as f:json.dump(result,f,indent=2)
print(json.dumps(result))
