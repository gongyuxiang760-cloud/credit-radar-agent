import { all } from '../db.js';

export function scopeFor(user) {
  if (!user) return { type: 'none', userIds: [], teamIds: [] };
  if (user.role === 'admin') return { type: 'all', userIds: null, teamIds: null };
  if (user.role === 'manager') {
    const teams = all('SELECT id FROM teams WHERE id = ? OR parent_id = ?', user.team_id, user.team_id).map((t) => t.id);
    for (const t of [...teams]) {
      const children = all('SELECT id FROM teams WHERE parent_id = ?', t).map((x) => x.id);
      for (const c of children) if (!teams.includes(c)) teams.push(c);
    }
    const placeholders = teams.map(() => '?').join(',') || 'NULL';
    const users = all(`SELECT id FROM users WHERE team_id IN (${placeholders}) AND active = 1`, ...teams).map((u) => u.id);
    if (!users.includes(user.id)) users.push(user.id);
    return { type: 'team', userIds: users, teamIds: teams };
  }
  return { type: 'self', userIds: [user.id], teamIds: user.team_id ? [user.team_id] : [] };
}

export function ownerSql(scope, column = 'owner_id') {
  if (scope.type === 'all') return { sql: '1=1', params: [] };
  if (!scope.userIds.length) return { sql: '1=0', params: [] };
  return { sql: `${column} IN (${scope.userIds.map(() => '?').join(',')})`, params: [...scope.userIds] };
}

export function canAccessOwner(user, ownerId) {
  const scope = scopeFor(user);
  return scope.type === 'all' || scope.userIds.includes(Number(ownerId));
}

export function scopeLabel(scope) {
  if (scope.type === 'all') return '全公司';
  if (scope.type === 'team') return '我的团队';
  return '我的客户';
}
