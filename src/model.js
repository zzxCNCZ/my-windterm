export function filterSessions(profile, query) {
  const needle = query.trim().toLowerCase();
  const matches = (connection, group = '') => !needle || [connection.name, connection.host, connection.username, group]
    .some(value => value.toLowerCase().includes(needle));
  const groups = profile.groups.map(group => ({ ...group, connections: [] }));
  const grouped = new Map(groups.map(group => [group.id, group]));
  const loose = [];
  for (const connection of profile.connections) {
    const group = grouped.get(connection.groupId);
    if (matches(connection, group?.name)) (group?.connections || loose).push(connection);
  }
  return { loose, groups: groups.filter(group => !needle || group.connections.length || group.name.toLowerCase().includes(needle)) };
}

export function withoutGroup(profile, id) {
  if (!profile.groups.some(group => group.id === id)) return profile;
  return { ...profile, groups: profile.groups.filter(group => group.id !== id),
    connections: profile.connections.map(connection => connection.groupId === id ? { ...connection, groupId: null } : connection) };
}

export function moveGroup(profile, groupId, targetGroupId, position) {
  if (groupId === targetGroupId || !['before', 'after'].includes(position)) return profile;
  const groups = [...profile.groups];
  const from = groups.findIndex(group => group.id === groupId);
  if (from < 0) return profile;
  const [group] = groups.splice(from, 1);
  const target = groups.findIndex(item => item.id === targetGroupId);
  if (target < 0) return profile;
  const to = target + (position === 'after' ? 1 : 0);
  if (from === to) return profile;
  groups.splice(to, 0, group);
  return { ...profile, groups };
}

function neighbor(items, id, direction) {
  const index = items.findIndex(item => item.id === id);
  if (index >= 0 && (direction === -1 || direction === 1)) return items[index + direction];
}

export function stepGroup(profile, groupId, direction) {
  const target = neighbor(profile.groups, groupId, direction);
  return target ? moveGroup(profile, groupId, target.id, direction < 0 ? 'before' : 'after') : profile;
}

// Use the same sections as the tree, including orphaned connections under Ungrouped.
function sectionKey(profile) {
  const groups = new Set(profile.groups.map(group => group.id));
  return connection => groups.has(connection.groupId) ? connection.groupId : null;
}

export function connectionSiblings(profile, connectionId) {
  const source = profile.connections.find(item => item.id === connectionId);
  if (!source) return [];
  const key = sectionKey(profile);
  return profile.connections.filter(item => key(item) === key(source));
}

export function moveConnection(profile, connectionId, target) {
  const connections = [...profile.connections];
  const from = connections.findIndex(item => item.id === connectionId);
  if (from < 0) return profile;
  const [source] = connections.splice(from, 1);
  const key = sectionKey(profile);
  let groupId, to;
  if (target?.type === 'connection') {
    const index = connections.findIndex(item => item.id === target.id);
    if (index < 0 || !['before', 'after'].includes(target.position)) return profile;
    groupId = key(connections[index]);
    to = index + (target.position === 'after' ? 1 : 0);
  } else if (target?.type === 'group') {
    groupId = target.groupId;
    if (groupId !== null && !profile.groups.some(group => group.id === groupId)) return profile;
    const { position = 'end' } = target;
    if (!['start', 'end'].includes(position)) return profile;
    to = connections.length;
    for (const [index, item] of connections.entries()) {
      if (key(item) !== groupId) continue;
      if (position === 'start') { to = index; break; }
      to = index + 1;
    }
  } else return profile;

  // Within a section the visible order changes only if we pass a sibling.
  if (key(source) === groupId && !connections.slice(Math.min(from, to), Math.max(from, to))
    .some(item => key(item) === groupId)) return profile;
  connections.splice(to, 0, source.groupId === groupId ? source : { ...source, groupId });
  return { ...profile, connections };
}

export function stepConnection(profile, connectionId, direction) {
  const target = neighbor(connectionSiblings(profile, connectionId), connectionId, direction);
  return target ? moveConnection(profile, connectionId, {
    type: 'connection', id: target.id, position: direction < 0 ? 'before' : 'after',
  }) : profile;
}

function byName(a, b) {
  try { return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }); }
  catch {
    const left = a.name.toLowerCase(), right = b.name.toLowerCase();
    return left === right ? 0 : left < right ? -1 : 1;
  }
}

export function sortGroupsByName(profile) {
  const groups = [...profile.groups].sort(byName);
  return groups.every((item, i) => item === profile.groups[i]) ? profile : { ...profile, groups };
}

export function sortConnectionsByName(profile, groupId) {
  const key = sectionKey(profile);
  const sections = new Map();
  profile.connections.forEach((item, index) => {
    const id = key(item);
    if (groupId !== undefined && groupId !== id) return;
    if (!sections.has(id)) sections.set(id, []);
    sections.get(id).push(index);
  });
  const connections = [...profile.connections];
  for (const indices of sections.values()) {
    const sorted = indices.map(index => connections[index]).sort(byName);
    indices.forEach((index, i) => { connections[index] = sorted[i]; });
  }
  return connections.every((item, i) => item === profile.connections[i]) ? profile : { ...profile, connections };
}

export function restoreTabs(profile, saved) {
  const available = new Map(profile.connections.map(connection => [connection.id, connection]));
  const recorded = Array.isArray(saved?.tabs) ? saved.tabs
    : Array.isArray(saved?.ids) ? saved.ids.map(id => ({ id, connectionId: id })) : [];
  const tabs = [];
  const seen = new Set();
  for (const item of recorded) {
    const connection = available.get(item?.connectionId);
    if (!connection || typeof item.id !== 'string' || seen.has(item.id)) continue;
    if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(item.id)) continue;
    tabs.push({ id: item.id, connection });
    seen.add(item.id);
    if (tabs.length === 24) break;
  }
  return { tabs, active: seen.has(saved?.active) ? saved.active : tabs.at(-1)?.id ?? null };
}

export function savedTabs(sessions, active) {
  return { tabs: [...sessions].map(session => ({ id: session.id, connectionId: session.connection.id })), active };
}

export function connectionTabs(sessions, connectionId) {
  return [...sessions].filter(session => session.connection.id === connectionId);
}
