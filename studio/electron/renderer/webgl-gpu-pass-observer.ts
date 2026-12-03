type Row = { query: WebGLQuery; tick: number; frame: number; submissions?: number };
export type WebGlGpuPassSample = { tick: number; frame: number; submissions: number; nanoseconds: number; milliseconds: number };

/** Explicit diagnostics only. Query objects stay private to their actual context. */
export class WebGlGpuPassObserver {
  private readonly gl: WebGL2RenderingContext;
  private readonly target: number;
  private readonly disjoint: number;
  private active: Row | undefined;
  private ended: Row | undefined;
  private pending: Row[] = [];
  private samples: WebGlGpuPassSample[] = [];
  private frame = 0;
  private created = 0;
  private deleted = 0;
  private disposed = false;
  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as
      { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
    if (!ext) throw Error('STUDIO_GPU_TIMER_UNAVAILABLE');
    this.target = ext.TIME_ELAPSED_EXT; this.disjoint = ext.GPU_DISJOINT_EXT;
  }
  private checkDevice() {
    if (this.disposed) throw Error('STUDIO_GPU_TIMER_DISPOSED');
    if (this.gl.isContextLost() || this.gl.getParameter(this.disjoint)) {
      this.samples = [];
      throw Error('STUDIO_GPU_TIMER_DISJOINT_OR_DEVICE_LOST');
    }
  }
  private remove(row: Row) { this.gl.deleteQuery(row.query); this.deleted++; }
  begin(tick: number) {
    this.checkDevice();
    if (!Number.isSafeInteger(tick) || tick < 0) throw Error('STUDIO_GPU_TIMER_TICK');
    if (this.active || this.ended) throw Error('STUDIO_GPU_TIMER_FRAME_INCOMPLETE');
    this.poll();
    if (this.pending.length >= 16 || this.samples.length + this.pending.length >= 4096)
      throw Error('STUDIO_GPU_TIMER_BUDGET');
    if (this.gl.getQuery(this.target, this.gl.CURRENT_QUERY)) throw Error('STUDIO_GPU_TIMER_TARGET_BUSY');
    const query = this.gl.createQuery();
    if (!query) throw Error('STUDIO_GPU_TIMER_ALLOCATION');
    const row = { query, tick, frame: ++this.frame }; this.created++;
    try {
      this.gl.beginQuery(this.target, query);
      if (this.gl.getError() !== this.gl.NO_ERROR) throw Error('STUDIO_GPU_TIMER_BEGIN_ERROR');
      this.active = row;
    } catch (error) {
      if (this.gl.getQuery(this.target, this.gl.CURRENT_QUERY) === query) this.gl.endQuery(this.target);
      this.remove(row); throw error;
    }
  }
  end() {
    this.checkDevice(); const row = this.active;
    if (!row || this.gl.getQuery(this.target, this.gl.CURRENT_QUERY) !== row.query)
      throw Error('STUDIO_GPU_TIMER_QUERY_OWNERSHIP');
    this.gl.endQuery(this.target); this.active = undefined; this.ended = row;
    if (this.gl.getError() !== this.gl.NO_ERROR) throw Error('STUDIO_GPU_TIMER_DRAW_OR_END_ERROR');
  }
  /** Only the production renderer's successful frame validation/commit calls this. */
  present(submissions: number, commit?: () => void) {
    this.checkDevice();
    if (!this.ended || !Number.isSafeInteger(submissions) || submissions < 0)
      throw Error('STUDIO_GPU_TIMER_PRESENT_INVALID');
    commit?.();
    this.ended.submissions = submissions; this.pending.push(this.ended); this.ended = undefined;
  }
  poll() {
    try {
      this.checkDevice();
      while (this.pending.length) {
        const row = this.pending[0];
        if (!this.gl.getQueryParameter(row.query, this.gl.QUERY_RESULT_AVAILABLE)) break;
        const nanoseconds: unknown = this.gl.getQueryParameter(row.query, this.gl.QUERY_RESULT);
        if (typeof nanoseconds !== 'number' || !Number.isFinite(nanoseconds) || nanoseconds < 0)
          throw Error('STUDIO_GPU_TIMER_RESULT_INVALID');
        this.remove(row); this.pending.shift();
        this.samples.push({ tick: row.tick, frame: row.frame, submissions: row.submissions!,
          nanoseconds, milliseconds: nanoseconds / 1e6 });
      }
    } catch (error) { this.samples = []; this.abort(); throw error; }
  }
  /** Failed rendering never produces an eligible sample. */
  abort() {
    if (this.active) {
      const row = this.active;
      if (this.gl.getQuery(this.target, this.gl.CURRENT_QUERY) === row.query) this.gl.endQuery(this.target);
      this.active = undefined; this.remove(row);
    }
    if (this.ended) { const row = this.ended; this.ended = undefined; this.remove(row); }
    for (const row of this.pending) this.remove(row);
    this.pending = [];
  }
  report() {
    this.poll();
    return { samples: this.samples.map(row => ({ ...row })), pending: this.pending.length,
      active: Boolean(this.active || this.ended), created: this.created, deleted: this.deleted,
      scope: 'OPT_IN_MAIN3D_GPU_TIME_NOT_TOTAL_FRAME_CPU_OR_SCANOUT' };
  }
  dispose() { if (this.disposed) return; this.abort(); this.samples = []; this.disposed = true; }
}
