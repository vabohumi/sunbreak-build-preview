export const parts = ['weapon', 'head', 'chest', 'arms', 'waist', 'legs', 'charm'];
export const partNames = ['武器', '頭', '胴', '腕', '腰', '脚', '護石'];
export const weaponTypes = ['大剣','太刀','片手剣','双剣','ハンマー','狩猟笛','ランス','ガンランス','スラッシュアックス','チャージアックス','操虫棍','ライトボウガン','ヘビィボウガン','弓'];

export const armorParts = parts.slice(1, 6);

export function augmentedGear(data, records = []) {
  const tops = new Map(data.skills.map(skill => [skill.id, skill.max]));
  const bases = new Map(data.gear.filter(item => armorParts.includes(item.part)).map(item => [item.id, item]));
  return records.flatMap(record => {
    const base = bases.get(record.baseId);
    if (!base) return [];
    const skills = {...base.skills};
    for (const [id, delta] of Object.entries(record.changes)) {
      const level = (skills[id] ?? 0) + delta;
      if (!tops.has(id) || level < 0 || level > tops.get(id)) return [];
      if (level) skills[id] = level;
      else delete skills[id];
    }
    return [{...base, id: record.id, name: base.name + '（錬成 ' + record.number + '）',
      augmentation: record, skills, slots: record.slots}];
  });
}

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

function availability(item, progress, estimateRank) {
  const value = unlock(item.unlock, progress);
  if (!estimateRank || value.state === 'locked') return value;
  if (item.rank === 'Master' && (progress.dlc === false || progress.mr === 0 || (progress.mr == null && progress.hr != null && progress.hr < 4))) {
    return {state: 'locked', reason: 'マスターランク装備：MR1以上・DLCが必要'};
  }
  if (item.rank === 'Upper' && progress.hr != null && progress.hr < 4 && !(progress.mr > 0)) {
    return {state: 'locked', reason: '上位装備：HR4以上が必要'};
  }
  if (value.state === 'unknown') {
    const rank = {Lower: '下位', Upper: '上位', Master: 'マスターランク'}[item.rank];
    if (rank) return {state: 'unknown', reason: rank + '／個別の解放・生産条件は未確認'};
  }
  return value;
}

