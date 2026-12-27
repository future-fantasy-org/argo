import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { DesktopBridgeError } from '../dist/shared/bridge.js';
import { NativeFileAccessService } from '../dist/main/nativeFiles.js';

test('NativeFileAccessService issues per-window opaque grants, opens/reveals authorized files, and rejects forged or cross-window grants', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'argo-native-files-'));
  const sampleFile = path.join(tmpDir, 'report.md');
  fs.writeFileSync(sampleFile, '# Hello\n', 'utf8');

  const opened = [];
  const revealed = [];
  let nextDialogResult = { canceled: false, filePaths: [sampleFile] };

  const service = new NativeFileAccessService({
    dialog: {
      async showOpenDialog(_win, _opts) {
        return nextDialogResult;
      },
    },
    shell: {
      async openPath(fullPath) {
        opened.push(fullPath);
        return '';
      },
      showItemInFolder(fullPath) {
        revealed.push(fullPath);
      },
    },
  });

  try {
    // 1. Select file for window 10 -> returns opaque grantId + sanitized metadata.
    const selected = await service.selectFiles(10, null, {
      mode: 'file',
      multiSelections: false,
      title: 'Attach reference file',
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    });
    assert.equal(selected.canceled, false);
    assert.equal(selected.files.length, 1);
    const grant = selected.files[0];
    assert.equal(grant.name, 'report.md');
    assert.equal(grant.extension, 'md');
    assert.equal(grant.isDirectory, false);
    assert.match(grant.grantId, /^[a-f0-9]{24}$/);

    // 2. Owner window 10 can open and reveal the authorized file.
    await service.openAuthorizedFile(10, grant.grantId);
    service.revealAuthorizedFile(10, grant.grantId);
    assert.equal(opened.length, 1);
    assert.equal(revealed.length, 1);
    assert.equal(opened[0], fs.realpathSync(sampleFile));

    // 3. Another window (window 20) CANNOT open window 10's grant.
    await assert.rejects(
      () => service.openAuthorizedFile(20, grant.grantId),
      (err) => err instanceof DesktopBridgeError && err.code === 'UNAUTHORIZED_CALLER'
    );

    // 4. Forged grantId or raw file path is rejected.
    await assert.rejects(
      () => service.openAuthorizedFile(10, '/etc/passwd'),
      (err) => err instanceof DesktopBridgeError && err.code === 'INVALID_PARAMS'
    );
    await assert.rejects(
      () => service.openAuthorizedFile(10, 'aaaaaaaaaaaaaaaaaaaaaaaa'),
      (err) => err instanceof DesktopBridgeError && err.code === 'UNAUTHORIZED_CALLER'
    );

    // 5. Invalid dialog filter extension is rejected.
    await assert.rejects(
      () => service.selectFiles(10, null, { filters: [{ name: 'Bad', extensions: ['../sh'] }] }),
      (err) => err instanceof DesktopBridgeError && err.code === 'INVALID_PARAMS'
    );

    // 6. Revoking window 10 grants invalidates future open/reveal calls.
    assert.equal(service.revokeWindowGrants(10), 1);
    assert.equal(service.getActiveGrantCount(10), 0);
    await assert.rejects(
      () => service.openAuthorizedFile(10, grant.grantId),
      (err) => err instanceof DesktopBridgeError && err.code === 'UNAUTHORIZED_CALLER'
    );

    // 7. Canceled dialog returns canceled: true and issues zero grants.
    nextDialogResult = { canceled: true, filePaths: [] };
    const canceled = await service.selectFiles(10, null, { mode: 'directory' });
    assert.equal(canceled.canceled, true);
    assert.equal(canceled.files.length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
