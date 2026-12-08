import {parts, partNames, weaponTypes, armorParts, augmentedGear, evaluate, candidates} from './engine.js';
import {appVersion, initial, elements, loadCatalog, readDeviceCatalog, setSnapshot, validateQuery, validateRecords} from './model.js';
import {openStore, read, write, backup, importBackup, saveEquipmentFile, readCatalogFile, saveCatalogFile} from './storage.js';
import {readCharmPhoto} from './charm-ocr.js';
import {recommendedSkills} from './skill-guide.js';
import {readingParts, showFurigana} from './furigana.js';
import {uiReadings} from './ui-readings.js';

const app = document.querySelector('#app');
const globalStatus = document.querySelector('#global-status');
let catalog, db, saved, worker, update;
let deviceCatalogInfo;
let deviceCatalogActive = false;
let sharedCatalog = false;
let skillLookup = [];
let writing = false;
let jobId = 0;
let pendingSearch = 0;
let offline = 'オフライン準備を確認しています。';
let draft;
let resultState;
let referencePhoto;
const scopeNames = {all: '全装備', craft: '現在作成可能', owned: '所持のみ'};
const modes = {required: '必須', priority: '優先', wanted: '希望', banned: '禁止'};
let flags = [];

function node(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) element.addEventListener(key.slice(2), value);
    else if (key in element) element[key] = value;
    else element.setAttribute(key, value);
  }
  element.append(...children.flat().filter(child => child != null));
  return element;
}
const p = (text, className = '') => node('p', {className}, text);
const panel = (...children) => node('section', {className: 'panel'}, ...children);
const label = (name, field) => node('label', {}, node('span', {}, name), field);
const actions = (...children) => node('div', {className: 'actions'}, ...children);
const grid = (...children) => node('div', {className: 'grid'}, ...children);
const details = (title, ...children) => node('details', {}, node('summary', {}, title), ...children);
const heading = title => node('h2', {}, title);
const button = (title, onclick, primary = false) => node('button', {type: 'button', onclick, className: primary ? 'primary' : ''}, title);
const submit = title => node('button', {type: 'submit', className: 'primary'}, title);
const input = (type, props = {}) => node('input', {type, ...props});
function select(options, value, props = {}) {
  const field = node('select', props, options.map(([id, title]) => node('option', {value: id}, title)));
  field.value = String(value ?? '');
  if (field.selectedIndex < 0) field.selectedIndex = 0;
  return field;
}
const option = values => values.map(value => [value, value]);
const catalogOptions = entries => entries.map(item => [item.id, item.name]);
const slotText = levels => levels.length ? levels.length + '枠 · ' + levels.map(level => 'Lv' + level).join(' / ') : '0枠';
const equipmentOptions = entries => entries.map(item => [item.id, item.name + ' · ' + slotText(item.slots)]);
const gearOptions = () => [...equipmentOptions(catalog.gear), ...catalog.jewels.map(item => [item.id, item.name + ' · 必要枠 Lv' + item.level])];
const searchText = value => value.trim().normalize('NFKC').toLowerCase();
const kanaSearch = value => searchText(value).replace(/[ァ-ヶ]/g, char => String.fromCharCode(char.charCodeAt(0) - 0x60));
const errorText = error => error?.message || '処理に失敗しました。';

function message(text = '', error = false) {
  globalStatus.hidden = !text;
  globalStatus.textContent = text;
  globalStatus.className = error ? 'error' : '';
}

async function persist(change, success = '') {
  if (writing) throw new Error('保存処理の完了を待ってから再試行してください。');
  writing = true;
  try {
    const next = structuredClone(saved.records);
    change(next);
    validateRecords(next, catalog);
    next.progress.dlc = true;
    saved = await write(db, saved.revision, next);
    if (success) message(success);
  } finally {
    writing = false;
  }
}

async function edit(change, success, refresh = true) {
  try {
    await persist(change, success);
    if (refresh) render();
    return true;
  } catch (error) {
    message(errorText(error), true);
    return false;
  }
}

function ruleRow(rule, container) {
  const keyword = input('search', {placeholder: '例：弱点特効、じゃくてん'});
  const id = select([['', '選択'], ...catalogOptions(catalog.skills)], rule.id, {required: true});
  const mode = select(Object.entries(modes), rule.mode);
  const level = select([], '', {required: true, className: 'rule-level'});
  function sync() {
    const maximum = catalog.skills.find(skill => skill.id === id.value)?.max;
    const previous = Number(level.value) || rule.level || 1;
    level.disabled = !maximum || mode.value === 'banned';
    if (level.disabled) {
      level.replaceChildren(node('option', {value: String(previous)}, mode.value === 'banned' ? '対象外' : '—'));
      return;
    }
    level.replaceChildren(...Array.from({length: maximum}, (_, index) => {
      const value = index + 1;
      return node('option', {value: String(value)}, 'Lv' + value + (value === maximum ? '（上限）' : ''));
    }));
    level.value = String(Math.min(previous, maximum));
  }
  function matchingSkills() {
    const term = kanaSearch(keyword.value);
    return skillLookup.filter(entry => !term || entry.name.includes(term) || entry.reading.includes(term));
  }
  keyword.addEventListener('input', () => {
    const selected = id.value;
    const matching = matchingSkills();
    const options = matching.map(entry => entry.skill);
    const current = selected && catalog.skills.find(skill => skill.id === selected);
    if (current && !options.includes(current)) options.unshift(current);
    id.replaceChildren(node('option', {value: ''}, matching.length ? 'スキルを選択' : '一致するスキルがありません'),
      ...options.map(skill => node('option', {value: skill.id}, skill.name)));
    id.value = selected;
  });
  keyword.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    const matching = matchingSkills();
    if (matching.length === 1) {
      id.value = matching[0].skill.id;
      id.dispatchEvent(new Event('change', {bubbles: true}));
    }
    id.focus();
  });
  id.addEventListener('change', sync);
  mode.addEventListener('change', sync);
  const searchLabel = label('スキル名を検索', keyword);
  searchLabel.className = 'rule-search';
  const row = node('div', {className: 'rule'}, searchLabel, label('スキル', id), label('条件', mode), label('Lv', level),
    button('削除', () => { row.remove(); container.dispatchEvent(new Event('change', {bubbles: true})); }));
  row.valueOf = () => ({id: id.value, mode: mode.value, level: mode.value === 'banned' ? 1 : Number(level.value)});
  sync();
  container.append(row);
  return keyword;
}

