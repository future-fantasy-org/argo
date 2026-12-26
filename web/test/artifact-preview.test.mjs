import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  createArtifactPreviewController,
  visibleArtifactContent,
} from '../src/artifactPreview.ts'

test('same filename in a new session never displays old session content even when async fetches resolve out of order', async () => {
  const pending = new Map()
  const fetcher = (sessionId, path) =>
    new Promise((resolve) => {
      pending.set(`${sessionId}::${path}`, resolve)
    })

  let latest = null
  const ctrl = createArtifactPreviewController(fetcher, (s) => {
    latest = s
  })

  // Session A opens output/report.md (slow response)
  ctrl.setSession('sess-A')
  const pA = ctrl.open('sess-A', 'output/report.md')
  assert.equal(visibleArtifactContent(latest, 'sess-A', 'output/report.md'), null)

  // User switches to Session B which ALSO has output/report.md
  ctrl.setSession('sess-B')
  const pB = ctrl.open('sess-B', 'output/report.md')

  // Session B finishes first with "1159"
  pending.get('sess-B::output/report.md')({ content: '1159' })
  await pB
  assert.equal(visibleArtifactContent(latest, 'sess-B', 'output/report.md'), '1159')

  // Stale Session A finishes later with "OLD-9999" — must be discarded!
  pending.get('sess-A::output/report.md')({ content: 'OLD-9999' })
  await pA
  assert.equal(visibleArtifactContent(latest, 'sess-B', 'output/report.md'), '1159')
  assert.equal(visibleArtifactContent(latest, 'sess-A', 'output/report.md'), null)

  // Switching to a fresh Session C immediately clears old preview body
  ctrl.setSession('sess-C')
  assert.equal(visibleArtifactContent(latest, 'sess-C', 'output/report.md'), null)
  assert.equal(visibleArtifactContent(latest, 'sess-B', 'output/report.md'), null)
})
