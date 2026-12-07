export const hitzones = [['sever','斬'], ['blunt','打'], ['shot','弾'],
  ['fire','火'], ['water','水'], ['thunder','雷'], ['ice','氷'], ['dragon','龍']];

const text = (value, max = 100) => typeof value === 'string' && value.trim() && value.length <= max;
const id = value => typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,79}$/i.test(value);
function requireField(value) {
  if (!value) throw new Error('弱点早見表のJSON形式または項目を確認してください。');
}
function values(row) {
  return Object.fromEntries(hitzones.map(([key]) => {
    const raw = row[key];
    const value = typeof raw === 'string' && /^\d+(?:\.\d+)?$/.test(raw.trim()) ? Number(raw) : raw;
    requireField(value == null || value === '' || (Number.isFinite(value) && value >= 0 && value <= 200));
    return [key, value == null || value === '' ? null : value];
  }));
}
export function normalizeWeakness(records) {
  requireField(Array.isArray(records) && records.length > 0 && records.length <= 200);
  const seen = new Set();
  return records.map(monster => {
    requireField(monster && id(monster.id) && !seen.has(monster.id) && text(monster.name) &&
      Array.isArray(monster.parts) && monster.parts.length <= 60);
    seen.add(monster.id);
    const states = monster.states ?? [{id: 'normal', name: '通常'}];
    requireField(Array.isArray(states) && states.length > 0 && states.length <= 25 &&
      states.every(state => state && id(state.id) && text(state.name)) &&
      new Set(states.map(state => state.id)).size === states.length);
    const stateIds = new Set(states.map(state => state.id));
    const parts = monster.parts.map(part => {
      requireField(part && text(part.name));
      const rows = part.states ?? [{...part, id: states[0].id}];
      requireField(Array.isArray(rows) && rows.length <= states.length &&
        rows.every(row => row && stateIds.has(row.id)) &&
        new Set(rows.map(row => row.id)).size === rows.length);
      return {name: part.name, states: rows.map(row => ({id: row.id, ...values(row)}))};
    });
    return {
      id: monster.id, name: monster.name, status: text(monster.status) ? monster.status : '未検証',
      states: states.map(state => ({id: state.id, name: state.name})),
      parts, source_ids: Array.isArray(monster.source_ids)
        ? monster.source_ids.filter(source => text(source, 200)).slice(0, 20) : [],
    };
  });
}