function searchView() {
  const query = draft ?? saved.records.query ?? {scope: 'all', rules: [], fixed: {}, excluded: []};
  const weaponType = select([['', '武器種を選択'], ...option(weaponTypes)], query.weaponType, {required: true});
  const scope = select(Object.entries(scopeNames), query.scope);
  const augmentation = select([['include', '通常・錬成済みを含める'], ['normal', '通常防具のみ'],
    ['only', '錬成済みを1個以上使う']], query.augmentation ?? 'include');
  const variants = augmentedGear(catalog, saved.records.augments);
  const includeUnknown = input('checkbox', {checked: query.includeUnknown !== false});
  const uncertainty = node('label', {className: 'check', hidden: catalog.kind !== 'game' || scope.value !== 'craft'}, includeUnknown,
    '進行度で除外できない解放未確認の装備も含める');
  scope.addEventListener('change', () => { uncertainty.hidden = catalog.kind !== 'game' || scope.value !== 'craft'; });
  const element = select([['', '指定なし'], ...option(elements)], query.element);
  const rows = node('div');
  for (const rule of query.rules) ruleRow(rule, rows);
  const fixedItems = part => [...catalog.gear, ...(augmentation.value === 'normal' ? [] : variants)].filter(item =>
    item.part === part && (part !== 'weapon' || item.type === weaponType.value));
  const fixed = parts.map((part, i) => label(partNames[i], select([['', '指定なし'], ...(part === 'charm'
    ? [['none', '護石なし'], ...equipmentOptions(saved.records.charms)] : equipmentOptions(fixedItems(part)))], query.fixed[part])));
  weaponType.addEventListener('change', () => {
    const field = fixed[0].lastChild;
    field.replaceChildren(...[['', '指定なし'], ...equipmentOptions(fixedItems('weapon'))]
      .map(([id, title]) => node('option', {value: id}, title)));
  });
  augmentation.addEventListener('change', () => {
    for (const part of armorParts) {
      const field = fixed[parts.indexOf(part)].lastChild;
      const previous = field.value;
      field.replaceChildren(...[['', '指定なし'], ...equipmentOptions(fixedItems(part))]
        .map(([id, title]) => node('option', {value: id}, title)));
      field.value = previous;
      if (field.selectedIndex < 0) field.selectedIndex = 0;
    }
  });
  const exclusions = node('div', {className: 'scroll'});
  const excluded = new Set(query.excluded);
  const exclusionFilter = input('search', {placeholder: '装備名で絞り込む'});
  const exclusionCount = p('', 'compact');
  const exclusionItems = [...catalogOptions(catalog.gear), ...catalogOptions(variants), ...catalogOptions(saved.records.charms)];
  function updateExclusions() {
    const term = searchText(exclusionFilter.value);
    const matches = exclusionItems.filter(([id, name]) => term ? searchText(name).includes(term) : excluded.has(id));
    const visible = catalog.kind === 'game' ? matches.slice(0, 60) : (term ? matches : exclusionItems);
    exclusionCount.textContent = '除外 ' + excluded.size + '件' +
      (catalog.kind === 'game' ? (term ? ' ／ 一致 ' + matches.length + '件（最大60件表示）' : ' ／ 装備名を入力して候補を表示') : '');
    exclusions.replaceChildren(...visible.map(([id, name]) => {
      const check = input('checkbox', {value: id, checked: excluded.has(id), onchange: () => {
        if (check.checked) excluded.add(id);
        else excluded.delete(id);
        updateExclusions();
        exclusions.querySelector('[value="' + id + '"]')?.focus();
      }});
      return node('label', {className: 'check'}, check, name);
    }));
  }
  exclusionFilter.addEventListener('input', updateExclusions);
  updateExclusions();
  const block = node('div', {id: 'results'});
  const inline = node('p', {className: 'error', role: 'alert', tabIndex: -1, hidden: true});
  const collect = () => ({
    weaponType: weaponType.value, scope: scope.value, element: element.value,
    augmentation: augmentation.value,
    rules: Array.from(rows.children, row => row.valueOf()),
    fixed: Object.fromEntries(fixed.map((field, i) => [parts[i], field.lastChild.value]).filter(([, value]) => value)),
    excluded: [...excluded],
    ...(catalog.kind === 'game' ? {includeUnknown: includeUnknown.checked} : {}),
  });
  const form = node('form', {id: 'query', onchange: () => { draft = collect(); }, onsubmit: async event => {
    event.preventDefault();
    if (pendingSearch) return;
    inline.hidden = true;
    const query = collect();
    draft = query;
    let ticket = 0;
    try {
      validateQuery(query, {...catalog, gear: [...catalog.gear, ...(query.augmentation === 'normal' ? [] : variants)]}, saved.records.charms);
      worker?.terminate();
      worker = null;
      ticket = pendingSearch = ++jobId;
      resultState = {status: 'running', best: [], matched: 0, query};
      renderResults();
      await persist(records => { records.query = query; });
      if (pendingSearch !== ticket) return;
      pendingSearch = 0;
      startSearch(query);
    } catch (error) {
      if (ticket && pendingSearch === ticket) {
        pendingSearch = 0;
        Object.assign(resultState, {status: 'error', error: errorText(error)});
        renderResults();
      }
      inline.textContent = errorText(error);
      inline.hidden = false;
      inline.focus();
    }
  }}, grid(label('武器種', weaponType), label('検索範囲', scope)), label('傀異錬成防具', augmentation), uncertainty,
  node('fieldset', {}, node('legend', {}, 'スキル条件'), rows,
    button('スキル条件を追加', () => {
      ruleRow({mode: 'required'}, rows).focus();
      draft = collect();
    }),
    p('必須条件を指定しない場合は探索範囲が広くなります。', 'compact')),
  node('details', {open: variants.some(item => query.fixed[item.part] === item.id)},
    node('summary', {}, '属性・装備固定・除外'), label('属性', element), grid(fixed),
    details('除外する装備', label('装備名で絞り込む', exclusionFilter), exclusionCount, exclusions)),
  inline, actions(submit('装備を検索'), button('リセット', resetSearch), button('検索を停止', stopSearch)));
  app.append(panel(heading('装備検索'), form), block);
  renderResults();
}

async function resetSearch() {
  if (!await edit(records => { records.query = null; }, '検索条件をリセットしました。', false)) return;
  stopSearch();
  draft = null;
  resultState = null;
  render();
}

function stopSearch() {
  if (!worker && !pendingSearch) return;
  pendingSearch = 0;
  worker?.terminate();
  worker = null;
  resultState.status = 'cancelled';
  renderResults(true);
}

function startSearch(query) {
  if (worker) worker.terminate();
  const id = ++jobId;
  const profile = structuredClone(saved.records);
  profile.charms = profile.charms.filter(charm => Object.entries(charm.skills).every(([skill, level]) =>
    level <= (catalog.skills.find(item => item.id === skill)?.max ?? 0)));
  resultState = {status: 'running', best: [], matched: 0, query, profile};
  renderResults();
  try {
    worker = new Worker(new URL('./worker.js', import.meta.url), {type: 'module'});
    const fail = text => {
      if (id !== jobId || !worker) return;
      worker.terminate();
      worker = null;
      Object.assign(resultState, {status: 'error', error: text});
      renderResults(true);
    };
    worker.onmessage = ({data}) => {
      if (data.jobId !== jobId || !worker) return;
      if (data.type === 'error') return fail(data.message);
      Object.assign(resultState, data);
      if (data.type === 'done') {
        worker.terminate();
        worker = null;
      }
      renderResults(data.type === 'done');
    };
    worker.onerror = () => fail('検索を実行できませんでした。');
    worker.postMessage({jobId: id, catalog, profile, query});
  } catch (error) {
    Object.assign(resultState, {status: 'error', error: errorText(error)});
    renderResults(true);
  }
}

