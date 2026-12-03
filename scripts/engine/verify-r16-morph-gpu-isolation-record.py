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
selected={(r['target'],r['name']) for r in port['selectedOriginalIgnoredIdentities']};assert len(selected)==port['selectedOriginalIgnoredIdentityCount']==112
assert selected=={(r['target'],r['name']) for r in ledger}
assert port['passedOriginalIgnoredIdentityCount']==109 and port['remainingWithoutSelectedCurrentNamedExecution']==0
assert [r['name'] for r in port['failedOriginalIgnoredIdentities']]==['animation_revision_test::animation_revision_closure_preserves_unaffected_resources','animation_node_residency_test::node_residency_pixels_work_and_validation','animation_draw::tests::renders_morph']
assert port['currentByteBoundOriginalIgnoredIdentityCount']==37 and port['priorSourceEpochOriginalIgnoredIdentityCount']==75
assert port['originalDefaultSuiteAndIgnoreAttributesUnchanged'] is True and port['qualification']=='NOT_RUN' and port['formalAdmission'] is False
assert port['physicalSecondOutput']=='DEFERRED_NOT_RUN'

morph_gpu=port['morphAlternateGpuDiagnostic']
assert port['receipts'][-1]==morph_gpu['receipt']
assert morph_gpu['status']=='PASS_MORPH_ALTERNATE_ADAPTER_EVIDENCE_AUDIT_ONLY' and morph_gpu['nativeDiagnosticStatus']=='PASS'
assert morph_gpu['diagnosticOnly'] is True and morph_gpu['priorSourceEpoch'] is True and morph_gpu['selectedDefaultOriginalOutcome']=='FAIL'
assert morph_gpu['selectedOriginalOutcomesChanged'] is False and morph_gpu['originalNvidiaFailurePreserved'] is True
assert morph_gpu['scopedAuditCaseCount']==5 and morph_gpu['detachedControlCount']==9 and morph_gpu['nativeProcessCount']==1
assert len(morph_gpu['nativeOutcomes'])==1 and morph_gpu['nativeOutcomes'][0]['status']=='PASS' and morph_gpu['nativeOutcomes'][0]['exitCode']==0
assert morph_gpu['testExecutableSha256']==model['priorExecutableSha256']
assert morph_gpu['testExecutableSha256']=='b32fb874ac2cf4d5ce73b657d919c610a3015242ac16c2a5745a370bc08d3c74'
assert len(morph_gpu['explicitPriorSourceAliases'])==1
alias=morph_gpu['explicitPriorSourceAliases'][0]
assert alias['source']==str(ROOT/model['source']) and alias['snapshot']==str(ROOT/model['beforeSnapshot']) and alias['sha256']==model['beforeSha256']
assert digest(alias['snapshot'])==alias['sha256']
assert len(morph_gpu['actualAdapterRaw'])==13 and all('Intel(R) Iris(R) Xe Graphics' in r and 'IntegratedGpu' in r and 'Vulkan' in r for r in morph_gpu['actualAdapterRaw'])
assert morph_gpu['independentByteIdenticalCopies']==17 and morph_gpu['originalTolerance']==dict(meanAbsoluteChannelError=0.1,fractionOverTwo=0.005)
assert morph_gpu['nativeAssertionsOraclesAndThresholdsUnchanged'] is True and morph_gpu['historicalWebglAdapterProvenance']=='UNKNOWN'
assert morph_gpu['historicalProjectSdkAdmission'] is False and morph_gpu['productChanged'] is False
assert morph_gpu['productRebuilt'] is False and morph_gpu['productReleaseRebuilt'] is False and morph_gpu['additionalNativeExecutions']==0
assert morph_gpu['originalCriteriaOracleAndBudgetsUnchanged'] is True and morph_gpu['qualification']=='NOT_RUN' and morph_gpu['formalAdmission'] is False
assert morph_gpu['StudioMemoryLeakRootCause']=='UNRESOLVED' and morph_gpu['StudioMainPassGpuQualification']==morph_gpu['currentSourceQualification']=='NOT_RUN'
assert [r['name'] for r in morph_gpu['measurements']]==['rest','morph-motion','expression-blink','expression-smile','expression-jaw-open']
smile=morph_gpu['measurements'][3]
assert smile['nvidiaVersusHistoricalWebgl']['meanAbsoluteChannelError']==0.1057080078125
assert smile['irisVersusHistoricalWebgl']['meanAbsoluteChannelError']==0.0976220703125
assert smile['irisVersusSameBinaryNvidia']['differingRgbaPixels']==20235 and smile['irisVersusSameBinaryNvidia']['differingRgbaChannels']==23070
assert smile['irisVersusSameBinaryNvidia']['maximumChannelDelta']==5
for row in morph_gpu['measurements']:
    assert row['irisVersusHistoricalWebgl']['meanAbsoluteChannelError']<=0.1 and row['irisVersusHistoricalWebgl']['fractionOverTwo']<=0.005
    for values in [v for v in row.values() if isinstance(v,dict)]:
        hist=values['absoluteChannelDeltaHistogram'];assert len(hist)==256 and sum(hist)==640*480*4
        assert sum(i*c for i,c in enumerate(hist))/sum(hist)==values['meanAbsoluteChannelError']
        assert sum(hist[3:])/sum(hist)==values['fractionOverTwo']
        assert sum(hist)-hist[0]==values['differingRgbaChannels']
