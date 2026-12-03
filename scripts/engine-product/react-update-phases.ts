/** Diagnostic-only nested wall clock; no scheduler, state or rendering changes. */
export function createReactUpdatePhases(allowed: readonly string[], now = () => performance.now()) {
  const names = new Set(allowed);
  if (names.size !== allowed.length || names.size > 32) throw Error('REACT_PHASE_NAMES');
  type Token = { name: string; started: number; children: number };
  let enabled = false, finished = false, calls = 0, roots = 0, rootMs = 0;
  const stack: Token[] = [];
  const rows: Record<string, { calls: number; totalMs: number; selfMs: number; maxMs: number }> = Object.create(null);
  return {
    begin() { if (enabled || finished) throw Error('REACT_PHASE_BEGIN'); enabled = true; },
    enter(name: string): Token | undefined {
      if (!enabled) return undefined;
      if (!names.has(name) || stack.length >= 64 || ++calls > 2000000) throw Error('REACT_PHASE_BOUND');
      const started = now(); if (!Number.isFinite(started)) throw Error('REACT_PHASE_CLOCK');
      const token = { name, started, children: 0 }; stack.push(token); return token;
    },
    leave(token: Token | undefined) {
      if (token === undefined) return;
      if (!enabled || stack.at(-1) !== token) throw Error('REACT_PHASE_STACK');
      const elapsed = now() - token.started;
      if (!Number.isFinite(elapsed) || elapsed < token.children - .000001) throw Error('REACT_PHASE_CLOCK');
      stack.pop();
      const row = rows[token.name] ??= { calls: 0, totalMs: 0, selfMs: 0, maxMs: 0 };
      row.calls++; row.totalMs += elapsed; row.selfMs += Math.max(0, elapsed - token.children); row.maxMs = Math.max(row.maxMs, elapsed);
      const parent = stack.at(-1);
      if (parent) parent.children += elapsed; else { roots++; rootMs += elapsed; }
    },
    end() {
      if (!enabled || stack.length || !calls) throw Error('REACT_PHASE_END');
      enabled = false; finished = true;
      return { version: 'n08-react-update-phases/1', rows, calls, roots, rootMs, retired: true };
    },
  };
}
