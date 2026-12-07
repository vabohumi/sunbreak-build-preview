export const parts = ['weapon', 'head', 'chest', 'arms', 'waist', 'legs', 'charm'];
export const partNames = ['武器', '頭', '胴', '腕', '腰', '脚', '護石'];
export const weaponTypes = ['大剣','太刀','片手剣','双剣','ハンマー','狩猟笛','ランス','ガンランス','スラッシュアックス','チャージアックス','操虫棍','ライトボウガン','ヘビィボウガン','弓'];

export function unlock(rule, progress) {
  if (rule === null) return {state: 'unknown', reason: '解放条件不明'};
  if (rule.all || rule.any) {
    const children = (rule.all || rule.any).map(child => unlock(child, progress));
    const decisive = rule.all ? 'locked' : 'open';
    const state = children.some(child => child.state === decisive) ? decisive
      : children.some(child => child.state === 'unknown') ? 'unknown'
      : rule.all ? 'open' : 'locked';
    return {state, reason: children.map(child => child.reason).join(rule.all ? ' ＋ ' : ' または ') || '条件なし'};
  }
  const {field, min, label} = rule;
  const value = field === 'flags' ? progress.flags?.[label] : progress[field];
  return {
    state: value == null ? 'unknown' : (min === undefined ? value === true : value >= min) ? 'open' : 'locked',
    reason: min === undefined ? label : label + ' ' + min + '以上',
  };
}

export function candidates(data, profile, query) {
  const notice = {locked: 0, unknown: 0};
  function eligible(item) {
    if (query.scope === 'owned') return (profile.owned[item.id] ?? 0) > 0;
    if (query.scope === 'all' || (profile.owned[item.id] ?? 0) > 0) return true;
    const {state} = unlock(item.unlock, profile.progress);
    if (state !== 'open') notice[state]++;
    return state === 'open';
  }
  const groups = parts.slice(0, 6).map(part => data.gear.filter(item =>
    item.part === part && (part !== 'weapon' || (item.type === query.weaponType &&
      (!query.element || item.element === query.element))) &&
    (!query.fixed[part] || query.fixed[part] === item.id) &&
    !query.excluded.includes(item.id) && eligible(item)));
  groups.push([null, ...profile.charms].filter(charm =>
    (!query.fixed.charm || query.fixed.charm === (charm?.id ?? 'none')) &&
    !query.excluded.includes(charm?.id ?? 'none')));
  return {groups, jewels: data.jewels.filter(eligible), notice};
}

export function addSkills(total, skills) {
  for (const [id, level] of Object.entries(skills)) total[id] = (total[id] ?? 0) + level;
}

export function evaluate(result, data, profile, query, allowed = candidates(data, profile, query)) {
  const {items, placements} = result;
  if (items.length !== parts.length || items.some((item, i) => !allowed.groups[i].includes(item))) return null;
  const position = new Set();
  const raw = {};
  const used = {};
  const empty = [0, 0, 0, 0];
  const rows = items.map(item => {
    if (!item) return null;
    addSkills(raw, item.skills);
    const owned = item.part === 'charm' || (profile.owned[item.id] ?? 0) > 0;
    return {item, owned, availability: item.part === 'charm'
      ? {state: 'unknown', reason: '護石の合法性は未検証'} : unlock(item.unlock, profile.progress),
      slots: item.slots.map(level => ({level}))};
  });
  for (const {part, slot, id} of placements) {
    const target = rows[part]?.slots[slot];
    const jewel = allowed.jewels.find(item => item.id === id);
    if (!target || !jewel || target.level < jewel.level || position.has(part + ':' + slot)) return null;
    position.add(part + ':' + slot);
    const count = used[id] = (used[id] ?? 0) + 1;
    const owned = count <= (profile.owned[id] ?? 0);
    if (query.scope === 'owned' && !owned) return null;
    Object.assign(target, {jewel, owned, availability: unlock(jewel.unlock, profile.progress)});
    addSkills(raw, jewel.skills);
  }
  let missing = 0;
  let unknown = 0;
  function tally(owned, availability) {
    if (!owned) {
      if (availability.state === 'open') missing++;
      else unknown++;
    }
  }
  for (const row of rows.filter(Boolean)) {
    tally(row.owned, row.availability);
    for (const slot of row.slots) {
      if (slot.jewel) tally(slot.owned, slot.availability);
      else empty[4 - slot.level]++;
    }
  }
  const effective = Object.fromEntries(data.skills.map(skill =>
    [skill.id, Math.min(skill.max, Math.max(0, raw[skill.id] ?? 0))]));
  let priority = 0;
  let wanted = 0;
  for (const rule of query.rules) {
    const level = effective[rule.id];
    if ((rule.mode === 'required' && level < rule.level) || (rule.mode === 'banned' && level !== 0)) return null;
    if (rule.mode === 'priority') priority += Math.min(level, rule.level);
    if (rule.mode === 'wanted') wanted += Math.min(level, rule.level);
  }
  const key = JSON.stringify([items.map(item => item?.id ?? ''), placements]);
  return {rows, raw, effective, missing, unknown, empty, key, score: [priority, wanted, -unknown, -missing, ...empty]};
}