assert morph_gpu['completeNativeReport']['passed'] is True and len(morph_gpu['completeNativeReport']['expressions'])==3
prior_port=read(HERE/Path(record['documents'][0]).name)['currentOriginalRustIgnoredExecutions']
for key in ['selectedOriginalIgnoredIdentities','failedOriginalIgnoredIdentities','selectedOriginalIgnoredIdentityCount','passedOriginalIgnoredIdentityCount','remainingWithoutSelectedCurrentNamedExecution','currentByteBoundOriginalIgnoredIdentityCount','priorSourceEpochOriginalIgnoredIdentityCount','directOriginalHarnessExecutionsEligibleForScopedOriginalOutcomes']:
    assert port[key]==prior_port[key]
assert port['strictAlternateGpuDiagnosticHarnessExecutions']==2

exports=port['exportProjectSupplement'];animation=port['animationProjectionSupplement']
for supplemental,count,newids,controls in [(exports,5,4,39),(animation,1,1,14)]:
    assert supplemental['currentExecutableSha256']==model['currentExecutableSha256'] and supplemental['currentSourceInputCount']==1682
    assert supplemental['newCurrentByteBoundSelectedOriginalIdentities']==newids and supplemental['currentByteBoundSelectedOriginalIdentities']==37
    assert supplemental['priorSourceEpochOriginalIdentities']==75 and supplemental['compilerProfile']==model['compilerProfile'] and supplemental['buildProfile']=='debug'
    assert len(supplemental['nativeOutcomes'])==supplemental['nativeProcessCount']==count
    assert all(c['status']==c['nativeHarnessStatus']=='PASS' and c['exitCode']==0 and not c['timedOut'] for c in supplemental['nativeOutcomes'])
    assert len({c['id'] for c in supplemental['nativeOutcomes']})==newids
    assert supplemental['sourceTestIdentitiesRetained']==677 and supplemental['sourceMacroAssertionsRetained']==4234
    assert supplemental['installedSdkTemplateVersion']=='2.0.0-preview.10'
    assert supplemental['historicalProjectCopied'] is False and supplemental['currentCompilerAdmissionObserved'] is True
    assert supplemental['scopedAuditCaseCount']==5 and supplemental['detachedControlCount']==controls
    assert supplemental['additionalNativeExecutions']==0 and supplemental['productRebuilt'] is False and supplemental['productReleaseRebuilt'] is False
    assert supplemental['originalCriteriaOracleAndBudgetsUnchanged'] is True and supplemental['default112IgnoresUnchanged'] is True
    assert supplemental['StudioMemoryLeakRootCause']=='UNRESOLVED' and supplemental['qualification']=='NOT_RUN' and supplemental['formalAdmission'] is False
    audit=read(ROOT/supplemental['receipt']);producer=read(ROOT/supplemental['producer'])
    assert audit['nativeOutcomes']==supplemental['nativeOutcomes'] and len(audit['cases'])==5 and len(audit['controls'])==controls
    assert producer['historicalProjectCopied'] is False and producer['currentCompilerAdmissionObserved'] is True
    assert producer['originalTestIdentities']==677 and producer['retainedMacroAssertions']==4234
    for project in supplemental['freshProjects']:
        assert project['sdkVersion']=='game-sdk/2' and any(t['id']=='core:game-sdk' and t['version']=='2.0.0-preview.10' for t in project['installedTemplates'])
        assert digest(project['installedSdkDeclaration']['path'])==project['installedSdkDeclaration']['sha256']
