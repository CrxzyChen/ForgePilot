import { ModelDraftSession, type ModelDraftRequest } from '../../model/model-draft-session.ts';
import { ModelDocumentError } from '../../contracts/model-error.ts';
const session = new ModelDraftSession();
self.onmessage = (
  event: MessageEvent<{
    id: number;
    request?: ModelDraftRequest;
    close?: string;
  }>,
) => {
  const { id, request, close } = event.data;
  if (close) {
    session.close(close);
    return;
  }
  try {
    if (!request) throw new Error('Missing model draft request.');
    self.postMessage({ id, result: session.transition(request) });
  } catch (error) {
    self.postMessage({
      id,
      error:
        error instanceof ModelDocumentError
          ? error.diagnostic
          : { code: 'MODEL_DRAFT_FAILED', message: String(error), path: '' },
    });
  }
};
