/** Diagnostic admission for the first PNG read. It never proves visible pixels. */
export function inputPublicationGate(sample,expected){
 if(sample.version!=='n08-input-publication-gate/1')throw Error('INPUT_PUBLICATION_OBSERVER_MISSING');
 if(sample.status!=='running')throw Error('INPUT_PUBLICATION_RUNTIME_STOPPED');
 if(sample.sessionId!==expected.sessionId||sample.generation!==expected.generation)throw Error('INPUT_PUBLICATION_STALE_SESSION');
 if(sample.resourceError!==null)throw Error('INPUT_PUBLICATION_RESOURCE_ERROR');
 const c=sample.commit;if(c===null)return{ready:false};
 if(c.sessionId!==expected.sessionId||c.generation!==expected.generation||c.auditId!==expected.auditId)throw Error('INPUT_PUBLICATION_STALE_COMMIT');
 if(!Number.isSafeInteger(c.sequence)||c.sequence<0||!Number.isSafeInteger(c.tick)||c.tick<0)throw Error('INPUT_PUBLICATION_INVALID_COMMIT');
 if(c.sequence<expected.sequence)return{ready:false};
 if(c.sequence!==expected.sequence)throw Error('INPUT_PUBLICATION_UNEXPECTED_SEQUENCE');
 if(c.tick<=expected.ackTick)throw Error('INPUT_PUBLICATION_INVALID_COMMIT_TICK');
 if(sample.renderTick===null)return{ready:false};
 if(typeof sample.renderTick!=='string'||!/^\d+$/.test(sample.renderTick))throw Error('INPUT_PUBLICATION_INVALID_RENDER_TICK');
 const renderTick=Number(sample.renderTick);if(!Number.isSafeInteger(renderTick))throw Error('INPUT_PUBLICATION_INVALID_RENDER_TICK');
 return{ready:renderTick>=c.tick,commitTick:c.tick,renderTick,sequence:c.sequence};
}