function resultDetail(result) {
  function status(owned, availability) {
    const names = {open: '追加作成あり', locked: '未解放', unknown: '判定不明'};
    return (owned ? '所持' : names[availability.state]) + ' ／ ' + availability.reason;
  }
  return node('div', {},
    node('div', {}, catalog.skills.filter(skill => result.effective[skill.id]).map(skill =>
      node('span', {className: 'pill'}, skill.name + ' Lv' + result.effective[skill.id] +
        (result.raw[skill.id] > result.effective[skill.id] ? '（上限前 ' + result.raw[skill.id] + '）' : '')))),
    node('dl', {className: 'equipment'}, result.rows.map((row, i) => node('div', {},
      node('dt', {}, partNames[i]),
      node('dd', {}, node('strong', {}, row?.item.name ?? 'なし'),
        node('div', {className: 'compact'}, '通常スロット ' + slotText(row?.slots.map(slot => slot.level) ?? [])),
        row?.slots.length ? node('ul', {className: 'slot-list'}, row.slots.map((slot, j) => node('li', {},
          (j + 1) + '枠目 Lv' + slot.level + '　' + (slot.jewel?.name ?? '空き')))) : null,
        row ? details('所持・解放条件と装備情報', p(status(row.owned, row.availability)),
          row.slots.filter(slot => slot.jewel).map(slot => p(slot.jewel.name + '　' + status(slot.owned, slot.availability), 'compact')),
          itemDetails(row.item),
          row.slots.filter(slot => slot.jewel?.recipes?.length).map(slot => details(slot.jewel.name + 'の必要素材', itemDetails(slot.jewel)))) : null)))));
}

function itemDetails(item) {
  const methods = {product: '生産', change: '派生', process: '強化'};
  const resistances = item.resistances;
  return node('div', {},
    item.parentName ? p('強化元 ' + item.parentName, 'compact') : null,
    item.attack === undefined ? null : p('攻撃力 ' + item.attack + ' ／ 会心率 ' + item.affinity + '%' +
      (item.elementValue ? ' ／ ' + item.element + ' ' + item.elementValue : '') +
      (item.subElementValue ? ' ／ ' + item.subElement + ' ' + item.subElementValue : '') +
      ' ／ 百竜スロット ' + slotText(item.rampageSlots), 'compact'),
    item.augmentation ? p('錬成のスキル増減：' + augmentSkillsText(item.augmentation.changes), 'compact') : null,
    item.defense === undefined ? null : p((item.augmentation ? '錬成前の防御力 ' : '防御力 ') + item.defense + (resistances
      ? ' ／ 火 ' + resistances.fire + '・水 ' + resistances.water + '・雷 ' + resistances.thunder +
        '・氷 ' + resistances.ice + '・龍 ' + resistances.dragon : ''), 'compact'),
    item.recipes?.length ? details('必要素材', item.recipes.map(recipe => node('section', {},
      p((methods[recipe.method] ?? '生産') + (recipe.progressFlag ? ' ／ 解放条件は要照合' : ''), 'compact'),
      node('ul', {className: 'list'}, recipe.materials.map(material => node('li', {},
        (material.name ?? '素材ID ' + material.id) + ' × ' + material.count))),
      recipe.categoryCount ? p('素材カテゴリー別ポイント ' + recipe.categoryCount + ' が別途必要', 'compact') : null))) : null);
}

function exportEquipment(name, version, query, result, snapshot) {
  const lines = [
    name, 'サンブレイク装備シミュレーター', 'データ版: ' + version,
    version.startsWith('fixture-') ? '開発用の合成データ' : null,
    '武器種: ' + query.weaponType, '検索範囲: ' + scopeNames[query.scope], '',
  ].filter(line => line !== null);
  if (result) {
    for (const [index, row] of result.rows.entries()) {
      lines.push(partNames[index] + ': ' + (row?.item.name ?? 'なし'),
        '  通常スロット: ' + slotText(row?.slots.map(slot => slot.level) ?? []));
      for (const [position, slot] of (row?.slots ?? []).entries()) {
        lines.push('  ' + (position + 1) + '枠目 Lv' + slot.level + ': ' + (slot.jewel?.name ?? '空き'));
      }
    }
    lines.push('', '発動スキル');
    const skills = catalog.skills.filter(skill => result.effective[skill.id] > 0);
    lines.push(...(skills.length ? skills.map(skill => skill.name + ' Lv' + result.effective[skill.id]) : ['なし']));
  } else {
    lines.push('保存時の装備', ...snapshot.map((line, index) => partNames[index] + ': ' + line));
  }
  saveEquipmentFile(name, lines).catch(error => message(errorText(error), true));
}

function renderResults(focus = false) {
  const block = document.querySelector('#results');
  if (!block || !resultState) return;
  const state = resultState;
  const title = heading('検索結果');
  title.tabIndex = -1;
  const statuses = {
    running: '検索中… 検証済み ' + state.matched + ' 構成',
    complete: state.matched ? '検索完了 · ' + state.matched + ' 構成中 上位 ' + state.best.length + ' 件' : '条件を満たす装備が見つかりませんでした。',
    partial: '探索上限に達しました。検証済みの途中結果 ' + state.best.length + ' 件',
    cancelled: '検索を停止しました。検証済みの途中結果 ' + state.best.length + ' 件',
    error: '検索に失敗しました。' + (state.error ?? ''),
  };
  const cards = state.status === 'running' ? [] : state.best.map((result, index) => {
    const card = node('article', {},
      node('h3', {}, '候補 ' + (index + 1) + ' · 空き ' + result.empty.reduce((a, b) => a + b, 0) + '枠'),
      catalog.kind === 'game' ? p('武器攻撃力 ' + result.attack + ' ／ 会心率 ' + result.affinity + '% ／ 防御力 ' + result.defense +
        (result.unknown ? ' ／ 解放未確認 ' + result.unknown + '点' : ''), 'compact') : null,
      resultDetail(result),
      actions(button('マイセットに保存', async () => {
        const title = prompt('マイセットの名前', result.rows[0].item.name);
        if (!title?.trim()) return;
        const snapshot = setSnapshot(result, state.query, catalog.version, title.trim());
        await edit(records => { records.sets.push(snapshot); }, 'マイセットを保存しました。', false);
      }, true), button('ファイルに保存', () => exportEquipment(
        result.rows[0].item.name + ' 候補' + (index + 1), catalog.version, state.query, result))));
    card.className = 'result';
    return card;
  });
  block.replaceChildren(panel(title, node('p', {role: 'status'}, statuses[state.status]),
    catalog.kind === 'game' ? p('表示順：優先・希望スキル → 武器攻撃力 → 会心率 → 防御力 → 空きスロット。装備が同じ候補はまとめています。', 'compact') : null,
    state.query.scope === 'craft' && state.tentative ? p('進行度から除外できない解放未確認の装備・装飾品 ' + state.tentative + '件も探索対象です。各候補の解放状況を確認してください。', 'compact') : null,
    state.query.scope === 'craft' && (state.locked || state.unknown) ? p('解放不足 ' + state.locked + ' 件、条件不明 ' + state.unknown + ' 件を除外しました。全装備に切り替えて確認できます。', 'compact') : null,
    state.status === 'complete' && !state.matched ? p('範囲・所持数・固定装備・必須スキルを見直してください。', 'compact') : null,
    state.status === 'error' ? button('再実行', () => startSearch(state.query)) : null, cards));
  if (focus) title.focus({preventScroll: true});
}

