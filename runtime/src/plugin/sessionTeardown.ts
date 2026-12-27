/**
 * Session teardown helpers for the node host.
 *
 * DSH `AgentHandle.dispose()` is asynchronous: it stops the loop, unregisters the agent and only
 * then releases the session's write handle. Opening the same session for write before that
 * completes fails with `SessionAlreadyOwnedError`. These helpers keep "drop a live session"
 * (after a provider config change) and "resume it again" (the next send) from racing each other.
 */

export interface DisposableSessionHandle {
  dispose(): Promise<void>;
}

/** Disposes a handle, absorbing synchronous throws and rejections (best effort). */
export function releaseSession(handle: DisposableSessionHandle): Promise<void> {
  return Promise.resolve().then(
    () => handle.dispose()
  );
}

/** Awaits every promise, but never longer than `timeoutMs`. */
export async function settleWithin(promises: Promise<void>[], timeoutMs: number): Promise<void> {
  if (promises.length === 0) return;
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, timeoutMs);
  });
  try {
    await Promise.race([Promise.allSettled(promises), deadline]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** True for DSH's `SessionAlreadyOwnedError`: a live write handle still owns the session. */
export function isSessionOwnedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { name?: unknown; message?: unknown };
  return rec.name === 'SessionAlreadyOwnedError' || (typeof rec.message === 'string' && rec.message.includes('already owned by an active write handle'));
}
