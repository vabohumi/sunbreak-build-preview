import {parts, weaponTypes} from './engine.js';
import {normalizeWeakness} from './weakness.js';

export const appVersion = '0.1.0';
export const initial = () => ({progress: {hr: null, mr: null, research: null, dlc: true, flags: {}}, owned: {}, charms: [], augments: [], sets: [], query: null, weakness: []});
export const validId = id => typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(id) &&
  !Object.hasOwn(Object.prototype, id);
const integer = (value, max, min = 0) => Number.isInteger(value) && value >= min && value <= max;
const list = (value, max) => Array.isArray(value) && value.length <= max;
const object = value => Boolean(value && Object.getPrototypeOf(value) === Object.prototype);
const name = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 80;
const slots = value => list(value, 3) && value.every(level => integer(level, 4, 1));
const elements = ['無','火','水','雷','氷','龍','毒','麻痺','睡眠','爆破'];
export {elements};
function check(condition, message) {
  if (!condition) throw new Error(message);
}
const unique = entries => new Set(entries.map(entry => entry.id)).size === entries.length;
const flag = value => value === null || typeof value === 'boolean';

function validUnlock(rule, depth = 0) {
  if (rule === null) return true;
  if (!object(rule) || depth > 8) return false;
  if ('all' in rule || 'any' in rule) {
    const children = rule.all ?? rule.any;
    return Object.keys(rule).length === 1 && list(children, 20) && children.every(child => validUnlock(child, depth + 1));
  }
  if (['hr', 'mr', 'research'].includes(rule.field)) return name(rule.label) && integer(rule.min, 999, 1);
  return ['dlc', 'flags'].includes(rule.field) && name(rule.label) && !Object.hasOwn(rule, 'min');
}

export function validateCatalog(data) {
  check(object(data) && data.schemaVersion === 1 && validId(data.version) && Array.isArray(data.gameBuilds), 'カタログの版を確認できません。');
  check(list(data.skills, 500) && data.skills.every(s => object(s) && validId(s.id) && name(s.name) && integer(s.max, 20, 1)) && unique(data.skills), 'スキルデータに不整合があります。');
  const validItem = item => object(item) && validId(item.id) && name(item.name) &&
    validUnlock(item.unlock) && object(item.skills) &&
    Object.entries(item.skills).every(([id, level]) => integer(level, data.skills.find(s => s.id === id)?.max, 1));
  check(list(data.gear, 20000) && data.gear.every(item => validItem(item) && parts.slice(0, 6).includes(item.part) &&
    slots(item.slots) && (item.part !== 'weapon' || (weaponTypes.includes(item.type) && elements.includes(item.element)))), '装備データに不整合があります。');
  check(list(data.jewels, 1000) && data.jewels.every(item => validItem(item) && integer(item.level, 4, 1)) &&
    unique([...data.gear, ...data.jewels]), '装飾品データに不整合があります。');
  return data;
}

export function validateQuery(query, data, charms, allowMissing = false) {
  check(object(query) && weaponTypes.includes(query.weaponType), '武器種を選択してください。');
  check(['owned','craft','all'].includes(query.scope) && (query.element === '' || elements.includes(query.element)), '検索範囲・属性を確認してください。');
  check(query.includeUnknown === undefined || typeof query.includeUnknown === 'boolean', '解放未確認候補の設定を確認してください。');
  check(query.augmentation === undefined || ['include', 'normal', 'only'].includes(query.augmentation), '傀異錬成の検索設定を確認してください。');
  check(list(query.rules, 500), 'スキル条件が多すぎます。');
  const seen = new Set();
  for (const rule of query.rules) {
    check(object(rule) && validId(rule.id), 'スキルを選択してください。');
    const skill = data.skills.find(skill => skill.id === rule.id);
    check(skill || allowMissing, 'スキルが現行カタログにありません。');
    check(!seen.has(rule.id), (skill?.name ?? rule.id) + ' の条件を1行にまとめてください。');
    seen.add(rule.id);
    check(['required','priority','wanted','banned'].includes(rule.mode) &&
      integer(rule.level, allowMissing ? 20 : skill.max, 1), (skill?.name ?? rule.id) + ' の条件とレベルを確認してください。');
  }
  check(object(query.fixed) && list(query.excluded, 20000) && query.excluded.every(validId), '固定・除外を確認してください。');
  for (const [part, id] of Object.entries(query.fixed)) {
    const found = part === 'charm' ? id === 'none' || charms.some(c => c.id === id)
      : data.gear.some(item => item.id === id && item.part === part);
    check(parts.includes(part) && validId(id) && (found || allowMissing), '固定装備を選び直してください。');
    check(!query.excluded.includes(id), '固定した装備が除外されています。');
  }
}