export function* search(data, profile, query, limit = 15, budget = 2400) {
  const start = performance.now();
  const allowed = candidates(data, profile, query);
  const best = [];
  let visited = 0;
  let matched = 0;
  if (allowed.groups.some(group => !group.length)) return {best, visited, matched, status: 'complete', ...allowed.notice};
  const items = [];
  const placements = [];
  const used = {};
  const required = query.rules.filter(rule => rule.mode === 'required');
  // Ignore quantity and competition for slots when computing an upper bound.
  const jewelMaximum = required.map(({id}) => Array.from({length: 5}, (_, level) =>
    allowed.jewels.reduce((best, jewel) => jewel.level <= level ? Math.max(best, jewel.skills[id] ?? 0) : best, 0)));
  const itemMaximum = item => required.map(({id}, i) => (item?.skills[id] ?? 0) +
    (item?.slots ?? []).reduce((sum, level) => sum + jewelMaximum[i][level], 0));
  const remaining = [required.map(() => 0)];
  const contributions = allowed.groups.map(group => group.map(itemMaximum));
  for (let part = parts.length - 1; part >= 0; part--) {
    remaining.unshift(remaining[0].map((sum, skill) =>
      sum + contributions[part].reduce((best, levels) => Math.max(best, levels[skill]), 0)));
  }
  const selected = required.map(() => 0);
  let partial = false;

  function* checkpoint() {
    if (++visited % 128 === 0) {
      yield {best, visited, matched};
      partial = visited >= 300000 || performance.now() - start >= budget;
    }
  }

  function* place(slots, index) {
    yield* checkpoint();
    if (partial) return;
    if (index === slots.length) {
      const result = evaluate({items, placements}, data, profile, query, allowed);
      if (result) {
        matched++;
        best.push(result);
        best.sort((a, b) => {
          for (let i = 0; i < a.score.length; i++) {
            if (a.score[i] !== b.score[i]) return b.score[i] - a.score[i];
          }
          return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
        });
        if (best.length > limit) best.pop();
      }
      return;
    }
    yield* place(slots, index + 1);
    const slot = slots[index];
    for (const jewel of allowed.jewels) {
      if (partial) return;
      if (jewel.level > slot.level || (query.scope === 'owned' && (used[jewel.id] ?? 0) >= (profile.owned[jewel.id] ?? 0))) continue;
      used[jewel.id] = (used[jewel.id] ?? 0) + 1;
      placements.push({part: slot.part, slot: slot.index, id: jewel.id});
      yield* place(slots, index + 1);
      placements.pop();
      used[jewel.id]--;
    }
  }

  function* equip(index) {
    yield* checkpoint();
    if (partial || required.some((rule, skill) => selected[skill] + remaining[index][skill] < rule.level)) return;
    if (index === parts.length) {
      const slots = items.flatMap((item, part) => (item?.slots ?? []).map((level, index) => ({level, index, part})));
      yield* place(slots, 0);
      return;
    }
    for (const [position, item] of allowed.groups[index].entries()) {
      if (partial) return;
      items[index] = item;
      const levels = contributions[index][position];
      levels.forEach((level, skill) => { selected[skill] += level; });
      yield* equip(index + 1);
      levels.forEach((level, skill) => { selected[skill] -= level; });
    }
  }
  yield* equip(0);
  return {best, visited, matched, status: partial ? 'partial' : 'complete', ...allowed.notice};
}