assert port['receipts'][-3]==exports['receipt'] and port['receipts'][-2]==animation['receipt']
assert exports['status']=='PASS_ORIGINAL_SCENE_SAVE_RESOURCE_UI_EXPORT_EVIDENCE_ONLY'
assert exports['originalHistoricalTestBodyCount']==4 and exports['originalHistoricalBodyMacros']==52
assert len(exports['freshProjects'])==4 and len(exports['actualAdapterRaw'])==4
assert exports['fullStoredStateEqual'] is True and exports['completeContinuationEqual'] is True
assert exports['exactSavedFrameRgbaPair']==dict(width=256,height=256,bluePixels=1567,equal=True)
assert len(exports['resourceReport']['cycles'])==100 and exports['resourceFinalGreenPixels']==1596
assert exports['ownedBudgetReport']['staticAssetBytes']==exports['ownedBudgetReport']['narrowBudgetRejected']==392
assert exports['ownedBudgetReport']['instanceBytes']==296 and exports['ownedBudgetReport']['ownedResourceBytes']==exports['ownedBudgetReport']['exactOwnedBudgetAccepted']==688
assert exports['ownedBudgetReport']['oneExtraByteRejected'] is True and exports['ownedBudgetReport']['releasedOwnedBytes']==exports['ownedBudgetReport']['releasedStaticBytes']==0
assert exports['uiExpectedTextBranchExecuted'] is True and exports['uiNestedSceneHashRejectionBranchExecuted'] is True
assert exports['rawUiStateStream']=='NOT_EXPORTED' and exports['actualOrdinaryWindowAndInput']=='NOT_RUN'
assert exports['currentOwnedBudgetHelper']=='FULL_CURRENT_SOURCE_BOUND_OUTSIDE_HISTORICAL_BODY_MACROS'
assert exports['physicalSecondOutput']=='DEFERRED_NOT_RUN'
audit=read(ROOT/exports['receipt']);raw=read(ROOT/exports['immutableRawAudit']);expected=copy.deepcopy(audit)
for key in ['projectionOfImmutableAudit','projectionNativeReruns','preservedPreparationFailure']:expected.pop(key)
export_failure=read(exports['preservedPreparationFailure'])
for p in [str(ROOT/exports['immutableRawAudit']),exports['preservedPreparationFailure']]:expected['hashes'].pop(p)
for key in ['originalProducer','correctedProducer','originalAuditor','correctedAuditor','originalPreparationScript','correctedPreparationScript','originalContract','stderr','originalFixtureFactory']:
    assert digest(export_failure[key])==export_failure[key+'Sha256']
    if export_failure[key] not in raw['hashes']:expected['hashes'].pop(export_failure[key])