function progressView() {
  const current = saved.records.progress;
  const numbers = ['hr','mr','research'].map(key => input('number', {min: 0, max: 999, value: current[key] ?? ''}));
  const states = [['', '未入力'], ['true', 'はい'], ['false', 'いいえ']];
  const quest = flags.map(flag => select(states, current.flags[flag]));
  const questFields = flags.map((flag, i) => node('div', {},
    label(flag + '完了', quest[i]),
    flag === '試験クエスト' && catalog.kind === 'synthetic'
      ? p('※ 試用データ専用の架空のクエストです。「はい」にすると、ほかの進行条件も満たした場合に、対応する試験装備が「現在作成可能」の候補に入ります。', 'compact')
      : null));
  const asFlag = field => field.value === '' ? null : field.value === 'true';
  return node('form', {onsubmit: event => {
    event.preventDefault();
    edit(records => {
      [records.progress.hr, records.progress.mr, records.progress.research] = numbers.map(field => field.value === '' ? null : field.valueAsNumber);
      flags.forEach((flag, i) => { records.progress.flags[flag] = asFlag(quest[i]); });
    }, '進行度を保存しました。');
  }}, grid(label('HR', numbers[0]), label('MR', numbers[1]), label('傀異研究Lv', numbers[2]),
    questFields),
  actions(submit('進行度を保存')));
}

function inventoryView() {
  const options = gearOptions();
  const item = select([['', '装備・装飾品を選択']], '', {required: true});
  const filter = input('search', {placeholder: '装備名・装飾品名の一部'});
  function updateOptions(selected = item.value) {
    const term = searchText(filter.value);
    const matches = options.filter(([, name]) => searchText(name).includes(term)).slice(0, 100);
    const current = selected && options.find(([id]) => id === selected);
    if (current && !matches.includes(current)) matches.unshift(current);
    item.replaceChildren(...[['', '装備・装飾品を選択'], ...matches]
      .map(([id, name]) => node('option', {value: id}, name)));
    item.value = selected;
    if (item.selectedIndex < 0) item.selectedIndex = 0;
  }
  updateOptions();
  filter.addEventListener('input', () => updateOptions(''));
  const count = input('number', {min: 0, max: 999, value: 1, required: true});
  item.addEventListener('change', () => { count.value = saved.records.owned[item.value] ?? 1; });
  const form = node('form', {onsubmit: event => {
    event.preventDefault();
    if (!count.valueAsNumber && saved.records.owned[item.value] && !confirm('所持登録を削除しますか？')) return;
    edit(records => {
      if (count.valueAsNumber) records.owned[item.value] = count.valueAsNumber;
      else delete records.owned[item.value];
    }, '所持数を保存しました。');
  }}, options.length > 100 ? label('装備名・装飾品名で絞り込む', filter) : null,
  grid(label('装備・装飾品', item), label('所持数', count)), actions(submit('所持数を保存')));
  const stock = Object.entries(saved.records.owned);
  app.append(photoView(), panel(heading('進行度'), progressView()), panel(heading('装備・装飾品'), form,
    details('登録済み ' + stock.length + ' 種', node('ul', {className: 'list'}, stock.map(([id, total]) => node('li', {},
      (options.find(entry => entry[0] === id)?.[1] ?? id + '（現行データに未収録）') + ' × ' + total, ' ',
      button('編集', () => { updateOptions(id); count.value = total; item.focus(); }),
      ' ', button('削除', () => {
        if (confirm('所持登録を削除しますか？')) edit(records => { delete records.owned[id]; }, '所持登録を削除しました。');
      })))))),
  panel(heading('護石'), p('登録した護石のゲーム内合法性は未検証です。カタログにないスキルは記録できます。検索にはカタログにあるスキルだけを反映します。', 'compact'), charmEditor(),
    saved.records.charms.map(charm => details(charm.name + ' · ' + [
      ...Object.entries(charm.skills).map(([id, level]) => (catalog.skills.find(skill => skill.id === id)?.name ?? id) + ' Lv' + level),
      ...(charm.notes ?? []).map(skill => skill.name + ' Lv' + skill.level), slotText(charm.slots),
    ].join(' / '), charmEditor(charm),
      button('護石を削除', () => {
        if (confirm('この護石を削除しますか？')) edit(records => {
          records.charms = records.charms.filter(item => item.id !== charm.id);
          if (records.query?.fixed.charm === charm.id) delete records.query.fixed.charm;
        }, '護石を削除しました。');
      })))));
  app.append(augmentationView());
  if (catalog.materials?.length) app.append(materialLookup());
}

function augmentSkillsText(changes) {
  return Object.entries(changes).map(([id, change]) =>
    (catalog.skills.find(skill => skill.id === id)?.name ?? id) + ' ' + (change > 0 ? '+' : '') + change).join(' ／ ') || '変更なし';
}

function augmentationView() {
  const records = saved.records.augments ?? [];
  const armor = catalog.gear.filter(item => armorParts.includes(item.part));
  const filter = input('search', {placeholder: '防具名の一部'});
  const partField = select([['', '全部位'], ...armorParts.map(part => [part, partNames[parts.indexOf(part)]])], '');
  const baseField = select([['', '防具を選択']], '', {required: true});
  const editor = node('div');
  const count = p('', 'compact');
  function updateBases() {
    const term = searchText(filter.value);
    const matches = armor.filter(item => (!partField.value || item.part === partField.value) &&
      (!term || searchText(item.name).includes(term)));
    count.textContent = matches.length + '件' + (matches.length > 100 ? '（先頭100件。防具名や部位で絞り込めます）' : '');
    baseField.replaceChildren(...[['', matches.length ? '防具を選択' : '一致する防具がありません'], ...equipmentOptions(matches.slice(0, 100))]
      .map(([id, title]) => node('option', {value: id}, title)));
    editor.replaceChildren();
  }
  filter.addEventListener('input', updateBases);
  partField.addEventListener('change', updateBases);
  baseField.addEventListener('change', () => {
    const base = armor.find(item => item.id === baseField.value);
    editor.replaceChildren(...(base ? [augmentationEditor(base, records)] : []));
  });
  updateBases();
  return panel(heading('傀異錬成防具'),
    grid(label('防具名で絞り込む', filter), label('部位', partField), label('錬成した防具', baseField)), count, editor,
    records.map(record => {
      const base = armor.find(item => item.id === record.baseId);
      const available = base && augmentedGear(catalog, [record]).length;
      return details((base?.name ?? record.baseId) + '（錬成 ' + record.number + '） · ' + slotText(record.slots),
        p(augmentSkillsText(record.changes), 'compact'),
        available ? button('この防具を固定して検索へ', () => {
          const query = draft ?? saved.records.query ?? {scope: 'all', rules: [], fixed: {}, excluded: []};
          draft = {...query, augmentation: query.augmentation === 'normal' ? 'include' : query.augmentation,
            fixed: {...query.fixed, [base.part]: record.id}, excluded: query.excluded.filter(id => id !== record.id)};
          stopSearch();
          resultState = null;
          location.hash = '#search';
        }) : null,
        available ? augmentationEditor(base, records, record)
          : p('この錬成防具は現行データでは検索に使えません。', 'compact'),
        button('錬成防具を削除', () => {
          if (!confirm('この錬成防具を削除しますか？')) return;
          saveAugments(profile => {
            profile.augments = profile.augments.filter(item => item.id !== record.id);
            for (const [part, id] of Object.entries(profile.query?.fixed ?? {})) {
              if (id === record.id) delete profile.query.fixed[part];
            }
          }, '錬成防具を削除しました。');
        }));
    }));
}

