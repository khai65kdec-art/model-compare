// Model Compare - undo / redo for the actions on the open model (cuts, section box, hide / isolate / ghost / colour,
// visibility tree, filters, selection). Snapshot based: after every user action the whole "what the user changed" state
// is captured as a small JSON string; if it differs from the current step it becomes a new step. Undo / redo only
// re-apply that state (no reload, no layout change). The history belongs to the open model: reset() clears it.

export function createHistory({ capture, apply, onUpdate, limit = 10 }) {
  let stack = [];
  let idx = -1;
  let applying = false;
  let timer = 0;

  const snap = () => { try { return JSON.stringify(capture()); } catch (_) { return null; } };

  function notify() { onUpdate?.({ canUndo: idx > 0, canRedo: idx >= 0 && idx < stack.length - 1, steps: stack.length - 1, pos: idx }); }

  /** New model / results: forget everything and start from the current state. */
  function reset() {
    clearTimeout(timer);
    const s = snap();
    stack = s == null ? [] : [s];
    idx = stack.length - 1;
    notify();
  }

  /** Record a step if the state differs from the current step. */
  function commit() {
    clearTimeout(timer);
    if (applying || idx < 0) return false;
    const s = snap();
    if (s == null || s === stack[idx]) return false;
    stack.length = idx + 1;   // a new action drops the redo branch
    stack.push(s);
    if (stack.length > limit + 1) stack.splice(0, stack.length - (limit + 1));
    idx = stack.length - 1;
    notify();
    return true;
  }

  /** Called after anything that may have changed the state; waits a moment so one drag = one step. */
  function schedule(ms = 60) {
    if (applying) return;
    clearTimeout(timer);
    timer = setTimeout(commit, ms);
  }

  function go(to) {
    commit(); // an action that is still pending becomes a step first, so it can be undone
    if (to < 0 || to >= stack.length || to === idx) return false;
    applying = true;
    try {
      idx = to;
      apply(JSON.parse(stack[idx]));
      const s = snap();
      if (s != null) stack[idx] = s; // re-captured, so rounding differences never create a step
    } finally {
      applying = false;
    }
    notify();
    return true;
  }

  return {
    reset, commit, schedule,
    undo: () => go(idx - 1),
    redo: () => go(idx + 1),
    current: snap,
    get busy() { return applying; },
    info: () => ({ canUndo: idx > 0, canRedo: idx >= 0 && idx < stack.length - 1, steps: stack.length - 1, pos: idx })
  };
}