assert expected==raw and audit['projectionNativeReruns']==0
assert digest(exports['preservedPreparationFailure'])==exports['preservedPreparationFailureSha256']
assert export_failure['nativeProcesses']==export_failure['originalNativeTestExecutions']==export_failure['auditExecutions']==0
assert export_failure['producerExitCode']==1 and export_failure['productChange'] is False and export_failure['fixtureOracleBudgetThresholdsChanged'] is False
assert animation['status']=='PASS_ORIGINAL_CURRENT_ANIMATION_CLOCK_FRAME_PARITY_EVIDENCE_ONLY'
assert animation['originalHistoricalTestBodyCount']==1 and animation['originalHistoricalBodyMacros']==4
assert len(animation['freshProjects'])==3 and animation['neutralCopyCount']==25 and len(animation['actualAdapterRaw'])==24
assert len(animation['exactCurrentSourceFramePairs'])==12 and all(p['equal'] for p in animation['exactCurrentSourceFramePairs'])
assert animation['originalNumericPayloadTolerance']==1e-12 and animation['originalPausedLeftHalfPixels']==38400
assert animation['motions']==[dict(materials=m,differingRgbaPixels=687,pausedLeftHalfExact=True) for m in [1,4,8]]
assert animation['runtimeFixtureProducerActorCount']==3 and animation['fixtureProducerActorsExcludedFromOriginalNativeProcessCount'] is True
for actor in animation['runtimeFixtureProducerActors']:
    assert actor['pidAfterClose']==actor['pid'] and actor['pidAbsentAfterClose'] is True and actor['sourceTicks']==20 and actor['persistenceAtTick5']=='SAVE_AND_LOAD_PASSED'
    assert actor['conversionDeltas']==[dict(tick=t,delta=actor['materials'] if t in [2,4,6,8] else 0) for t in range(20)]