async function saveAugments(change, status) {
  if (!await edit(change, status, false)) return;
  worker?.terminate();
  worker = null;
  pendingSearch = 0;
  jobId++;
  draft = null;
  resultState = null;
  render();
}

function augmentationEditor(base, records, existing) {
  const levels = new Map();
  const entries = node('div');
  const keyword = input('search', {placeholder: '例：弱点特効、じゃくてん'});
  const picker = select([], '');
  const add = button('スキルを追加', () => {
    const skill = catalog.skills.find(skill => skill.id === picker.value);
    if (!skill || levels.has(skill.id)) return;
    addSkill(skill, 1, true);
    keyword.value = '';
    updateSkills();
  });
  function updateSkills() {
    const term = kanaSearch(keyword.value);
    const matches = skillLookup.filter(({skill, name, reading}) =>
      !levels.has(skill.id) && (!term || name.includes(term) || reading.includes(term)));
    picker.replaceChildren(node('option', {value: ''}, matches.length ? 'スキルを選択' : '一致するスキルがありません'),
      ...matches.map(({skill}) => node('option', {value: skill.id}, skill.name)));
    if (term && matches.length === 1) picker.value = matches[0].skill.id;
    add.disabled = !picker.value;
  }
  keyword.addEventListener('input', updateSkills);
  keyword.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      picker.focus();
    }
  });
  picker.addEventListener('change', () => { add.disabled = !picker.value; });
  function addSkill(skill, value, removable) {
    const original = base.skills[skill.id] ?? 0;
    const level = select(Array.from({length: skill.max + 1}, (_, current) => {
      const delta = current - original;
      return [current, 'Lv' + current + (current === 0 ? '（なし）' : '') +
        (delta ? ' ／ ' + (delta > 0 ? '+' : '') + delta : ' ／ 変更なし')];
    }), value);
    const row = grid(label(skill.name + '（錬成前 Lv' + original + '）', level),
      removable ? button('行を削除', () => { levels.delete(skill.id); row.remove(); updateSkills(); })
        : button('このスキルを消す', () => { level.value = '0'; }));
    levels.set(skill.id, level);
    entries.append(row);
  }
  for (const skill of catalog.skills) {
    const original = base.skills[skill.id] ?? 0;
    const delta = existing?.changes[skill.id] ?? 0;
    if (original || delta) addSkill(skill, original + delta, !original);
  }
  updateSkills();
  const currentSlots = existing?.slots ?? base.slots;
  const slots = Array.from({length: 3}, (_, index) => select([[0, 'なし'], [1, 'Lv1'], [2, 'Lv2'], [3, 'Lv3'], [4, 'Lv4']],
    currentSlots[index] ?? 0));
  return node('form', {onsubmit: event => {
    event.preventDefault();
    const changes = Object.fromEntries([...levels].map(([id, level]) =>
      [id, Number(level.value) - (base.skills[id] ?? 0)]).filter(([, delta]) => delta));
    const nextSlots = slots.map(slot => Number(slot.value)).filter(Boolean).sort((a, b) => b - a);
    const number = existing?.number ?? Math.max(0, ...records.filter(item => item.baseId === base.id).map(item => item.number)) + 1;
    const record = {id: existing?.id ?? 'augment-' + crypto.randomUUID(), baseId: base.id, number, changes, slots: nextSlots};
    saveAugments(profile => {
      const current = profile.augments ?? [];
      profile.augments = existing ? current.map(item => item.id === record.id ? record : item) : [...current, record];
    }, '錬成防具を保存しました。');
  }}, node('fieldset', {}, node('legend', {}, '錬成後のスキルLv'), entries,
    grid(label('追加スキルを検索', keyword), label('追加スキル', picker), add)),
  node('fieldset', {}, node('legend', {}, '錬成後の通常スロット'),
    p('錬成前：' + slotText(base.slots), 'compact'), grid(slots.map((slot, index) => label((index + 1) + '枠目', slot)))),
  actions(submit(existing ? '錬成防具を更新' : '錬成防具を登録')));
}

function photoView() {
  const preview = node('div');
  const review = node('div');
  const help = p('護石1個の詳細画面を、名前・スキル・スロットが見えるように撮影してください。初回は読み取りに必要なファイルを取得します。', 'compact');
  const feedback = node('p', {role: 'status'});
  const picker = input('file', {accept: 'image/*'});
  const camera = input('file', {accept: 'image/*'});
  camera.setAttribute('capture', 'environment');
  let reading;
  function clearPhoto() {
    if (referencePhoto) URL.revokeObjectURL(referencePhoto.url);
    referencePhoto = undefined;
    picker.value = '';
    camera.value = '';
    preview.replaceChildren();
    review.replaceChildren();
    feedback.textContent = '';
  }
  function showPhoto(automatic = false) {
    if (!referencePhoto) return;
    const photo = referencePhoto;
    const image = node('img', {src: photo.url, alt: '装備の参照写真', className: 'reference-photo', onload: () => {
      readButton.disabled = false;
      if (automatic) recognize();
    }, onerror: () => {
      if (referencePhoto !== photo) return;
      clearPhoto();
      feedback.textContent = 'この画像を表示できません。JPEG、PNG、WebPなどを選択してください。';
    }});
    async function recognize() {
      if (reading === photo || referencePhoto !== photo) return;
      reading = photo;
      readButton.disabled = true;
      review.replaceChildren();
      feedback.textContent = '読み取り機能を準備中…';
      try {
        const parsed = await readCharmPhoto(image, text => {
          if (referencePhoto === photo) feedback.textContent = text;
        });
        if (referencePhoto !== photo) return;
        feedback.textContent = parsed.text
          ? '読み取り結果を入力しました。写真と見比べて確認してください。文字認識の目安 ' + parsed.confidence + '%'
          : '文字を読み取れませんでした。写真を撮り直すか、下の欄に入力してください。';
        const title = heading('護石の読み取り結果');
        title.tabIndex = -1;
        review.replaceChildren(title, p('空欄のスキルやスロットは写真を見て補ってください。確認後に登録します。', 'compact'),
          parsed.text ? details('読み取った文字', node('pre', {className: 'ocr-text'}, parsed.text)) : null,
          charmEditor(undefined, parsed));
        title.focus();
      } catch {
        if (referencePhoto !== photo) return;
        feedback.textContent = '読み取りに失敗しました。初回は接続を確認して再試行できます。';
        review.replaceChildren(charmEditor(undefined, {skills: [], slots: []}));
      } finally {
        if (reading === photo) reading = undefined;
        readButton.disabled = false;
      }
    }
    const readButton = button('護石を読み取る', recognize, true);
    readButton.disabled = !image.complete || image.naturalWidth === 0;
    preview.replaceChildren(p(photo.name, 'photo-name'), image, actions(readButton, button('写真を外す', clearPhoto)));
  }
  function choosePhoto(field, automatic) {
    const file = field.files[0];
    if (!file) return;
    feedback.textContent = '';
    if (!file.type.startsWith('image/') || file.size > 15_000_000) {
      field.value = '';
      feedback.textContent = '15 MB以下の画像を選択してください。';
      return;
    }
    if (referencePhoto) URL.revokeObjectURL(referencePhoto.url);
    referencePhoto = {url: URL.createObjectURL(file), name: file.name};
    review.replaceChildren();
    showPhoto(automatic);
  }
  picker.addEventListener('change', () => choosePhoto(picker, false));
  camera.addEventListener('change', () => choosePhoto(camera, true));
  showPhoto();
  return panel(heading('写真を添付'), help, grid(label('護石を撮影', camera), label('装備画面の写真を選択', picker)), feedback, preview, review);
}