export function setSnapshot(result, query, version, name) {
  return {
    id: crypto.randomUUID(), name, version, query, createdAt: new Date().toISOString(),
    items: result.rows.map(row => row?.item.id ?? null),
    placements: result.rows.flatMap((row, part) => (row?.slots ?? []).flatMap((slot, index) =>
      slot.jewel ? [{part, slot: index, id: slot.jewel.id}] : [])),
    summary: result.rows.map(row => row ? row.item.name + row.slots.map(slot =>
      ' / Lv' + slot.level + ' ' + (slot.jewel?.name ?? '空き')).join('') : '護石なし'),
  };
}

export function validateRecords(profile, data) {
  const {progress, owned, charms, sets, query} = profile;
  const augments = profile.augments === undefined ? [] : profile.augments;
  check(object(progress) && ['hr','mr','research'].every(key => progress[key] === null || integer(progress[key], 999)) &&
    flag(progress.dlc) && object(progress.flags) && Object.entries(progress.flags).length <= 500 &&
    Object.entries(progress.flags).every(([key, value]) => name(key) && flag(value)), '進行度データが破損しています。');
  check(object(owned) && Object.entries(owned).length <= 21000 &&
    Object.entries(owned).every(([id, count]) => validId(id) && integer(count, 999, 1)), '所持品データが破損しています。');
  check(list(charms, 500) && charms.every(c => object(c) && validId(c.id) && c.part === 'charm' && name(c.name) &&
    slots(c.slots) && object(c.skills) && Object.entries(c.skills).length <= 2 &&
    Object.entries(c.skills).every(([id, value]) => validId(id) && integer(value, 20, 1)) &&
    (c.notes === undefined || (list(c.notes, 2 - Object.keys(c.skills).length) &&
      c.notes.every(skill => object(skill) && name(skill.name) && integer(skill.level, 20, 1))))) &&
    unique(charms), '護石データが破損しています。');
  check(list(augments, 1000) && augments.every(record => object(record) && validId(record.id) &&
    record.id.startsWith('augment-') && validId(record.baseId) && integer(record.number, 99999, 1) &&
    slots(record.slots) && object(record.changes) && Object.entries(record.changes).length <= 500 &&
    Object.entries(record.changes).every(([id, delta]) => validId(id) && integer(delta, 20, -20) && delta !== 0)) &&
    unique(augments) && new Set(augments.map(record => record.baseId + ':' + record.number)).size === augments.length,
  '傀異錬成防具のデータが破損しています。');
  check(list(sets, 500) && sets.every(s => object(s) && validId(s.id) && validId(s.version) && name(s.name) &&
    typeof s.createdAt === 'string' && Number.isFinite(Date.parse(s.createdAt)) &&
    list(s.items, 7) && s.items.length === 7 && s.items.every((id, i) => validId(id) || (id === null && i === 6)) &&
    list(s.placements, 21) && s.placements.every(p => object(p) && integer(p.part, 6) && integer(p.slot, 2) && validId(p.id)) &&
    list(s.summary, 7) && s.summary.length === 7 && s.summary.every(row => typeof row === 'string' && row.length <= 450)) &&
    unique(sets), 'マイセットデータが破損しています。');
  if (query !== null) validateQuery(query, data, charms, true);
  for (const set of sets) validateQuery(set.query, data, charms, true);
  if (profile.weakness !== undefined && (!Array.isArray(profile.weakness) || profile.weakness.length)) normalizeWeakness(profile.weakness);
  return profile;
}

export async function digest(contents) {
  const hash = await crypto.subtle.digest('SHA-256', contents);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function loadCatalog() {
  const response = await fetch('./catalog-manifest.json');
  if (!response.ok) throw new Error('データ目録を取得できません。');
  const manifest = await response.json();
  if (manifest.schemaVersion !== 1 || !/^catalog-[a-z0-9-]+\.json$/.test(manifest.path)) throw new Error('データ目録の形式が不明です。');
  const file = await fetch('./' + manifest.path);
  if (!file.ok) throw new Error('カタログを取得できません。');
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength !== manifest.bytes || await digest(bytes) !== manifest.sha256) throw new Error('カタログの整合性を確認できません。');
  const data = validateCatalog(JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes)));
  if (data.version !== manifest.dataVersion) throw new Error('カタログの版が一致しません。');
  return {data, localImport: manifest.localImport};
}

export async function readDeviceCatalog(bytes, expected) {
  const allowed = expected ? [expected, expected.previous].filter(entry => entry?.bytes === bytes.byteLength) : [];
  const hash = allowed.length ? await digest(bytes) : null;
  check(allowed.some(entry => entry.sha256 === hash),
    'この版に対応する実データファイルを選んでください。');
  const data = validateCatalog(JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes)));
  check(data.kind === 'game' && data.version === expected.version, '実データの版が一致しません。');
  return data;
}

