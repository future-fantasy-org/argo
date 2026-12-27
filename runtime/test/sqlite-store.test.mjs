import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ArgoProtocolRouter } from '../dist/kernel/router.js';
import { SqliteEventLog } from '../dist/store/eventLog.js';
import { SessionRecordStore } from '../dist/store/sessionStore.js';
import { openArgoDatabase, closeArgoDatabase } from '../dist/store/sqliteDatabase.js';

function dataDirectory(t) {
  const dir = mkdtempSync(join(tmpdir(), 'argo-wal-'));
  t.after(() => {
    closeArgoDatabase(dir);
    rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test('legacy session import counts new rows and preserves newer SQLite state on reimport', (t) => {
  const dir = dataDirectory(t);
  const file = join(dir, 'sessions.json');
  const legacy = { argoSessionId: 'first', spaceId: 'space', ownerId: 'owner', dshSessionId: 'old' };
  writeFileSync(file, JSON.stringify([legacy]));
  const report = () => openArgoDatabase(dir).legacyImport.files['sessions.json'];
  assert.equal(report().inserted, 1);
  const store = new SessionRecordStore(dir);
  store.upsert({ ...store.get('first'), dshSessionId: 'new' });
  closeArgoDatabase(dir);
  assert.equal(readFileSync(file, 'utf8'), JSON.stringify([legacy]));
  assert.equal(report().status, 'unchanged');
  closeArgoDatabase(dir);

  writeFileSync(file, JSON.stringify([legacy, { ...legacy, argoSessionId: 'second' }]));
  assert.equal(report().status, 'reimported');
  assert.equal(report().inserted, 1);
  assert.equal(report().skipped, 1);
  const reopened = new SessionRecordStore(dir);
  assert.equal(reopened.get('first').dshSessionId, 'new');
  assert.equal(reopened.get('second').dshSessionId, 'old');
});

test('SQLite WAL resumes router sequence and replays only events after the cursor on reopen', (t) => {
  const dir = dataDirectory(t);
  const db = openArgoDatabase(dir);
  assert.equal(db.stmt('PRAGMA journal_mode').get().journal_mode, 'wal');
  const router = new ArgoProtocolRouter({}, { eventLog: new SqliteEventLog(db) });
  const first = router.emit('config_update', { revision: 1 });
  const missed = router.emit('config_update', { revision: 2 });
  db.close();

  const recovered = new ArgoProtocolRouter({}, { eventLog: new SqliteEventLog(openArgoDatabase(dir)) });
  assert.equal(recovered.latestSeq, missed.seq);
  const seen = [];
  const unsubscribe = recovered.subscribe(event => seen.push(event), first.seq);
  const live = recovered.emit('config_update', { revision: 3 });
  unsubscribe();
  assert.equal(live.seq, missed.seq + 1);
  assert.deepEqual(seen, [missed, live]);
});