function charmEditor(existing, photo) {
  const initialName = photo ? '護石 ' + (saved.records.charms.length + 1) : '';
  const name = input('text', {value: existing?.name ?? initialName, maxLength: 80, required: true});
  const skills = photo?.skills ?? [...Object.entries(existing?.skills ?? {}).map(([id, level]) =>
    ({name: catalog.skills.find(skill => skill.id === id)?.name ?? id, level})), ...(existing?.notes ?? [])];
  const listId = 'charm-skills-' + crypto.randomUUID();
  const list = node('datalist', {id: listId}, catalog.skills.map(skill => node('option', {value: skill.name})));
  const skillFields = [0, 1].map(i => {
    const field = input('text', {value: skills[i]?.name ?? '', maxLength: 80});
    field.setAttribute('list', listId);
    return field;
  });
  const levels = [0, 1].map(i => input('number', {min: 1, max: 20, value: skills[i]?.level ?? ''}));
  const slotFields = [0, 1, 2].map(i => select([['', 'なし'], ...[1, 2, 3, 4].map(l => [l, 'Lv' + l])], (photo?.slots ?? existing?.slots)?.[i]));
  return node('form', {onsubmit: async event => {
    event.preventDefault();
    const named = skillFields.flatMap((field, i) => field.value.trim() ? [{name: field.value.trim(), level: levels[i].valueAsNumber}] : []);
    try {
      if (!name.value.trim()) throw new Error('護石名を入力してください。');
      if (named.some(skill => !Number.isInteger(skill.level)) || levels.some((level, i) => level.value && !skillFields[i].value.trim())) {
        throw new Error('スキル名とレベルをセットで入力してください。');
      }
      if (new Set(named.map(skill => skill.name)).size !== named.length) throw new Error('同じスキル名は1行にまとめてください。');
      const entries = [];
      const notes = [];
      for (const skill of named) {
        const known = catalog.skills.find(item => item.name === skill.name);
        if (known) entries.push([known.id, skill.level]);
        else notes.push(skill);
      }
      validateQuery({weaponType: weaponTypes[0], scope: 'all', element: '', fixed: {}, excluded: [],
        rules: entries.map(([id, level]) => ({id, level, mode: 'wanted'}))}, catalog, []);
      const charm = {id: existing?.id ?? crypto.randomUUID(), name: name.value.trim(), part: 'charm',
        skills: Object.fromEntries(entries), notes, slots: slotFields.filter(field => field.value).map(field => Number(field.value))};
      const signature = values => JSON.stringify(values.map(skill => [skill.name, skill.level]).sort());
      if (!existing && saved.records.charms.some(other => JSON.stringify(Object.entries(other.skills).sort()) === JSON.stringify([...entries].sort()) &&
        signature(other.notes ?? []) === signature(notes) &&
        String([...other.slots].sort()) === String([...charm.slots].sort())) && !confirm('同じスキルと枠の護石があります。別個体として登録しますか？')) return;
      await persist(records => {
        records.charms = existing ? records.charms.map(item => item.id === existing.id ? charm : item) : [...records.charms, charm];
      }, photo ? '護石を保存しました。次の護石を撮影できます。' : '護石を保存しました。');
      if (photo) {
        if (referencePhoto) URL.revokeObjectURL(referencePhoto.url);
        referencePhoto = undefined;
      }
      render();
      if (photo) app.querySelector('input[capture]')?.focus();
    } catch (error) { message(errorText(error), true); }
  }}, list, label('護石名', name), grid(skillFields.map((field, i) => label('スキル ' + (i + 1), field)),
    levels.map((field, i) => label('スキル ' + (i + 1) + ' Lv', field))),
  grid(slotFields.map((field, i) => label('通常枠 ' + (i + 1), field))), actions(submit(photo ? '確認して護石を登録' : '護石を保存')));
}

function resolveSet(set) {
  const eligible = candidates(catalog, saved.records, set.query);
  const items = set.items.map((id, i) => id === null ? null : eligible.groups[i].find(item => item?.id === id));
  const sufficient = set.query.rules.every(rule => catalog.skills.some(skill => skill.id === rule.id && skill.max >= rule.level));
  if (!sufficient || items.some(item => item === undefined)) return null;
  return evaluate({items, placements: set.placements}, catalog, saved.records, set.query, eligible);
}

function compareSets() {
  const sets = saved.records.sets;
  const options = sets.map(set => [set.id, set.name]);
  const base = select(options, sets[0].id);
  const target = select(options, sets[1].id);
  const output = node('div', {id: 'set-differences'});
  const sign = value => (value > 0 ? '+' : '') + value;
  const table = (headers, rows) => node('table', {className: 'comparison'},
    node('thead', {}, node('tr', {}, headers.map(text => node('th', {scope: 'col'}, text)))),
    node('tbody', {}, rows.map(([name, left, right]) => node('tr', {}, node('th', {scope: 'row'}, name),
      node('td', {}, left), node('td', {}, right)))));
  function compare() {
    if (base.value === target.value) {
      output.replaceChildren(p('別のマイセットを選んでください。'));
      return;
    }
    const a = sets.find(set => set.id === base.value);
    const b = sets.find(set => set.id === target.value);
    const gear = a.summary.flatMap((line, i) => line === b.summary[i] && a.items[i] === b.items[i]
      ? [] : [[partNames[i], line, b.summary[i]]]);
    const from = resolveSet(a);
    const to = resolveSet(b);
    const skillRows = from && to ? catalog.skills.flatMap(skill => {
      const before = from.effective[skill.id];
      const after = to.effective[skill.id];
      return before === after ? [] : [[skill.name, 'Lv' + before, 'Lv' + after + '（' + sign(after - before) + '）']];
    }) : null;
    const slotRows = from && to ? from.empty.flatMap((count, i) => count === to.empty[i] ? [] :
      [['Lv' + (4 - i), count + '枠', to.empty[i] + '枠（' + sign(to.empty[i] - count) + '）']]) : [];
    output.replaceChildren(
      node('h3', {}, '装備と装飾品の差分'),
      gear.length ? table(['部位', '基準', '比較先'], gear) : p('同じ装備・装飾品です。', 'compact'),
      node('h3', {}, '発動スキルと空き枠'),
      skillRows === null ? p('現行データで構成を再現できないため、スキルと空き枠の差分は計算できません。', 'compact') :
        (skillRows.length || slotRows.length) ? table(['項目', '基準', '比較先'], [...skillRows, ...slotRows]) : p('差分はありません。', 'compact'));
  }
  for (const field of [base, target]) field.addEventListener('change', compare);
  compare();
  return panel(heading('マイセット比較'), grid(label('基準のマイセット', base), label('比較先のマイセット', target)), output);
}

