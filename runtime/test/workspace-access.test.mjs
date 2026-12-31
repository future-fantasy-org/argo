import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createHttpGateway } from '../dist/host-node/httpGateway.js';
import { resolveListenPolicy } from '../dist/host-node/listenPolicy.js';
import { createSessionRoutes } from '../dist/plugin/sessionRoutes.js';
import { createWorkspaceAccess } from '../dist/plugin/workspaceAccess.js';
import { ARGO_RPC_ERROR_CODES as codes } from '../dist/protocol.js';
import { WorkspaceMaterializer } from '../dist/workspace.js';

test('HTTP canvas saves share the RPC workspace, conflict guards and pool projection', async (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'argo-workspace-access-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const materializer = new WorkspaceMaterializer(dir);
  const workspacePath = materializer.materialize('space', 'session', []);
  const ticket = { id: 'ticket', mandate: { actorId: 'owner' }, toolSteps: [], artifacts: [] };
  const updates = [];
  const store = { get: id => id === 'session' ? { workspacePath } : undefined };
  const workspaces = createWorkspaceAccess({
    store, materializer,
    superagent: {
      findTicketBySessionId: id => id === 'session' ? ticket : undefined,
      upsertTicket: saved => assert.equal(saved, ticket),
    },
    workerPool: { syncNode: node => updates.push(node) },
  });
  const host = '127.0.0.1';
  const server = createServer(createHttpGateway(resolveListenPolicy(host, ''), '', [
    createSessionRoutes({ store, workspaces }),
  ]));
  server.listen(0, host);
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));

  const path = 'output/report.md';
  const endpoint = 'http://' + host + ':' + server.address().port + '/v1/sessions/session/files/content?path=' + path;
  async function save(body, status) {
    const response = await fetch(endpoint, { method: 'PUT', body: JSON.stringify(body) });
    assert.equal(response.status, status);
    return response.json();
  }

  assert.throws(() => workspaces.requireWorkspace('absent'), { code: codes.WORKSPACE_MISSING });
  const workspace = workspaces.requireWorkspace('session');
  const { etag } = workspace.write({ path, content: 'first' });
  const saved = await save({ expectedEtag: etag, content: 'second' }, 200);
  assert.equal(workspace.read(path).content, 'second');
  assert.equal(updates.length, 2);
  assert.equal(updates[1].artifactCount, ticket.artifacts.length);
  assert.ok(ticket.artifacts.some(item => item.path === path));

  assert.equal((await save({}, 400)).code, codes.INVALID_PARAMS);
  assert.equal((await save({ content: 'stale', expectedEtag: etag }, 409)).code, codes.ETAG_MISMATCH);
  assert.equal((await save({ content: 'partial', sourceTruncated: true }, 422)).code, codes.TRUNCATED_WRITE_FORBIDDEN);
  assert.equal(workspace.read(path).content, 'second');
  assert.equal(updates.length, 2);
  await save({ expectedEtag: saved.etag, content: '' }, 200);
  assert.equal(workspace.read(path).content, '');
});
