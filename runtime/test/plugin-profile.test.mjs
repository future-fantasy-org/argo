import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { launchNode } from './helpers/node-host.mjs';

test('DSH installs, reloads, toggles and removes an offline bundle', { timeout: 90_000 }, async t => {
  const host = await launchNode(t);
  const spec = join(host.root, 'bundle');
  const name = 'argo-test-bundle';
  await mkdir(spec);
  await writeFile(join(spec, 'package.json'), JSON.stringify({
    name, version: '1.0.0', engines: { dsh: '>=0.3.0-rc.4' }, dsh: { bundle: { patch: './cordis.patch.yml' } },
  }));
  await writeFile(join(spec, 'cordis.patch.yml'), '[]\n');
  const find = async () => (await host.rpc('plugin.list')).bundles.find(bundle => bundle.name === name);
  const { profile } = await host.rpc('plugin.list');
  assert.equal(profile.packageManager.source, 'bundled');
  assert.equal((await host.rpc('plugin.inspect', { spec })).status, 'accepted');
  await assert.rejects(host.rpc('plugin.install', { spec }), /-32022/);
  await assert.rejects(host.rpc('plugin.install', { spec, approvedBuilds: ['unsafe'] }), /-32602/);
  const install = await host.rpc('plugin.install', { spec, acceptRisk: true });
  assert.equal(install.application, 'applied');
  assert.equal((await find()).installed, true);
  await host.restart();
  assert.equal((await find()).enabled, true);
  for (const enabled of [false, true]) {
    const result = await host.rpc(enabled ? 'plugin.enable' : 'plugin.disable', { id: name });
    assert.equal(result.application, 'applied');
    assert.equal((await find()).enabled, enabled);
  }
  assert.equal((await host.rpc('plugin.remove', { name })).ok, true);
  assert.equal((await find())?.installed ?? false, false);
  const manifest = await readFile(join(host.root, 'data/profile/package.json'), 'utf8');
  assert.equal(manifest.includes(host.token), false);
  assert.equal(manifest.includes(name), false);
});