function setsView() {
  if (saved.records.sets.length >= 2) app.append(compareSets());
  app.append(panel(heading('マイセット'), saved.records.sets.length ? null : p('検索結果の候補から装備を保存できます。'),
    saved.records.sets.map(set => {
      const valid = resolveSet(set);
      const card = details(set.name, p('保存時のデータ版 ' + set.version, 'compact'),
        valid ? resultDetail(valid) : p('現行カタログまたは所持条件で再現できません。保存時の装備を表示します。'),
        valid ? null : node('ul', {className: 'list'}, set.summary.map((line, i) => node('li', {}, partNames[i] + '　' + line))),
        actions(button('ファイルに保存', () => exportEquipment(set.name, valid ? catalog.version : set.version, set.query, valid, set.summary)),
        button('名称変更', () => {
          const title = prompt('マイセットの名前', set.name);
          if (title?.trim()) edit(records => { records.sets.find(item => item.id === set.id).name = title.trim(); }, '名称を変更しました。');
        }), button('削除', () => {
          if (confirm('このマイセットを削除しますか？')) edit(records => {
            records.sets = records.sets.filter(item => item.id !== set.id);
          }, 'マイセットを削除しました。');
        })));
      card.className = 'result';
      return card;
    })));
}

function settingsView() {
  const state = p(offline);
  state.id = 'offline';
  state.setAttribute('role', 'status');
  const preview = node('div');
  if (deviceCatalogInfo && !sharedCatalog) {
    const feedback = node('p', {role: 'status'});
    const picker = input('file', {accept: '.json,application/json', onchange: async () => {
      const selected = picker.files[0];
      if (!selected) return;
      picker.disabled = true;
      feedback.textContent = 'データを確認しています…';
      try {
        if (selected.size !== deviceCatalogInfo.bytes && selected.size !== deviceCatalogInfo.previous?.bytes) {
          throw new Error('この版に対応する実データファイルを選んでください。');
        }
        const bytes = await selected.arrayBuffer();
        await readDeviceCatalog(bytes, deviceCatalogInfo);
        await saveCatalogFile(db, bytes);
        location.replace('#search');
        location.reload();
      } catch (error) {
        feedback.textContent = errorText(error);
        picker.value = '';
        picker.disabled = false;
      }
    }});
    app.append(panel(heading('実データの読み込み'), p(deviceCatalogActive
      ? (catalog.readings ? 'この端末に取り込んだ実データを使用しています。'
        : '以前の実データを使用しています。装備名やスキル説明にもふりがなを付けるには、最新版のファイルを選んでください。')
      : 'ファイルアプリなどに保存した sunbreak-catalog-import.json を選んでください。読み込みは端末内で完了します。'),
      label('実データファイル', picker), feedback));
  }
  const file = input('file', {accept: '.json,application/json', onchange: async event => {
    const selected = event.target.files[0];
    preview.replaceChildren();
    if (!selected) return;
    try {
      const parsed = await importBackup(selected, catalog);
      if (file.files[0] !== selected) return;
      const records = parsed.records;
      preview.append(p(parsed.version + ' ／ 護石 ' + records.charms.length + ' 件 ／ 錬成防具 ' + records.augments.length +
        ' 件 ／ 所持品 ' + Object.keys(records.owned).length + ' 種 ／ マイセット ' + records.sets.length +
        ' 件 ／ 現行データで未解決 ' + parsed.unresolved + ' 件'),
      button('現在のデータを書き出して復元', () => {
        if (!confirm('現在の端末内データをバックアップし、選択した内容で置き換えますか？')) return;
        backup(saved.records, catalog.version);
        edit(current => Object.assign(current, records), '復元しました。検索条件・所持品・マイセットを確認できます。').then(ok => {
          if (!ok) return;
          worker?.terminate();
          worker = null;
          draft = null;
          resultState = null;
        });
      }, true));
    } catch (error) {
      if (file.files[0] === selected) preview.append(p(errorText(error), 'error'));
    }
  }});
  app.append(panel(heading('バックアップ'), p('機種変更やサイトデータ削除の前に、JSONを書き出してください。'),
    actions(button('JSONを書き出す', () => backup(saved.records, catalog.version), true)),
    details('JSONから復元', label('バックアップファイル', file), preview)),
  panel(heading('オフラインとインストール'), state, update ? button('更新を適用', () => {
    if (worker || writing) return message('検索または保存が終わってから更新してください。');
    if (confirm('入力中の変更があれば、保存してから更新してください。今すぐ再読み込みしますか？')) update.postMessage('activate');
  }) : null, p('iPhoneでは配信URLをSafariで開き、「共有」→「ホーム画面に追加」→「ウェブアプリとして開く」→「追加」と進みます。'),
    location.hostname === '127.0.0.1' || location.hostname === 'localhost'
      ? p('現在のURLはこの端末専用です。iPhoneなどの別端末で使うにはHTTPSの配信URLが必要です。', 'compact') : null),
  panel(heading('データとアプリ'), p('アプリ ' + appVersion + ' ／ データ ' + catalog.version),
    p(catalog.kind === 'synthetic' ? '出典　開発用の独自合成データ。ゲーム実データの収録はありません。' :
      'ゲーム版　' + catalog.gameBuilds.map(build =>
        [build.platform, build.version, build.dlc, build.locale].join(' / ')).join('、')),
    catalog.sourceRefs?.includes('mhrice') ? node('p', {}, 'データ提供：',
      node('a', {href:'https://github.com/wwylele/mhrice'}, 'MHRice')) : null));
}

function materialLookup() {
  const search = input('search', {placeholder: '例：雌火竜の重殻'});
  const output = node('div');
  const materials = catalog.materials.filter(item => item.type === 'Material');
  const ranks = {Low: '下位', High: '上位', Master: 'マスターランク'};
  search.addEventListener('input', () => {
    const term = searchText(search.value);
    if (!term) {
      output.replaceChildren();
      return;
    }
    const matches = materials.filter(item => searchText(item.name).includes(term));
    output.replaceChildren(p(matches.length + '件（最大30件表示）', 'compact'),
      ...matches.slice(0, 30).map(item => details(item.name,
        item.sources?.length ? [
          p('抽出元の報酬テーブル1抽選あたりの値。ゲーム内照合前です。', 'compact'),
          node('ul', {className: 'list'}, item.sources.map(source => node('li', {},
            source.name + ' ／ ' + source.kind + (ranks[source.rank] ? ' ／ ' + ranks[source.rank] : '') +
            ' ／ ' + source.count + '個・' + source.percent + '%'))),
        ] : p('表示対象の報酬テーブルには入手先が見つかりません。', 'compact'))));
  });
  return panel(heading('素材の入手先'), label('素材名', search), output);
}

