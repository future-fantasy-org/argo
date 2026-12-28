/**
 * Startup pass that turns what a crash left "in flight" into an honest, durable state.
 *
 * The host is a single process: when it starts, nothing it recorded as running can still be running.
 * So every non-terminal run becomes `uncertain` (its outcome is unknown, which is not the same as
 * failed), every pending dispatch-ledger row is released as `uncertain` so the same idempotency key
 * may be retried, and the report lets the bridge replay one `uncertain` event per interrupted run so a
 * client resuming from its cursor sees how the run it was watching ended.
 *
 * `session.reconcile` is the pull-side twin: it reads the same durable rows to recommend what to do.
 */

export interface InterruptedRunRecord {
  runId: string;
  traceId: string;
  argoSessionId: string;
  dshSessionId: string;
  workspacePath: string;
  /** Status the run had when the process stopped: `submitted`, `running` or `stopping`. */
  status: string;
}

export interface RecoveryReport {
  interruptedRuns: InterruptedRunRecord[];
  releasedDispatches: number;
}

export interface RecoverySources {
  listNonTerminalRuns(): InterruptedRunRecord[];
  markRunInterrupted(run: InterruptedRunRecord): void;
  releaseDispatches(): number;
}

export function recoverInterruptedState(sources: RecoverySources): RecoveryReport {
  // Order matters: release the ledger first so a dispatch retried right after start is not told
  // "in progress" by a row no process owns any more.
  const releasedDispatches = sources.releaseDispatches();
  const interruptedRuns = sources.listNonTerminalRuns();
  for (const run of interruptedRuns) sources.markRunInterrupted(run);
  return { interruptedRuns, releasedDispatches };
}
