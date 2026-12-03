type Extension = { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number };
type Work = { outputs: number; chunks: number; outputBytes: number; firstGatherBytes: number };
type Row = Work & { ordinal: number; beginMs: number; endMs?: number; fenceId?: number;
  resultAtMs?: number; nanoseconds?: number; status: 'ACTIVE'|'PENDING'|'MEASURED'|'CANCELED'|'INVALID' };
type Handle = { gl: WebGL2RenderingContext; ext: Extension; query: WebGLQuery; row: Row; ended: boolean };

/** Diagnostic-only GPU interval. No timer, fence poll, blocking wait or scene publication. */
export class ControllerGpuTimelineObserver {
  private enabled = false;
  private started = false;
  private status: 'NOT_STARTED'|'COLLECTING'|'MEASURED'|'UNAVAILABLE'|'INVALID' = 'NOT_STARTED';
  private rows: Row[] = [];
  private errors: string[] = [];
  private live = new Set<Handle>();
  private lastEnded = new WeakMap<WebGL2RenderingContext, Handle>();
  private created = 0;
  private deleted = 0;
  private availabilityChecks = 0;
  private readonly now: () => number;
  constructor(now: () => number = () => performance.now()) { this.now = now; }
  start() {
    if (this.started) throw Error('GPU_TIMELINE_ALREADY_STARTED');
    this.started = true; this.enabled = true; this.status = 'COLLECTING';
  }
  private remove(handle: Handle) {
    if (!this.live.delete(handle)) return;
    if (!handle.ended && handle.gl.getQuery(handle.ext.TIME_ELAPSED_EXT, handle.gl.CURRENT_QUERY) === handle.query)
      handle.gl.endQuery(handle.ext.TIME_ELAPSED_EXT);
    handle.gl.deleteQuery(handle.query); this.deleted++;
  }
  private invalid(reason: string) {
    this.status = 'INVALID'; this.enabled = false;
    if (this.errors.length < 16) this.errors.push(reason);
    for (const handle of this.live) { handle.row.status = 'INVALID'; this.remove(handle); }
    this.lastEnded = new WeakMap();
  }
  begin(gl: WebGL2RenderingContext, work: Work): Handle | undefined {
    if (!this.enabled) return undefined;
    const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as Extension | null;
    if (!ext) { this.status = 'UNAVAILABLE'; this.enabled = false; return undefined; }
    if (gl.isContextLost() || gl.getParameter(ext.GPU_DISJOINT_EXT)) { this.invalid('GPU_TIMELINE_DISJOINT_OR_LOST'); return undefined; }
    if (this.rows.length >= 1024 || this.live.size >= 16) { this.invalid('GPU_TIMELINE_CAPACITY'); return undefined; }
    if (gl.getQuery(ext.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) { this.invalid('GPU_TIMELINE_TARGET_BUSY'); return undefined; }
    if (!Object.values(work).every(n => Number.isSafeInteger(n) && n > 0)) { this.invalid('GPU_TIMELINE_WORK'); return undefined; }
    const query = gl.createQuery();
    if (!query) { this.invalid('GPU_TIMELINE_ALLOCATION'); return undefined; }
    const row: Row = { ...work, ordinal: this.rows.length + 1, beginMs: this.now(), status: 'ACTIVE' };
    const handle = { gl, ext, query, row, ended: false };
    this.rows.push(row); this.live.add(handle); this.created++;
    gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
    return handle;
  }
  end(handle: Handle | undefined) {
    if (!handle || !this.live.has(handle)) return;
    const { gl, ext, query, row } = handle;
    if (handle.ended || gl.isContextLost() || gl.getParameter(ext.GPU_DISJOINT_EXT) || gl.getQuery(ext.TIME_ELAPSED_EXT, gl.CURRENT_QUERY) !== query) {
      this.invalid('GPU_TIMELINE_END_OWNERSHIP'); return;
    }
    gl.endQuery(ext.TIME_ELAPSED_EXT); handle.ended = true;
    row.endMs = this.now(); row.status = 'PENDING'; this.lastEnded.set(gl, handle);
  }
  fence(gl: WebGL2RenderingContext, fenceId: number) {
    const handle = this.lastEnded.get(gl);
    if (!handle || handle.row.fenceId !== undefined || !this.enabled) return;
    if (!Number.isSafeInteger(fenceId) || fenceId < 1) { this.invalid('GPU_TIMELINE_FENCE_ID'); return; }
    handle.row.fenceId = fenceId;
  }
  poll(gl: WebGL2RenderingContext) {
    if (!this.enabled) return;
    for (const handle of this.live) {
      if (handle.gl !== gl || !handle.ended) continue;
      if (gl.isContextLost() || gl.getParameter(handle.ext.GPU_DISJOINT_EXT)) { this.invalid('GPU_TIMELINE_DISJOINT_OR_LOST'); return; }
      this.availabilityChecks++;
      if (!gl.getQueryParameter(handle.query, gl.QUERY_RESULT_AVAILABLE)) continue;
      const ns: unknown = gl.getQueryParameter(handle.query, gl.QUERY_RESULT);
      if (typeof ns !== 'number' || !Number.isFinite(ns) || ns < 0 || handle.row.fenceId === undefined) {
        this.invalid('GPU_TIMELINE_RESULT_INVALID'); return;
      }
      handle.row.nanoseconds = ns; handle.row.resultAtMs = this.now(); handle.row.status = 'MEASURED'; this.remove(handle);
    }
  }
  cancel(handle: Handle | undefined) {
    if (!handle) return;
    if (handle.row.status !== 'INVALID') handle.row.status = 'CANCELED';
    this.remove(handle);
  }
  stop() {
    if (!this.started) throw Error('GPU_TIMELINE_NOT_STARTED');
    for (const gl of new Set([...this.live].map(handle => handle.gl))) this.poll(gl);
    this.enabled = false;
    // Pending/active rows remain explicit; their queries are still retired.
    for (const handle of this.live) this.remove(handle);
    this.lastEnded = new WeakMap();
    if (this.status === 'COLLECTING') this.status = 'MEASURED';
  }
  report() {
    return { version: 'n08-controller-gpu-timeline/1', status: this.status, rows: this.rows.map(row => ({ ...row })),
      errors: [...this.errors], created: this.created, deleted: this.deleted, live: this.live.size, availabilityChecks: this.availabilityChecks,
      scope: 'GPU_DEFORMATION_AND_FIRST_GATHER_COMMAND_INTERVAL_NOT_FULL_FRAME' };
  }
}