let guideWeapon = '';
let guideSearch = '';

function skillsView() {
  const weapon = select([['', '共通一覧'], ...option(weaponTypes)], guideWeapon);
  const output = node('div', {className: 'skill-guide'});
  const search = input('search', {value: guideSearch, placeholder: '例：弱点特効、会心率'});
  const countLabel = node('p', {className: 'guide-count', role: 'status'});
  function showSkills() {
    guideWeapon = weapon.value;
    guideSearch = search.value;
    countLabel.textContent = '';
    const groups = guideWeapon ? recommendedSkills(guideWeapon, catalog.skills)
      : [{label: '全スキル', skills: catalog.skills}];
    const count = groups.reduce((total, group) => total + group.skills.length, 0);
    if (!count) {
      output.replaceChildren(p('この試用データにはゲーム内スキルが収録されていません。', 'compact'));
      return;
    }
    const term = searchText(guideSearch);
    const matching = groups.map(group => ({...group, skills: group.skills.filter(skill =>
      !term || [skill.name, skill.description, ...Object.values(skill.levels ?? {})]
        .some(value => value && searchText(value).includes(term)))})).filter(group => group.skills.length);
    const matches = matching.reduce((total, group) => total + group.skills.length, 0);
    countLabel.textContent = term ? matches + '件 / 全' + count + '件'
      : (guideWeapon ? guideWeapon + 'のおすすめ ' : '収録スキル ') + count + '件';
    if (!matches) {
      output.replaceChildren(p('該当するスキルがありません。別のキーワードで検索してください。', 'compact'));
      return;
    }
    output.replaceChildren(
      ...(guideWeapon ? [p('用途ごとの候補です。使う属性・弾・技に合わせて選んでください。', 'compact')] : []),
      ...matching.map(group => node('section', {className: 'skill-group'}, node('h3', {}, group.label),
        group.skills.map(skill => {
          const entry = details(skill.name + ' · 最大Lv' + skill.max,
            p(skill.description ?? '効果の概要は未収録です。', 'skill-effect'),
            node('dl', {className: 'skill-levels'}, Array.from({length: skill.max}, (_, index) => node('div', {},
              node('dt', {}, 'Lv' + (index + 1)), node('dd', {}, skill.levels?.[index + 1] ?? '効果の詳細は未収録です。')))));
          entry.className = 'result';
          return entry;
        }))));
  }
  weapon.addEventListener('change', showSkills);
  search.addEventListener('input', showSkills);
  showSkills();
  app.append(panel(heading('スキル一覧'), grid(label('武器種', weapon), label('スキルを検索', search)), countLabel, output));
}

function render() {
  app.replaceChildren();
  const page = ['search','inventory','sets','skills','settings'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'search';
  for (const link of document.querySelectorAll('#nav a')) {
    if (link.hash === '#' + page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  ({search: searchView, inventory: inventoryView, sets: setsView, skills: skillsView, settings: settingsView})[page]();
}

function offlineStatus(text) {
  offline = text;
  const field = document.querySelector('#offline');
  if (field) field.textContent = text;
}

async function setupPwa() {
  if (!navigator.serviceWorker) return offlineStatus('この環境ではオフライン起動を準備できません。');
  try {
    let controlled = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('message', event => {
      if (event.data === 'other-tabs') message('他のタブを閉じてから更新を適用してください。');
    });
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (controlled) location.reload();
      else {
        controlled = true;
        offlineStatus('オフライン利用可能');
      }
    });
    const registration = await navigator.serviceWorker.register('./sw.js', {updateViaCache: 'none'});
    const showUpdate = () => {
      if (registration.waiting && navigator.serviceWorker.controller) {
        update = registration.waiting;
        message('新しい版を利用できます。設定から更新を適用できます。');
        if (location.hash === '#settings') render();
      }
    };
    showUpdate();
    registration.addEventListener('updatefound', () => {
      const installing = registration.installing;
      installing?.addEventListener('statechange', () => {
        if (installing.state === 'installed') showUpdate();
        if (installing.state === 'redundant' && !controlled) offlineStatus('オフライン準備に失敗しました。接続後に再読み込みしてください。');
      });
    });
    if (registration.active && controlled) offlineStatus('オフライン利用可能');
  } catch {
    offlineStatus('オフライン準備に失敗しました。接続後に再読み込みしてください。');
  }
}

try {
  const [bundled, store] = await Promise.all([loadCatalog(), openStore()]);
  catalog = bundled.data;
  sharedCatalog = catalog.publicCatalog === true;
  db = store;
  deviceCatalogInfo = bundled.localImport;
  if (deviceCatalogInfo) {
    const file = await readCatalogFile(db);
    if (file) {
      try {
        catalog = await readDeviceCatalog(file, deviceCatalogInfo);
        deviceCatalogActive = true;
      } catch {
        message('以前取り込んだ実データは、この版に対応していません。設定から対応するファイルを選び直してください。');
      }
    }
  }
  saved = await read(db, initial());
  validateRecords(saved.records, catalog);
  saved.records.progress.dlc = true;
  const labels = new Set();
  function collectFlags(rule) {
    if (!rule) return;
    if (rule.field === 'flags') labels.add(rule.label);
    for (const child of rule.all ?? rule.any ?? []) collectFlags(child);
  }
  for (const item of [...catalog.gear, ...catalog.jewels]) collectFlags(item.unlock);
  flags = [...labels].sort((a, b) => a.localeCompare(b, 'ja'));
  const dataset = document.querySelector('#dataset');
  const readings = {...catalog.readings, ...uiReadings};
  const longestReading = Object.keys(readings).reduce((max, word) => Math.max(max, word.length), 1);
  skillLookup = catalog.skills.map(skill => ({skill, name: kanaSearch(skill.name),
    reading: kanaSearch(readingParts(skill.name, readings, longestReading).map(([surface, reading]) => reading ?? surface).join(''))}));
  dataset.hidden = sharedCatalog;
  if (!sharedCatalog) {
    dataset.textContent = (catalog.kind === 'synthetic' ? '合成データで試用中' :
      deviceCatalogActive ? '端末に取り込んだゲームデータ' : 'ローカル照合用ゲームデータ') + ' · ' + catalog.coverage;
    if (deviceCatalogInfo && !deviceCatalogActive) dataset.append('　', node('a', {href: '#settings'}, '実データを読み込む'));
  }
  addEventListener('hashchange', () => { render(); app.focus({preventScroll: true}); });
  render();
  showFurigana(catalog.readings);
  setupPwa();
} catch (error) {
  app.replaceChildren(panel(heading('起動できませんでした'), p(errorText(error), 'error'),
    button('再読み込み', () => location.reload())));
}