assert animation['actualStudioElectronWindow']=='NOT_RUN' and animation['controller3']=='NOT_IMPLEMENTED_UNAVAILABLE'
anim_failure=read(animation['preservedAuditFailure']);assert digest(animation['preservedAuditFailure'])==animation['preservedAuditFailureSha256']
assert anim_failure['auditExitCode']==1 and anim_failure['nativeTestPasses']==1 and anim_failure['nativeReruns']==0
assert anim_failure['originalNativeOutcomesUnchanged'] is True and anim_failure['productFixtureOracleBudgetThresholdsChanged'] is False
for key in ['originalAuditor','correctedAuditor','originalContract','nativeReceipt','fixtureProducer']:assert digest(anim_failure[key])==anim_failure[key+'Sha256']
old_audit=Path(anim_failure['originalAuditor']).read_text(encoding='utf8');new_audit=Path(anim_failure['correctedAuditor']).read_text(encoding='utf8')
assert new_audit==old_audit.replace("actor['pidAfterClose'] is None","actor['pidAfterClose'] == actor['pid']")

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
assert port['receipts'][-4]==resources['receipt']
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
assert port['receipts'][-5]==audio['receipt']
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
assert port['receipts'][-6]==skin['receipt']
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
assert port['receipts'][-7]==socket['receipt'] and read(ROOT/socket['receipt'])['nativeOutcomes']==socket['nativeOutcomes']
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
assert port['receipts'][-8]==catalog['receipt'] and read(ROOT/catalog['receipt'])['nativeOutcomes']==catalog['nativeOutcomes']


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
assert port['receipts'][-9]==morph['receipt'] and read(ROOT/morph['receipt'])['nativeOutcomes']==morph['nativeOutcomes']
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
assert port['receipts'][-10]==mesh['receipt'] and read(ROOT/mesh['receipt'])['nativeOutcomes']==mesh['nativeOutcomes']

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
assert len(port['receipts'])==33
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
assert checks==port['scopedAuditCases']==156 and controls==port['detachedFalseExecutionRejections']==980
assert port['directOriginalHarnessCaseExecutions']==134 and port['nestedOriginalReplayHelperExecutions']==4 and port['additionalTargetedDefaultNativeUnitProcesses']==2
assert port['scopedNativeTestProcesses']==134+4+2==140
assert port['directOriginalHarnessExecutionsEligibleForScopedOriginalOutcomes']==131 and port['diagnosticOnlyOriginalHarnessExecutions']==3
by_path={}
for p,h in bindings:by_path.setdefault(p,set()).add(h)
assert {p for p,values in by_path.items() if len(values)>1}=={str((ROOT/layer['source']).resolve()),str((ROOT/model['source']).resolve()),str(Path(model['mutableCargoTestBuildOutput']).resolve())}
scripts=['scripts/engine/'+name+'-r16-original-resource-scenes.py' for name in ['prepare','run','check','record']]+['scripts/engine/check-r16-original-resource-scenes-v2.py','scripts/engine/verify-r16-original-resource-scenes-record.py']
scripts += ['scripts/engine/'+name for name in ['prepare-r16-original-export-projects.py','prepare-r16-original-export-projects-v2.py','run-r16-original-export-projects.py','check-r16-original-export-projects.py','check-r16-original-export-projects-v2.py','prepare-r16-original-animation-projection.py','run-r16-original-animation-projection.py','check-r16-original-animation-projection.py','check-r16-original-animation-projection-v2.py','record-r16-original-export-animation.py','verify-r16-original-export-animation-record.py']]
scripts += ['scripts/engine/'+name+'-r16-morph-gpu-isolation.py' for name in ['prepare','run','check','record']]+['scripts/engine/verify-r16-morph-gpu-isolation-record.py']
assert len(set(scripts))==22
for p in scripts:ast.parse((ROOT/p).read_text(encoding='utf8'),filename=p)
result=dict(status='PASS_RECORD_INTEGRITY_AND_EXPLICIT_SOURCE_EPOCHS_ONLY',mirrors=27,PythonSyntaxChecks=22,verifiedUniqueInputPaths=len(by_path),verifiedUniquePathHashBindings=len(bindings),explicitPriorSourceAndExecutableAliases=4,
    selectedOriginalIdentities=112,latestSelectedNativePassed=109,unresolvedOriginalNativeFailures=3,originalCasesWithNoSelectedNamedExecution=0,currentByteBoundOriginalIdentities=37,priorSourceEpochOriginalIdentities=75,
    directOriginalHarnessExecutions=134,nestedHelpers=4,additionalTargetedDefaultUnitProcesses=2,totalScopedNativeTestProcesses=140,scopedAuditCases=checks,detachedFalseExecutionControls=controls,
    currentSourceOriginalSceneFullCasePassed=True,original677TestIdentitiesAnd4234SourceMacrosPreserved=True,oneErrorContextSourceChange=True,sixNewCurrentSourceOriginalMeshBindingCasesPassed=True,sevenNewCurrentSourceOriginalMorphCasesPassed=True,sevenNewCurrentSourceOriginalAnimationCatalogCasesPassed=True,fiveNewCurrentSourceOriginalSocketLightingCasesPassed=True,twoOriginalResourceSceneIdentitiesFourProcessesPassed=True,finalFiveOriginalIdentitiesSixProcessesPassed=True,allOriginalLedgerIdentitiesHaveSelectedNamedOutcomes=True,originalAnimationAuditFailurePreserved=True,sameBinaryMorphAlternateGpuDiagnosticPassed=True,defaultNvidiaMorphFailureRetained=True,threeOriginalAudioImageTestsPassed=True,currentSdkFreshExportsPassed=True,originalDispatchTimestampTestPassed=True,debugOpt3ScopeExplicit=True,pointOutputCollectionFailureRecoveredWithoutNativeReruns=True,twoPreparationCollectorFailuresPreserved=True,productReleasePlayerUnchanged=True,globalCurrentSourceQualification='NOT_RUN',
    formalProgress=33,R17OwnerApproval=None,fixtureBudgetOwnerApproval=None,physicalSecondOutput='DEFERRED_NOT_RUN',StudioMemoryLeakRootCause='UNRESOLVED',qualification='NOT_RUN',formalAdmission=False)
with (HERE/'post-write-verification.json').open('x',encoding='utf8') as f:json.dump(result,f,indent=2)
print(json.dumps(result))
