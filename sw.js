const scope = self.registration.scope;
const cacheName = 'sunbreak-build-pwa:' + scope + ':08dec9869e40f214b7178be9';
const integrity = {"app.js":"806650903dd174c041478df8e52e8c8e1de7e14400b6f0d7720b566418c7c0b8","charm-ocr.js":"64fa34a455aea95d268d7c49054e171a1e307c639cbd30055ea2dd578d75236b","engine.js":"dc1b8c659ab64ebacf97e18a00ec46a2aa8338795a060ea7c4e18ac4884fca20","index.html":"4c746c0eb430d7451c13efda74b42963ef6517e0652509ac581dd422379f265f","model.js":"4ea92d04f019267409fbbe72e7601e03fbdb693e04b8390c820c6b8340281294","skill-guide.js":"5ac3c45d66e85dfab7e041358c968fa1eb90e4e2a5a8f5d9b8a3745dfae2d169","storage.js":"4dd79cbf806fee88911e925716e772ab8ec1eea7eca0897e55472b2d1fc5d493","styles.css":"055771c0ec945119d30319c7c75c71a47e039779bac47295c44d4004d23f42bc","weakness.js":"17f924f35305d4c511d5ade95e1dc51ec1a0e023741e5d15c8abe2acde6fbf59","worker.js":"f0f7342595636614fec679b64db1f5a66d21d0c1551c2e385b4a79f6ef69583d","catalog-fixture-2.json":"cd9a6ad523ed88afb25ccc5a37b481e7b29513e42ab9c1b68a003b55f1a85415","catalog-manifest.json":"650b255765b357f52b799ab3ec0d02b312fbeb39c21e01cc0a4db4fb8129e76d","icon-192.png":"e24af30acc0a1a5b69d710e4785f2fdaa9ac93408a952d0b26534c52000342cc","icon-512.png":"3f037d2f54e32e95d70c7f3890d8d5dfd5154cbb05f53fefefbbbaaa36d8d403","app.webmanifest":"523ac4a38949af2c5e1336c3148acc48bfaac19d1b88513339ce515ce5f6dfaf"};
const optional = {"tesseract.esm.min.js":"da6267cfe5036ae718a59eece3b5744a4655b0b8faa9f16259362b783d74c9bb","ocr-worker.min.js":"38645599043239c0eb6db08a6504a92dcdc292200535f3e9339cd77c4443b842","tesseract-core-lstm.wasm.js":"775a35df6f2ae100e02609443e6bd5cafcd07983dd6175454ca4a432a7730687","jpn.traineddata.gz":"2b63ebfbf1484de4a08ce53b29ef98a1c17658a93cbd38acb665d7d316d0be88","ocr-tesseract-license.txt":"b40930bbcf80744c86c46a12bc9da056641d722716c378f5659b9e555ef833e1","ocr-core-license.txt":"c6596eb7be8581c18be736c846fb9173b69eccf6ef94c5135893ec56bd92ba08","ocr-tesseract-notices.txt":"cdf963ced7d25a0f98901a547647b4d6e2dbe0197fd78c87a059a87b0e542fe2","ocr-worker-notices.txt":"45f54171aeaa1d10c0c1a66f374b7bba1f02472b1487fbe892eec04f840002ac"};

async function verifiedResponse(url, expected) {
  const response = await fetch(url, {cache: 'reload'});
  if (!response.ok) throw new Error('Asset unavailable: ' + url);
  const hash = await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer());
  const actual = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
  if (actual !== expected) throw new Error('Asset verification failed: ' + url);
  return response;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    try {
      for (const [name, expected] of Object.entries(integrity)) {
        const url = new URL(name, scope);
        await cache.put(url, await verifiedResponse(url, expected));
      }
    } catch (error) {
      await caches.delete(cacheName);
      throw error;
    }
  })());
});

self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('message', event => {
  if (event.data !== 'activate') return;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    if (windows.some(client => client.id !== event.source?.id && client.url.startsWith(scope))) {
      event.source?.postMessage('other-tabs');
      return;
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('fetch', event => {
  const {request} = event;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;
  const url = new URL(request.url);
  const name = request.mode === 'navigate' ? 'index.html' : url.pathname.slice(new URL(scope).pathname.length);
  if (!Object.hasOwn(integrity, name) && !Object.hasOwn(optional, name)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(new URL(name, scope));
    if (cached) return cached;
    if (Object.hasOwn(optional, name)) {
      try {
        const url = new URL(name, scope);
        const response = await verifiedResponse(url, optional[name]);
        await cache.put(url, response.clone());
        return response;
      } catch {
        return Response.error();
      }
    }
    return new Response('保存済みアプリのファイルが不足しています。オンラインで再度開いてください。', {
      status: 503, headers: {'Content-Type': 'text/plain; charset=utf-8'},
    });
  })());
});

