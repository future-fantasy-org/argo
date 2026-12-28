import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ToolApprovals} from '../dist/kernel/approvals.js';

test('approval grants apply once and only to the requested run', async () => {
  const queue = new ToolApprovals();
  const first = queue.wait({ approvalId: 'one', runId: 'first' });
  const second = queue.wait({ approvalId: 'two', runId: 'second' });
  queue.cancelRun('first');
  assert.equal(await first, 'deny');
  assert.equal(queue.decide('one', 'allow'), false);
  assert.deepEqual(queue.list().map(x => x.approvalId), ['two']);
  assert.equal(queue.decide('two', 'allow'), true);
  assert.equal(await second, 'allow');
  assert.equal(queue.decide('two', 'allow'), false);
});

test('timeout fails closed and expires the decision', async () => {
  const queue = new ToolApprovals(5);
  assert.equal(await queue.wait({approvalId:'expired'}), 'deny');
  assert.equal(queue.decide('expired', 'allow'), false);
  assert.deepEqual(queue.list(), []);
});

test('cancelling a tool invalidates the request before a later approval arrives', async () => {
  const queue = new ToolApprovals();
  const controller = new AbortController();
  const item = {approvalId: 'pending', runId: 'first'};
  const answer = queue.wait(item, controller.signal);
  controller.abort();
  assert.equal(await answer, 'deny');
  assert.equal(queue.decide(item.approvalId, 'allow'), false);
  assert.equal(await queue.wait(item, controller.signal), 'deny');
});
