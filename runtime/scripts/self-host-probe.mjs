// Called by check-self-host.sh for a fresh, disposable local gateway and its replacement.
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import {
  assertNoSecrets, checkRejections, describe, log, passed, preview, readSse, rpc, step, waitUntilReady,
} from './self-host/transport.mjs';
import { assertHandshake, assertHealthy, assertProviderView, waitSettled } from './self-host/checks.mjs';

const STATE_VERSION = 1;

const SPACE_ID = 'self-host-probe';
/** RFC 6761 reserved TLD: never resolves, so probing this node must fail without any network dependency. */
const PEER_URL = 'https://peer.invalid';
const ARTIFACT_PATH = 'output/self-host-probe.md';
const PROMPT = 'Reply with the single word OK.';
const DISPATCH = {
  actorId: 'self-host-probe',
  title: 'Self-host persistence probe',
  prompt: PROMPT,
  language: 'en',
  // The routing default points at the remote peer by the time the dispatch runs; name the host explicitly.
  targetNode: 'local',
};
const [command, ...extra] = process.argv.slice(2);
const statePath = process.env.ARGO_PROBE_STATE ?? '';

if (!statePath || !['seed', 'verify'].includes(command) || extra.length) {
  throw new Error('Use bash runtime/scripts/check-self-host.sh to run the isolated Compose test.');
}

