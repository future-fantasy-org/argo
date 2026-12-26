import assert from 'node:assert/strict';
import test from 'node:test';
import { humanizeApproval, humanizeToolCall } from '../dist/humanizer.js';

test('bash tool translates to natural language without exposing raw command in default label', () => {
  const res = humanizeToolCall('bash', { command: 'python3 -c "import csv; print(1)"' });
  assert.equal(res.category, 'analyze');
  assert.ok(!res.runningLabelZh.toLowerCase().includes('bash'));
  assert.ok(!res.runningLabelZh.includes('python3'));
  assert.ok(res.runningLabelZh.includes('正在'));
  assert.ok(res.technicalDetail.includes('python3'));
});

test('read tool strips internal workspace prefix to friendly doc name', () => {
  const res = humanizeToolCall('read', {
    file_path: '/private/var/folders/x/workspaces/qingyu/S-01/docs/doc-schedule-v5-排期表.md',
  });
  assert.equal(res.category, 'read');
  assert.equal(res.userDetail, '《排期表》v5');
  assert.equal(res.runningLabelZh, '正在阅读 《排期表》v5');
  assert.ok(!res.runningLabelZh.includes('/private/var'));
  assert.ok(res.technicalDetail.includes('/private/var'));
});

test('write tool uses friendly output filename', () => {
  const res = humanizeToolCall('write', { file_path: 'output/发送事项看板.html' });
  assert.equal(res.category, 'write');
  assert.equal(res.runningLabelZh, '正在撰写 发送事项看板.html');
  assert.equal(res.doneLabelZh, '已生成 发送事项看板.html');
});

test('approval humanizer produces user-readable explanation and honest denial', () => {
  const denied = humanizeApproval('bash', { command: 'rm -rf /etc' }, 'denied', 'Workspace containment blocked');
  assert.ok(denied.title.includes('已拦截'));
  assert.ok(!denied.title.toLowerCase().includes('bash'));
  assert.equal(denied.detail, 'Workspace containment blocked');
  assert.ok(denied.technicalDetail.includes('rm -rf'));
});
