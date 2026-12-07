export function parseCharmText(text) {
  const skillName = /^[\p{L}][\p{L}\p{N}・＋+ー -]{0,29}$/u;
  const skills = [];
  const slots = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.normalize('NFC').trim();
    const normalized = line.normalize('NFKC');
    const match = /^(.+?)\s*(?:Lv\.?|レベル)\s*([1-9]|1\d|20)\s*$/i.exec(normalized);
    if (match) {
      const name = match[1].replace(/(?<=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])\s+(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])/gu, '').trim();
      if (skillName.test(name) && !/^(スロット|レア度|装備|傀異|必要|護石|スキル)$/.test(name) &&
          skills.length < 2 && !skills.some(skill => skill.name === name)) {
        skills.push({name, level: Number(match[2])});
      }
    }
    if (/^(?:装飾品)?スロット\s*[:：]?\s*[①②③④○0０\-－ー―–—\s]+$/.test(line)) {
      for (const symbol of line.match(/[①②③④]/g) ?? []) {
        if (slots.length < 3) slots.push('①②③④'.indexOf(symbol) + 1);
      }
    }
  }
  return {skills, slots};
}

export async function readCharmPhoto(image, onProgress) {
  const {default: tesseract} = await import('./tesseract.esm.min.js');
  const asset = name => new URL(name, import.meta.url).href;
  const scale = Math.min(1, 1800 / Math.max(image.naturalWidth, image.naturalHeight));
  if (!Number.isFinite(scale) || !image.naturalWidth || !image.naturalHeight) throw new Error('写真を表示してから読み取ってください。');
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  let worker;
  try {
    worker = await tesseract.createWorker('jpn', 1, {
      workerPath: asset('ocr-worker.min.js'),
      corePath: asset('tesseract-core-lstm.wasm.js'),
      langPath: asset('./'),
      workerBlobURL: false,
      cacheMethod: 'none',
      logger: ({status, progress}) => onProgress(status === 'recognizing text'
        ? '写真を読み取り中 ' + Math.round(progress * 100) + '%' : '読み取り機能を準備中…'),
    });
    const {data} = await worker.recognize(canvas);
    return {text: data.text.trim(), confidence: Math.round(data.confidence), ...parseCharmText(data.text)};
  } finally {
    await worker?.terminate();
    canvas.width = 0;
    canvas.height = 0;
  }
}

