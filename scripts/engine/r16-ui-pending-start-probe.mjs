import { NativeUiViewV2 } from '../../studio/electron/renderer/native-ui-view-v2.ts';
import { NATIVE_UI_FONT_V2 } from '../../studio/contracts/native-ui-resources-v2.ts';

const assert = (condition, message) => {
  if (!condition) throw Error(message);
};
const messages = (error) =>
  error instanceof AggregateError
    ? error.errors.flatMap(messages)
    : [error?.message ?? String(error)];
window.runCleanup = async (kind, fixture) => {
  const events = [],
    failures = [];
  const root = document.querySelector('#view');
  const publication = fixture.publication;
  const summary = {
    version: 'native-ui-view/2',
    token: publication.token,
    source: {
      source: 'ui/main.json',
      sha256: publication.documentSha256,
      bytes: 1,
    },
    nodes: publication.updates.map(({ id, kind, text_style, image }) => ({
      id,
      kind,
      text_style,
      image,
    })),
    font: NATIVE_UI_FONT_V2,
    images: [fixture.image],
    observeWork: false,
  };
  let release,
    entered = false,
    closeCalls = 0,
    subscriptions = 0,
    bitmapCloses = 0;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  const pause = async () => {
    entered = true;
    events.push('pending');
    await held;
    events.push('settled');
  };
  const bitmap = window.createImageBitmap.bind(window);
  if (kind === 'image-decode')
    window.createImageBitmap = async (...args) => {
      const value = await bitmap(...args);
      const close = value.close.bind(value);
      value.close = () => {
        bitmapCloses++;
        close();
      };
      await pause();
      return value;
    };
  let callback;
  const api = {
    async nativeUiResource(_project, token, id) {
      const font = id === summary.font.id;
      if (kind === 'startup-read-failure')
        throw Error('CONTROLLED_STARTUP_READ');
      if (
        (font && ['font-read', 'native-close-failure'].includes(kind)) ||
        (!font && kind === 'image-read')
      )
        await pause();
      const response = await fetch(font ? './font.ttf' : './image.png');
      return {
        ok: true,
        value: {
          token,
          kind: font ? 'font' : 'image',
          mime: font ? 'font/ttf' : 'image/png',
          metadata: font ? summary.font : fixture.image,
          bytes: new Uint8Array(await response.arrayBuffer()),
        },
      };
    },
    async nativeUiFontVerification() {
      throw Error('Unexpected warm path');
    },
    async subscribeNativeUi(_project, _token, listener) {
      subscriptions++;
      callback = listener;
      if (['subscription', 'subscription-release-failure'].includes(kind))
        await pause();
      return () => {
        subscriptions--;
        events.push('unsubscribe');
        if (kind === 'subscription-release-failure')
          throw Error('CONTROLLED_SUBSCRIPTION_RELEASE');
      };
    },
    async nativeUi(_project, name) {
      if (name === 'runtime.ui.close') {
        closeCalls++;
        events.push('native-close');
        if (kind === 'native-close-failure')
          throw Error('CONTROLLED_NATIVE_CLOSE');
        return { ok: true, value: {} };
      }
      if (name === 'runtime.ui.snapshot') {
        if (kind === 'snapshot') await pause();
        callback(publication);
        return { ok: true, value: {} };
      }
      throw Error('Unexpected command ' + name);
    },
  };
  const view = new NativeUiViewV2(
    root,
    'controlled-pending-start',
    summary,
    {
      deliver() {},
      resetGameInput() {},
      failed(error) {
        failures.push(messages(error));
      },
    },
    api,
  );
  const starting = view.start().then(
    () => [],
    (error) => messages(error),
  );
  let closeDone = false,
    closing,
    pending;
  try {
    if (kind === 'startup-read-failure') {
      const startErrors = await starting;
      await view.dispose();
      const work = view.work;
      const checks = [
        [
          JSON.stringify(startErrors) ===
            JSON.stringify(['CONTROLLED_STARTUP_READ']),
          'original startup failure retained',
        ],
        [
          closeCalls === 1 && work.closed && work.resources.closed,
          'startup failure cleanup completes without a disposal cycle',
        ],
        [
          subscriptions === 0 &&
            root.children.length === 0 &&
            work.resources.sharedFont.registeredOwners === 0,
          'no late owners',
        ],
      ].map(([ok, id]) => ({ id, status: ok ? 'PASS' : 'FAIL' }));
      return {
        kind,
        status: checks.every((c) => c.status === 'PASS') ? 'PASS' : 'FAIL',
        checks,
        startErrors,
        work,
        events,
      };
    }
    for (let i = 0; i < 500 && !entered; i++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert(entered, 'pending operation was not reached');
    const first = view.dispose();
    const second = view.dispose();
    closing = first.then(
      () => {
        closeDone = true;
        return [];
      },
      (error) => {
        closeDone = true;
        return messages(error);
      },
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    pending = {
      closeDone,
      closeCalls,
      samePromise: first === second,
      work: view.work,
    };
    release();
    const [startErrors, closeErrors] = await Promise.all([starting, closing]);
    const work = view.work;
    const expected =
      kind === 'native-close-failure'
        ? ['CONTROLLED_NATIVE_CLOSE']
        : kind === 'subscription-release-failure'
          ? ['CONTROLLED_SUBSCRIPTION_RELEASE']
          : [];
    const checks = [
      [pending.samePromise, 'single disposal promise'],
      [
        pending.closeCalls === 1 && closeCalls === 1,
        'native close begins before initialization settles exactly once',
      ],
      [!pending.closeDone, 'terminal acknowledgement waits for initialization'],
      [startErrors.length > 0, 'canceled startup never succeeds'],
      [
        JSON.stringify(closeErrors) === JSON.stringify(expected),
        'late cleanup failures remain visible',
      ],
      [
        work.closed &&
          work.resources.closed &&
          !work.resources.ready &&
          !work.resources.fontRegistered &&
          work.resources.images === 0 &&
          work.resources.decodedBytes === 0 &&
          work.resources.sharedFont.registeredOwners === 0,
        'resources retired after settling',
      ],
      [
        root.children.length === 0 &&
          subscriptions === 0 &&
          work.sequence === null,
        'subscription and surface retired',
      ],
      [
        kind !== 'image-decode' || bitmapCloses === 1,
        'late actual bitmap closed exactly once',
      ],
    ].map(([ok, id]) => ({ id, status: ok ? 'PASS' : 'FAIL' }));
    return {
      kind,
      status: checks.every((c) => c.status === 'PASS') ? 'PASS' : 'FAIL',
      checks,
      pending,
      work,
      startErrors,
      closeErrors,
      events,
      failures,
      bitmapCloses,
      subscriptions,
    };
  } finally {
    release();
    await starting;
    await closing;
    window.createImageBitmap = bitmap;
  }
};
