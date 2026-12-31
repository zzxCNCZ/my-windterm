import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filerMode } from '../src/filer.js';
import { connectionSiblings, connectionTabs, filterSessions, moveConnection, moveGroup, restoreTabs,
  savedTabs, sortConnectionsByName, sortGroupsByName, stepConnection, stepGroup, withoutGroup } from '../src/model.js';

const first = { id: '00000000-0000-4000-8000-000000000001', name: 'Build', host: 'build.example.org', username: 'ops', groupId: 'g' };
const second = { id: '00000000-0000-4000-8000-000000000002', name: 'Backup', host: 'backup.example.org', username: 'root', groupId: null };
const profile = { version: 1, groups: [{ id: 'g', name: '开发环境' }], connections: [first, second] };

test('Filer follows an active SSH tab without overriding its local preference', () => {
  assert.equal(filerMode(undefined, undefined), 'local');
  assert.equal(filerMode({ state: 'idle', runtimeId: null }, 'remote'), 'local');
  assert.equal(filerMode({ state: 'starting', runtimeId: null }, 'remote'), 'remote');
  assert.equal(filerMode({ state: 'running', runtimeId: 'abc' }, 'remote'), 'remote');
  assert.equal(filerMode({ state: 'running', runtimeId: 'abc' }, 'local'), 'local');
  assert.equal(filerMode({ state: 'stopping', runtimeId: null }, 'remote'), 'local');
});

test('filters by group, user and case-insensitive host', () => {
  assert.deepEqual(filterSessions(profile, '开发').groups[0].connections, [first]);
  assert.deepEqual(filterSessions(profile, 'ROOT').loose, [second]);
  assert.deepEqual(filterSessions(profile, ' BUILD.EXAMPLE ').groups[0].connections, [first]);
  assert.deepEqual(filterSessions(profile, 'missing'), { groups: [], loose: [] });
});

test('removing a group moves its connections instead of deleting them', () => {
  const updated = withoutGroup(profile, 'g');
  assert.deepEqual(updated.groups, []);
  assert.deepEqual(updated.connections, [{ ...first, groupId: null }, second]);
  assert.equal(first.groupId, 'g');
});

const organized = Object.freeze({
  version: 1,
  groups: Object.freeze([{ id: 'a', name: 'Team 10' }, { id: 'b', name: 'team 2' }, { id: 'c', name: 'Team 2' }].map(Object.freeze)),
  connections: Object.freeze([
    { ...first, id: '1', name: 'SSH 10', groupId: 'a', password: 'secret', port: 2222, identityFile: '/key', tmux: true, keepAlive: 30 },
    { id: '2', name: 'Z', groupId: 'b' },
    { id: '3', name: 'Host 11', groupId: 'gone' },
    { id: '4', name: 'ssh 2', groupId: 'a' },
    { id: '5', name: 'a', groupId: 'b' },
    { id: '6', name: 'Host 3' },
    { id: '7', name: 'host 3', groupId: null },
  ].map(Object.freeze)),
});
const ids = items => items.map(item => item.id).join('');
const order = p => ids(p.connections);
const relative = (id, position) => ({ type: 'connection', id, position });
const into = (groupId, position) => ({ type: 'group', groupId, position });

test('moves groups both ways and steps only one slot', () => {
  assert.equal(ids(moveGroup(organized, 'a', 'c', 'before').groups), 'bac');
  assert.equal(ids(moveGroup(organized, 'a', 'c', 'after').groups), 'bca');
  assert.equal(ids(moveGroup(organized, 'c', 'a', 'before').groups), 'cab');
  assert.equal(ids(stepGroup(organized, 'b', -1).groups), 'bac');
  assert.equal(ids(stepGroup(organized, 'b', 1).groups), 'acb');
  for (const args of [['a', 'a', 'after'], ['a', 'b', 'before'], ['b', 'a', 'after'],
    ['x', 'a', 'before'], ['a', 'x', 'after'], ['a', 'c', 'invalid']]) {
    assert.equal(moveGroup(organized, ...args), organized);
  }
  for (const args of [['a', -1], ['c', 1], ['x', 1], ['a', 2]]) assert.equal(stepGroup(organized, ...args), organized);
});

test('relative moves adopt the target section and retain every SSH field', () => {
  const moved = moveConnection(organized, '1', relative('5', 'before'));
  assert.equal(order(moved), '2341567');
  assert.deepEqual(moved.connections[3], { ...organized.connections[0], groupId: 'b' });
  assert.equal(moved.connections[0], organized.connections[1]);
  const loose = moveConnection(organized, '1', relative('6', 'after'));
  assert.equal(order(loose), '2345617');
  assert.equal(loose.connections[5].groupId, null);
  assert.equal(moveConnection(organized, '4', relative('3', 'before')).connections[2].groupId, null);
  assert.equal(moveConnection(organized, '1', relative('2', 'before')).connections[0].groupId, 'b');
});