async function seed() {
  await step('gateway becomes ready', waitUntilReady);
  await checkRejections();
  await step('rejected config write had no effect', async () => {
    const view = await rpc('runtime.config.get');
    if (view?.source !== 'unconfigured' || view.configured !== false || view.apiKeySet !== false) {
      throw new Error(`provider changed: ${preview(JSON.stringify(view))}`);
    }
  });

  const first = await step('handshake describes a self-hosted node', async () => {
    const result = await rpc('runtime.handshake');
    assertHandshake(result, 'handshake');
    if (result.selectedNode !== 'local') {
      throw new Error(`the routing default must be local on a fresh volume, got ${result.selectedNode}`);
    }
    return result;
  });
  await step('health reports the SQLite WAL store', assertHealthy);

  // Loopback port 9 inside the container: nothing listens there and no request is ever sent without a key.
  const provider = {
    baseUrl: 'http://127.0.0.1:9/v1',
    protocol: 'openai',
    model: `self-host-probe-${randomBytes(4).toString('hex')}`,
  };
  const configUpdateSeq = await step('config.set persists a key-less endpoint and streams config_update live', async () => {
    const isOurs = ({ event }) => event.type === 'config_update' && event.payload?.provider?.model === provider.model;
    const frames = await readSse(`/v1/rpc/events?fromSeq=${first.latestSeq}`, isOurs, async () => {
      assertProviderView(await rpc('runtime.config.set', provider), provider);
    });
    const [{ seq, event }] = frames;
    if (!event || seq <= first.latestSeq || event.payload?.provider?.apiKeySet !== false) {
      throw new Error(`expected one live config_update after config.set, got ${preview(JSON.stringify(frames[0]))}`);
    }
    return seq;
  });

  const peer = { id: `probe-${randomBytes(3).toString('hex')}`, url: PEER_URL, label: 'Self-host probe peer' };
  const probeResult = await step('nodes.upsert, probe and select persist a remote node without a token', async () => {
    const target = `remote:${peer.id}`;
    const upserted = await rpc('runtime.nodes.upsert', peer);
    const node = upserted?.nodes?.find((entry) => entry.id === target);
    if (!node || node.url !== PEER_URL || node.label !== peer.label || node.tokenSet !== false || upserted.selected !== 'local') {
      throw new Error(`unexpected node list after upsert: ${preview(JSON.stringify(upserted))}`);
    }
    // The gateway gives a remote call 15s of its own; a slow resolver on the runner must not race ours.
    const probe = await rpc('runtime.nodes.probe', { id: peer.id }, { timeoutMs: 30_000 });
    if (probe?.ok !== false || probe.reachable !== false || !probe.lastError) {
      throw new Error(`probing ${PEER_URL} must fail: ${preview(JSON.stringify(probe))}`);
    }
    const selected = await rpc('runtime.nodes.select', { target });
    const handshake = await rpc('runtime.handshake');
    if (selected?.selected !== target || handshake.selectedNode !== target) {
      throw new Error(`routing default is ${handshake.selectedNode}, expected ${target}`);
    }
    return { lastProbeAt: probe.lastProbeAt, lastError: probe.lastError };
  });

  const idempotencyKey = randomUUID();
  const dispatchParams = { ...DISPATCH, spaceId: SPACE_ID, idempotencyKey };
  const worker = await step('pool.dispatch creates a local worker whose run fails with MISSING_CREDENTIAL', async () => {
    const created = await rpc('pool.dispatch', dispatchParams);
    const settled = await waitSettled(created.id);
    if (settled.status !== 'blocked' || settled.errorCode !== 'MISSING_CREDENTIAL' || settled.argoSessionId !== created.argoSessionId) {
      throw new Error(`expected a blocked worker with MISSING_CREDENTIAL: ${preview(JSON.stringify(settled))}`);
    }
    if (!settled.dshSessionId || !settled.dshFingerprint) throw new Error(`worker has no DSH session: ${preview(JSON.stringify(settled))}`);
    return {
      workerId: settled.id,
      argoSessionId: settled.argoSessionId,
      dshSessionId: settled.dshSessionId,
      dshFingerprint: settled.dshFingerprint,
    };
  });

  const failedRunId = await step('session.reconcile knows the failed run and its workspace', async () => {
    const result = await rpc('session.reconcile', { argoSessionId: worker.argoSessionId });
    if (
      result?.known !== true ||
      result.workspaceExists !== true ||
      result.recommendation !== 'safe_to_retry' ||
      result.lastRun?.status !== 'failed' ||
      result.dshSessionId !== worker.dshSessionId
    ) {
      throw new Error(`unexpected reconcile result: ${preview(JSON.stringify(result))}`);
    }
    return result.lastRun.runId;
  });

  const artifact = { path: ARTIFACT_PATH, content: `# Self-host probe\n\nmarker: ${randomUUID()}\n` };
  const etag = await step('workspace.write stores an artifact on the volume', async () => {
    const written = await rpc('workspace.write', { argoSessionId: worker.argoSessionId, ...artifact });
    const read = await rpc('workspace.read', { argoSessionId: worker.argoSessionId, path: artifact.path });
    const tree = await rpc('workspace.tree', { argoSessionId: worker.argoSessionId });
    if (written?.content !== artifact.content || read?.content !== artifact.content || read.etag !== written.etag || read.truncated) {
      throw new Error(`artifact did not round-trip: ${preview(JSON.stringify(read))}`);
    }
    if (!tree?.artifacts?.some((file) => file.path === artifact.path && file.isOutput)) {
      throw new Error(`artifact missing from workspace.tree: ${preview(JSON.stringify(tree))}`);
    }
    return written.etag;
  });

  await step('session.list and ticket.get project the blocked ticket', async () => {
    const { sessions } = await rpc('session.list', { spaceId: SPACE_ID });
    const [session] = sessions ?? [];
    if (sessions?.length !== 1 || session.argoSessionId !== worker.argoSessionId || session.ticketId !== worker.workerId || session.stage !== 'blocked') {
      throw new Error(`unexpected session list: ${preview(JSON.stringify(sessions))}`);
    }
    const ticket = await rpc('ticket.get', { ticketId: worker.workerId, language: 'en' });
    if (ticket?.argoSessionId !== worker.argoSessionId || ticket.stage !== 'blocked' || ticket.pending !== false) {
      throw new Error(`unexpected ticket view: ${preview(JSON.stringify(ticket))}`);
    }
  });

  const beforeRestart = await step('handshake reports the durable cursor before the restart', async () => {
    const result = await rpc('runtime.handshake');
    assertHandshake(result, 'handshake');
    if (result.latestSeq < configUpdateSeq) throw new Error(`latestSeq ${result.latestSeq} is behind config_update ${configUpdateSeq}`);
    return result.latestSeq;
  });

  const state = {
    version: STATE_VERSION,
    spaceId: SPACE_ID,
    provider,
    seq: { configUpdate: configUpdateSeq, beforeRestart },
    peer: { ...peer, ...probeResult },
    dispatch: { idempotencyKey, ...worker, failedRunId },
    artifact: { ...artifact, etag },
  };
  await step('state file is written without credentials', () => writeState(state));
}

