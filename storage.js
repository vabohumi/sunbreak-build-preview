import {appVersion, validateRecords} from './model.js';
import {augmentedGear} from './engine.js';
import {normalizeWeakness} from './weakness.js';

export function openStore() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('sunbreak-build-pwa-v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('profile');
    request.onsuccess = () => resolve(request.result);
    request.onblocked = () => reject(new Error('別のタブを閉じて再試行してください。'));
    request.onerror = () => reject(request.error);
  });
}

export function read(db, fallback) {
  return new Promise((resolve, reject) => {
    const request = db.transaction('profile').objectStore('profile').get('main');
    request.onsuccess = () => resolve(request.result ?? {revision: 0, records: fallback});
    request.onerror = () => reject(request.error);
  });
}

export function readCatalogFile(db) {
  return new Promise((resolve, reject) => {
    const request = db.transaction('profile').objectStore('profile').get('game-catalog');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function saveCatalogFile(db, bytes) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('profile', 'readwrite');
    transaction.objectStore('profile').put(bytes, 'game-catalog');
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('データを端末に保存できませんでした。'));
  });
}

export function write(db, currentRevision, records) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('profile', 'readwrite');
    const store = transaction.objectStore('profile');
    const request = store.get('main');
    const revision = currentRevision + 1;
    let conflict = false;
    request.onsuccess = () => {
      if ((request.result?.revision ?? 0) !== currentRevision) {
        conflict = true;
        transaction.abort();
      } else {
        store.put({revision, records}, 'main');
      }
    };
    transaction.oncomplete = () => resolve({revision, records});
    transaction.onabort = () => reject(new Error(conflict
      ? '別のタブでデータが更新されました。ページを再読み込みしてください。'
      : '保存に失敗しました。元のデータは保持されています。'));
  });
}

const format = 'sunbreak-build-backup';
export function backup(records, dataVersion) {
  const contents = JSON.stringify({format, schemaVersion: 1, appVersion, dataVersion, exportedAt: new Date().toISOString(), records}, null, 2);
  downloadFile(new Blob([contents], {type: 'application/json'}), 'sunbreak-backup-' + new Date().toISOString().slice(0, 10) + '.json');
}

function downloadFile(contents, name) {
  const url = URL.createObjectURL(contents);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export async function saveEquipmentFile(name, lines) {
  const date = new Date();
  const timestamp = new Intl.DateTimeFormat('sv-SE', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).format(date).replace(/:/g, '-').replace(/\s+/g, '_');
  const safeName = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim().slice(0, 72) || '装備';
  const file = new File([lines.join('\r\n') + '\r\n'], 'サンブレイク_' + safeName + '_' + timestamp + '.txt', {type: 'text/plain'});
  const share = {files: [file]};
  if (typeof navigator.share === 'function' && navigator.canShare?.(share)) {
    try {
      await navigator.share(share);
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }
  downloadFile(file, file.name);
}

export async function importBackup(file, data) {
  if (file.size > 2_000_000) throw new Error('2 MB以下のJSONを選択してください。');
  const envelope = JSON.parse(await file.text());
  if (envelope?.format !== format || envelope.schemaVersion !== 1) throw new Error('このバックアップ形式・版には対応していません。');
  const pending = [[envelope, 0]];
  while (pending.length) {
    const [value, depth] = pending.pop();
    if (depth > 12) throw new Error('バックアップの階層が深すぎます。');
    if (value && typeof value === 'object') {
      for (const child of Object.values(value)) pending.push([child, depth + 1]);
    }
  }
  const {progress, owned, charms, augments = [], sets, query, weakness = []} = envelope.records ?? {};
  const records = validateRecords({progress, owned, charms, augments, sets, query,
    weakness: Array.isArray(weakness) && weakness.length === 0 ? [] : normalizeWeakness(weakness)}, data);
  const ids = new Set([...data.gear, ...data.jewels].map(item => item.id));
  const skills = new Map(data.skills.map(skill => [skill.id, skill.max]));
  const unresolved = augments.length - augmentedGear(data, augments).length +
    Object.keys(records.owned).filter(id => !ids.has(id)).length +
    records.charms.filter(charm => Object.entries(charm.skills).some(([id, level]) => level > (skills.get(id) ?? 0))).length;
  return {records, unresolved, version: envelope.dataVersion === data.version ? data.version : '異なるデータ版'};
}