test('group drops use the first or last sibling, or append to an empty group', () => {
  const move = (id, ...args) => moveConnection(organized, id, into(...args));
  assert.equal(order(move('7', 'b', 'start')), '1723456');
  assert.equal(order(move('1', 'b')), '2345167');
  assert.equal(order(move('1', 'a', 'end')), '2341567');
  assert.equal(order(move('1', null, 'start')), '2134567');
  assert.equal(order(move('1', null)), '2345671');
  for (const position of ['start', 'end']) {
    const moved = move('1', 'c', position);
    assert.equal(order(moved), '2345671');
    assert.equal(moved.connections.at(-1).groupId, 'c');
  }
});

test('invalid or visually unchanged moves preserve profile identity despite interleaving', () => {
  for (const target of [undefined, null, {}, relative('1', 'after'), relative('x', 'before'),
    relative('2', 'start'), into('gone'), into(undefined), into('b', 'before'), into('a', 'start'), relative('4', 'before')]) {
    assert.equal(moveConnection(organized, '1', target), organized);
  }
  assert.equal(moveConnection(organized, 'x', into(null)), organized);
  assert.equal(moveConnection(organized, '4', relative('1', 'after')), organized);
  assert.equal(moveConnection(organized, '4', into('a')), organized);
  assert.equal(moveConnection(organized, '3', into(null, 'start')), organized);
  assert.equal(moveConnection(profile, first.id, into('g')), profile);
});

test('steps among siblings only, treating missing and orphan groups as ungrouped', () => {
  assert.equal(ids(connectionSiblings(organized, '2')), '25');
  assert.equal(ids(connectionSiblings(organized, '6')), '367');
  assert.deepEqual(connectionSiblings(organized, 'x'), []);
  assert.equal(order(stepConnection(organized, '1', 1)), '2341567');
  assert.equal(order(stepConnection(organized, '4', -1)), '4123567');
  assert.equal(ids(connectionSiblings(stepConnection(organized, '6', -1), '6')), '637');
  for (const args of [['1', -1], ['4', 1], ['3', -1], ['7', 1], ['x', 1], ['1', 2]]) {
    assert.equal(stepConnection(organized, ...args), organized);
  }
});

test('natural name sorts are stable, case insensitive and confined to each section’s slots', () => {
  const groups = sortGroupsByName(organized);
  assert.equal(ids(groups.groups), 'bca');
  assert.equal(sortGroupsByName(groups), groups);
  assert.equal(groups.connections, organized.connections);
  const all = sortConnectionsByName(organized);
  assert.equal(order(all), '4561273');
  assert.equal(sortConnectionsByName(all), all);
  assert.equal(all.connections.at(-1), organized.connections[2]);
  assert.equal(all.connections[3], organized.connections[0]);
  assert.equal(order(sortConnectionsByName(organized, 'b')), '1534267');
  assert.equal(order(sortConnectionsByName(organized, null)), '1264573');
  for (const id of ['gone', 'c']) assert.equal(sortConnectionsByName(organized, id), organized);
  assert.equal(sortConnectionsByName(profile), profile);
});

test('migrates old saved tabs without changing their original tmux identity', () => {
  assert.deepEqual(restoreTabs(profile, { ids: [first.id, 'gone', first.id, second.id], active: 'gone' }), {
    tabs: [{ id: first.id, connection: first }, { id: second.id, connection: second }], active: second.id,
  });
  assert.deepEqual(restoreTabs(profile, { ids: {} }), { tabs: [], active: null });
});

test('saves and restores distinct instances of the same connection independently', () => {
  const firstTab = { id: '10000000-0000-4000-8000-000000000001', connection: first };
  const secondTab = { id: '10000000-0000-4000-8000-000000000002', connection: first };
  const otherTab = { id: '10000000-0000-4000-8000-000000000003', connection: second };
  const openTabs = [firstTab, secondTab, otherTab];
  const saved = savedTabs(openTabs, secondTab.id);
  assert.deepEqual(restoreTabs(profile, saved), { tabs: openTabs, active: secondTab.id });
  assert.deepEqual(connectionTabs(openTabs, first.id), [firstTab, secondTab]);
  assert.deepEqual(restoreTabs(profile, savedTabs(openTabs.slice(1), secondTab.id)),
    { tabs: [secondTab, otherTab], active: secondTab.id });
  assert.deepEqual(restoreTabs({ ...profile, connections: [second] }, saved), { tabs: [otherTab], active: otherTab.id });
  assert.deepEqual(restoreTabs(profile, { tabs: [...saved.tabs, saved.tabs[0], null] }).tabs, openTabs);
});