// ---------------------------------------------------------------------------
// verify: the recreated container on the same volume still knows everything
// ---------------------------------------------------------------------------

async function verify() {
  const state = readState();
  const target = `remote:${state.peer.id}`;
  const session = { argoSessionId: state.dispatch.argoSessionId };
  await step('recreated gateway becomes ready', waitUntilReady);
  await checkRejections();
  await step('rejected config write left the saved provider untouched', async () =>
    assertProviderView(await rpc('runtime.config.get'), state.provider)
  );

  await step('handshake continues the durable cursor and keeps the routing default', async () => {
    const result = await rpc('runtime.handshake');
    assertHandshake(result, 'handshake');
    if (result.latestSeq < state.seq.beforeRestart) {
      throw new Error(`latestSeq went backwards: ${result.latestSeq} < ${state.seq.beforeRestart}`);
    }
    if (result.eventLog.earliestSeq > state.seq.configUpdate) {
      throw new Error(`event log no longer covers seq ${state.seq.configUpdate}`);
    }
    if (result.selectedNode !== target) throw new Error(`routing default is ${result.selectedNode}, expected ${target}`);
  });
  await step('health reports the SQLite WAL store', assertHealthy);

  await step('nodes.list kept the remote node, its failed probe and the routing default', async () => {
    const listed = await rpc('runtime.nodes.list');
    const node = listed?.nodes?.find((entry) => entry.id === target);
    if (
      !node ||
      node.url !== state.peer.url ||
      node.label !== state.peer.label ||
      node.tokenSet !== false ||
      node.reachable !== false ||
      node.lastProbeAt !== state.peer.lastProbeAt ||
      node.lastError !== state.peer.lastError ||
      listed.selected !== target
    ) {
      throw new Error(`unexpected node list: ${preview(JSON.stringify(listed))}`);
    }
  });

  await step('session.list, pool.inspect and session.reconcile kept the failed run', async () => {
    const { sessions } = await rpc('session.list', { spaceId: state.spaceId });
    const worker = await rpc('pool.inspect', { workerId: state.dispatch.workerId });
    const reconciled = await rpc('session.reconcile', session);
    if (sessions?.length !== 1 || sessions[0].argoSessionId !== state.dispatch.argoSessionId) {
      throw new Error(`unexpected session list: ${preview(JSON.stringify(sessions))}`);
    }
    if (
      worker?.status !== 'blocked' ||
      worker.errorCode !== 'MISSING_CREDENTIAL' ||
      worker.dshSessionId !== state.dispatch.dshSessionId ||
      worker.dshFingerprint !== state.dispatch.dshFingerprint
    ) {
      throw new Error(`unexpected worker: ${preview(JSON.stringify(worker))}`);
    }
    if (
      reconciled?.known !== true ||
      reconciled.workspaceExists !== true ||
      reconciled.recommendation !== 'safe_to_retry' ||
      reconciled.lastRun?.runId !== state.dispatch.failedRunId ||
      reconciled.lastRun.status !== 'failed'
    ) {
      throw new Error(`unexpected reconcile result: ${preview(JSON.stringify(reconciled))}`);
    }
  });

  await step('workspace.read returns the artifact written before the restart', async () => {
    const read = await rpc('workspace.read', { ...session, path: state.artifact.path });
    if (read?.content !== state.artifact.content || read.etag !== state.artifact.etag || read.truncated) {
      throw new Error(`artifact changed across the restart: ${preview(JSON.stringify(read))}`);
    }
  });

  await step('SSE replays the persisted events from the pre-restart cursor', async () => {
    // The frame at the pre-restart cursor is the last replayed one; nothing after it is needed.
    const frames = await readSse(`/v1/rpc/events?fromSeq=${state.seq.configUpdate - 1}`, ({ seq }) => seq >= state.seq.beforeRestart);
    const replayed = frames.filter(({ seq }) => seq <= state.seq.beforeRestart);
    if (replayed.at(-1)?.seq !== state.seq.beforeRestart) {
      throw new Error(`replay stopped at seq ${replayed.at(-1)?.seq}, short of ${state.seq.beforeRestart}`);
    }
    const [first] = replayed;
    if (first?.seq !== state.seq.configUpdate || first.event.type !== 'config_update' || first.event.payload?.provider?.model !== state.provider.model) {
      throw new Error(`replay does not start at config_update ${state.seq.configUpdate}: ${preview(JSON.stringify(first))}`);
    }
    if (!replayed.some(({ event }) => event.type === 'failed' && event.argoSessionId === state.dispatch.argoSessionId)) {
      throw new Error(`no failed event for the session within seq <= ${state.seq.beforeRestart}`);
    }
    for (let i = 1; i < replayed.length; i++) {
      if (replayed[i].seq <= replayed[i - 1].seq) throw new Error(`replayed seq is not increasing at ${replayed[i].seq}`);
    }
  });

  await step('the idempotency key still binds to the same worker', async () => {
    const again = await rpc('pool.dispatch', { ...DISPATCH, spaceId: state.spaceId, idempotencyKey: state.dispatch.idempotencyKey });
    if (again?.id !== state.dispatch.workerId || again.argoSessionId !== state.dispatch.argoSessionId) {
      throw new Error(`the idempotency key created a second worker: ${preview(JSON.stringify(again))}`);
    }
    const { sessions } = await rpc('session.list', { spaceId: state.spaceId });
    if (sessions?.length !== 1) throw new Error(`expected one session, found ${sessions?.length}`);
  });

  await step('a follow-up send resumes the same DSH session from the volume', async () => {
    const sent = await rpc('pool.send', { workerId: state.dispatch.workerId, message: PROMPT, actorId: DISPATCH.actorId });
    if (sent?.ok !== true || sent.run?.dshSessionId !== state.dispatch.dshSessionId || sent.run.resumeState !== 'resumed') {
      throw new Error(`the harness started a new DSH session instead of resuming (is DSH_HOME on the volume?): ${preview(JSON.stringify(sent))}`);
    }
    const settled = await waitSettled(state.dispatch.workerId);
    if (settled.status !== 'blocked' || settled.errorCode !== 'MISSING_CREDENTIAL' || settled.dshSessionId !== state.dispatch.dshSessionId) {
      throw new Error(`unexpected worker after the follow-up send: ${preview(JSON.stringify(settled))}`);
    }
    const reconciled = await rpc('session.reconcile', session);
    if (reconciled.lastRun?.runId !== sent.run.runId || reconciled.lastRun.status !== 'failed' || reconciled.recommendation !== 'safe_to_retry') {
      throw new Error(`unexpected reconcile result after the follow-up send: ${preview(JSON.stringify(reconciled))}`);
    }
  });

  await step('new events continue the sequence after the restart', async () => {
    const { latestSeq } = await rpc('runtime.handshake');
    if (latestSeq <= state.seq.beforeRestart) throw new Error(`latestSeq ${latestSeq} did not advance past ${state.seq.beforeRestart}`);
  });
}

function writeState(state) {
  const json = JSON.stringify(state, null, 2);
  assertNoSecrets(json, 'state file');
  fs.writeFileSync(statePath, json, { mode: 0o600, flag: 'wx' });
}

function readState() {
  const text = fs.readFileSync(statePath, 'utf8');
  assertNoSecrets(text, 'state file');
  const state = JSON.parse(text);
  if (state.version !== STATE_VERSION) throw new Error('Unexpected probe state version');
  return state;
}

const startedAt = Date.now();
try {
  if (command === 'seed') await seed();
  else await verify();
  log(`self-host probe ${command}: passed (${passed} checks in ${((Date.now() - startedAt) / 1000).toFixed(1)}s)`);
} catch (err) {
  log(`self-host probe ${command}: FAILED after ${passed} passed checks — ${describe(err)}`);
  process.exitCode = 1;
}
