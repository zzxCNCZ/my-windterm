import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveDrop } from '../src/session-dnd.js';

const rows = [
  { kind: 'group', groupId: 'a' },
  { kind: 'connection', groupId: 'a', connectionId: '1' },
  { kind: 'connection', groupId: 'a', connectionId: '2' },
  { kind: 'group', groupId: 'b' },
  { kind: 'connection', groupId: '', connectionId: '3' },
].map((row, i) => ({ ...row, top: i * 20, bottom: (i + 1) * 20 }));

test('connection drops split rows at the midpoint and append on headers or below the tree', () => {
  for (const [y, index, id, position] of [[20, 1, '1', 'before'], [30, 1, '1', 'after'], [99, 4, '3', 'after']]) {
    assert.deepEqual(resolveDrop('connection', rows, y), { index, indicator: `drop-${position}`,
      target: { type: 'connection', id, position } });
  }
  assert.deepEqual(resolveDrop('connection', rows, 79), { index: 3, indicator: 'drop-into',
    target: { type: 'group', groupId: 'b', position: 'end' } });
  assert.deepEqual(resolveDrop('connection', rows.slice(0, 4), 80), { index: -1, indicator: 'drop-ungrouped',
    target: { type: 'group', groupId: null, position: 'end' } });
});

test('group drops span visible children, collapsed headers and the entire loose section', () => {
  for (const [y, index, groupId, position] of [
    [0, 0, 'a', 'before'], [29, 0, 'a', 'before'], [30, 2, 'a', 'after'], [59, 2, 'a', 'after'],
    [60, 3, 'b', 'before'], [70, 3, 'b', 'after'], [80, 3, 'b', 'after'], [120, 3, 'b', 'after'],
  ]) {
    assert.deepEqual(resolveDrop('group', rows, y), { index, indicator: `drop-${position}`,
      target: { type: 'group', groupId, position } });
  }
  assert.equal(resolveDrop('group', rows.slice(4), 85), null);
  assert.equal(resolveDrop('connection', rows, -1), null);
  assert.equal(resolveDrop('group', [], 0), null);
});
