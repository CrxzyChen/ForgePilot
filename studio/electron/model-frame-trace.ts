type TraceEvent = {
  name: string;
  ts: number;
  pid: number;
  tid: number;
  ph: string;
};

/** An isolated one-window trace, bounded by renderer markers; timestamps are microseconds. */
export function summarizeModelFrameTrace(
  events: TraceEvent[],
  rendererPid: number,
) {
  const marker = (name: string) => {
    const matches = events.filter(
      (event) => event.name === name && event.pid === rendererPid,
    );
    if (matches.length !== 1 || !Number.isFinite(matches[0].ts))
      throw new Error(`Expected one renderer marker: ${name}`);
    return matches[0].ts;
  };
  const start = marker('p36-group-start'),
    end = marker('p36-group-end');
  if (end <= start) throw new Error('Invalid gesture trace interval');
  const series = (name: string, pid?: number) => {
    const samples = events.filter(
      (event) =>
        event.name === name &&
        event.ph === 'I' &&
        event.ts >= start &&
        event.ts <= end &&
        (pid === undefined || event.pid === pid),
    );
    if (new Set(samples.map((event) => `${event.pid}:${event.tid}`)).size !== 1)
      throw new Error(`Missing or ambiguous trace stream: ${name}`);
    const timestamps = [...new Set(samples.map((event) => event.ts))].sort(
      (a, b) => a - b,
    );
    if (timestamps.length < 20) throw new Error(`Too few frames: ${name}`);
    const intervalsMs = timestamps
      .slice(1)
      .map((value, index) => (value - timestamps[index]) / 1000);
    const sorted = [...intervalsMs].sort((a, b) => a - b);
    return {
      frames: timestamps.length,
      intervalP95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1],
      timestamps,
      intervalsMs,
    };
  };
  return {
    start,
    end,
    rendererPid,
    draw: series('DrawFrame', rendererPid),
    display: series('Display::FrameDisplayed'),
  };
}
