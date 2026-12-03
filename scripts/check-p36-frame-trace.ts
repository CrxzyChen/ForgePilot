import assert from 'node:assert/strict';
import { summarizeModelFrameTrace } from '../studio/electron/model-frame-trace.ts';
const event = (name: string, ts: number, pid = 1, tid = 1) => ({
  name,
  ts,
  pid,
  tid,
  ph: 'I',
});
const fixture = [
  event('p36-group-start', 1000),
  event('p36-group-end', 501000),
  ...Array.from({ length: 30 }, (_, i) => event('DrawFrame', 1000 + i * 16000)),
  ...Array.from({ length: 30 }, (_, i) =>
    event('Display::FrameDisplayed', 2000 + i * 16000, 2, 2),
  ),
  event('DrawFrame', 0),
  event('DrawFrame', 1000000),
  event('DrawFrame', 5000, 3),
];
const result = summarizeModelFrameTrace(fixture, 1);
assert.equal(result.draw.frames, 30);
assert.equal(result.draw.intervalP95Ms, 16);
assert.equal(result.display.intervalP95Ms, 16);
assert.throws(() =>
  summarizeModelFrameTrace(
    fixture.filter((e) => e.name !== 'p36-group-start'),
    1,
  ),
);
assert.throws(() =>
  summarizeModelFrameTrace(
    [...fixture, event('Display::FrameDisplayed', 3000, 4)],
    1,
  ),
);
assert.throws(() =>
  summarizeModelFrameTrace(
    fixture.filter((e) => e.name !== 'DrawFrame' || e.ts < 2000),
    1,
  ),
);
console.log(
  'PASS trace bounds, renderer identity, display stream ambiguity, sample count and microsecond conversion',
);
