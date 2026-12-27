export interface ArtifactSnapshot {
  sessionId: string
  path: string
  content: string
  etag?: string
  truncated?: boolean
}

export interface ArtifactLoaderState {
  activeSessionId: string | null
  activePath: string | null
  loaded: ArtifactSnapshot | null
  loadingKey: string | null
  error: string | null
}

export function artifactKey(sessionId: string, path: string): string {
  return `${sessionId}::${path}`
}

/**
 * Session- and path-isolated artifact preview controller.
 * Prevents stale async responses or same-filename paths from another session
 * from overwriting the active session's preview body.
 */
export function createArtifactPreviewController(
  fetcher: (
    sessionId: string,
    path: string,
  ) => Promise<{ content: string; etag?: string; truncated?: boolean }>,
  onChange: (state: ArtifactLoaderState) => void,
) {
  let seq = 0
  let state: ArtifactLoaderState = {
    activeSessionId: null,
    activePath: null,
    loaded: null,
    loadingKey: null,
    error: null,
  }

  const emit = (next: ArtifactLoaderState) => {
    state = next
    onChange(state)
  }

  return {
    getState: () => state,

    setSession(sessionId: string | null) {
      if (state.activeSessionId === sessionId) return
      seq += 1
      emit({
        activeSessionId: sessionId,
        activePath: null,
        loaded: null,
        loadingKey: null,
        error: null,
      })
    },

    async open(sessionId: string, path: string): Promise<ArtifactSnapshot | null> {
      const token = ++seq
      const key = artifactKey(sessionId, path)
      const keepLoaded =
        state.loaded && state.loaded.sessionId === sessionId && state.loaded.path === path
          ? state.loaded
          : null

      emit({
        activeSessionId: sessionId,
        activePath: path,
        loaded: keepLoaded,
        loadingKey: key,
        error: null,
      })

      try {
        const res = await fetcher(sessionId, path)
        if (token !== seq || state.activeSessionId !== sessionId || state.activePath !== path) {
          return null
        }
        const snapshot: ArtifactSnapshot = {
          sessionId,
          path,
          content: res.content,
          etag: res.etag,
          truncated: res.truncated,
        }
        emit({
          activeSessionId: sessionId,
          activePath: path,
          loaded: snapshot,
          loadingKey: null,
          error: null,
        })
        return snapshot
      } catch (err) {
        if (token !== seq || state.activeSessionId !== sessionId || state.activePath !== path) {
          return null
        }
        emit({
          activeSessionId: sessionId,
          activePath: path,
          loaded: null,
          loadingKey: null,
          error: err instanceof Error ? err.message : String(err),
        })
        return null
      }
    },

    updateLoadedContent(sessionId: string, path: string, content: string, etag?: string) {
      if (state.activeSessionId !== sessionId || state.activePath !== path) return
      emit({
        ...state,
        loaded: {
          sessionId,
          path,
          content,
          etag: etag ?? state.loaded?.etag,
          truncated: false,
        },
      })
    },

    dispose() {
      seq += 1
    },
  }
}

export function visibleArtifactContent(
  state: ArtifactLoaderState,
  sessionId: string | null | undefined,
  path: string | null | undefined,
): string | null {
  if (!sessionId || !path || !state.loaded) return null
  if (state.loaded.sessionId !== sessionId || state.loaded.path !== path) return null
  return state.loaded.content
}