export function candidates(data, profile, query) {
  const notice = {locked: 0, unknown: 0, tentative: 0};
  function eligible(item) {
    if (query.scope === 'owned') return (profile.owned[item.id] ?? 0) > 0;
    if (query.scope === 'all' || (profile.owned[item.id] ?? 0) > 0) return true;
    const {state} = availability(item, profile.progress, data.kind === 'game');
    if (state === 'unknown' && data.kind === 'game' && query.includeUnknown !== false) {
      notice.tentative++;
      return true;
    }
    if (state !== 'open') notice[state]++;
    return state === 'open';
  }
  const variants = query.augmentation === 'normal' ? [] : augmentedGear(data, profile.augments);
  const groups = parts.slice(0, 6).map(part => [...variants, ...data.gear].filter(item =>
    item.part === part && (part !== 'weapon' || (item.type === query.weaponType &&
      (!query.element || item.element === query.element || (query.element !== '無' && item.subElement === query.element)))) &&
    (!query.fixed[part] || query.fixed[part] === item.id) &&
    !query.excluded.includes(item.id) && (item.augmentation || eligible(item))));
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
  if (query.augmentation === 'only' && !items.some(item => item?.augmentation)) return null;
  const position = new Set();
  const raw = {};
  const used = {};
  const empty = [0, 0, 0, 0];
  const rows = items.map(item => {
    if (!item) return null;
    addSkills(raw, item.skills);
    const owned = Boolean(item.augmentation) || item.part === 'charm' || (profile.owned[item.id] ?? 0) > 0;
    return {item, owned, availability: item.part === 'charm'
      ? {state: 'unknown', reason: '護石の合法性は未検証'} : item.augmentation
        ? {state: 'open', reason: '所持品に登録した傀異錬成防具'} : availability(item, profile.progress, data.kind === 'game'),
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
    Object.assign(target, {jewel, owned, availability: availability(jewel, profile.progress, data.kind === 'game')});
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
  const attack = items[0]?.attack ?? 0;
  const affinity = items[0]?.affinity ?? 0;
  const defense = items.reduce((sum, item) => sum + (item?.defense ?? 0), 0);
  const performance = data.kind === 'game' ? [attack, affinity, defense] : [];
  const score = data.kind === 'game'
    ? [priority, wanted, ...performance, ...empty, -unknown, -missing]
    : [priority, wanted, -unknown, -missing, ...empty];
  return {rows, raw, effective, missing, unknown, empty, key, attack, affinity, defense, score};
}

export function* search(data, profile, query, limit = 15, budget = 2400) {
  const start = performance.now();
  const allowed = candidates(data, profile, query);
  const localGame = data.kind === 'game';
  const positive = query.rules.filter(rule => rule.mode !== 'banned');
  function estimate(item) {
    return positive.reduce((score, rule) => score + Math.min(rule.level, item?.skills[rule.id] ?? 0) *
      (rule.mode === 'required' ? 60 : rule.mode === 'priority' ? 12 : 4), 0) +
      (item?.slots ?? []).reduce((score, level) => score + level, 0) +
      (item?.attack ?? 0) * 100 + (item?.affinity ?? 0) * .1 + (item?.defense ?? 0) * .3;
  }
  if (localGame) {
    const banned = query.rules.filter(rule => rule.mode === 'banned').map(rule => rule.id);
    const allowedSkill = item => !banned.some(id => (item?.skills[id] ?? 0) > 0);
    allowed.groups = allowed.groups.map(group => group.filter(allowedSkill)
      .map(item => ({item, score: estimate(item)})).sort((a, b) => b.score - a.score).map(entry => entry.item));
    allowed.jewels = allowed.jewels.filter(jewel => allowedSkill(jewel) &&
      positive.some(rule => (jewel.skills[rule.id] ?? 0) > 0))
      .map(item => ({item, score: estimate(item)})).sort((a, b) => b.score - a.score).map(entry => entry.item);
  }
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
  const remainingAugmented = allowed.groups.map(group => group.some(item => item?.augmentation));
  for (let i = parts.length - 2; i >= 0; i--) remainingAugmented[i] ||= remainingAugmented[i + 1];
  for (let part = parts.length - 1; part >= 0; part--) {
    remaining.unshift(remaining[0].map((sum, skill) =>
      sum + contributions[part].reduce((best, levels) => Math.max(best, levels[skill]), 0)));
  }
  const selected = required.map(() => 0);
  const activeLevels = {};
  let partial = false;
  let skippedPlacements = false;
  let placementVisits = 0;
  let bestPlacement;

  function compare(a, b) {
    for (let i = 0; i < a.score.length; i++) {
      if (a.score[i] !== b.score[i]) return b.score[i] - a.score[i];
    }
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  }
  function keep(result) {
    matched++;
    best.push(result);
    best.sort(compare);
    if (best.length > limit) best.pop();
  }

  function* checkpoint() {
    if (++visited % 128 === 0) {
      yield {best, visited, matched};
      partial = visited >= 300000 || performance.now() - start >= budget;
    }
  }

  function* place(slots, index) {
    if (localGame && ++placementVisits > 512) {
      skippedPlacements = true;
      return;
    }
    yield* checkpoint();
    if (partial) return;
    if (index === slots.length) {
      const result = evaluate({items, placements}, data, profile, query, allowed);
      if (result && !localGame) keep(result);
      if (result && localGame && (!bestPlacement || compare(result, bestPlacement) < 0)) bestPlacement = result;
      return;
    }
    const slot = slots[index];
    if (!localGame) yield* place(slots, index + 1);
    for (const jewel of allowed.jewels) {
      if (partial) return;
      if (jewel.level > slot.level || (query.scope === 'owned' && (used[jewel.id] ?? 0) >= (profile.owned[jewel.id] ?? 0))) continue;
      if (localGame && !positive.some(rule => (jewel.skills[rule.id] ?? 0) > 0 && (activeLevels[rule.id] ?? 0) < rule.level)) continue;
      used[jewel.id] = (used[jewel.id] ?? 0) + 1;
      placements.push({part: slot.part, slot: slot.index, id: jewel.id});
      if (localGame) addSkills(activeLevels, jewel.skills);
      yield* place(slots, index + 1);
      if (localGame) for (const [id, level] of Object.entries(jewel.skills)) activeLevels[id] -= level;
      placements.pop();
      used[jewel.id]--;
    }
    if (localGame && !partial) yield* place(slots, index + 1);
  }

  function* equip(index, hasAugment = false) {
    yield* checkpoint();
    if (partial || required.some((rule, skill) => selected[skill] + remaining[index][skill] < rule.level)) return;
    if (query.augmentation === 'only' && !hasAugment && !remainingAugmented[index]) return;
    if (index === parts.length) {
      const slots = items.flatMap((item, part) => (item?.slots ?? []).map((level, index) => ({level, index, part})));
      if (localGame) slots.sort((a, b) => a.level - b.level);
      placementVisits = 0;
      bestPlacement = undefined;
      if (localGame) {
        for (const id of Object.keys(activeLevels)) activeLevels[id] = 0;
        for (const item of items) if (item) addSkills(activeLevels, item.skills);
      }
      yield* place(slots, 0);
      if (bestPlacement) keep(bestPlacement);
      return;
    }
    for (const [position, item] of allowed.groups[index].entries()) {
      if (partial) return;
      items[index] = item;
      const levels = contributions[index][position];
      levels.forEach((level, skill) => { selected[skill] += level; });
      yield* equip(index + 1, hasAugment || Boolean(item?.augmentation));
      levels.forEach((level, skill) => { selected[skill] -= level; });
    }
  }
  yield* equip(0);
  return {best, visited, matched, status: partial || skippedPlacements ? 'partial' : 'complete', ...allowed.notice};
}

