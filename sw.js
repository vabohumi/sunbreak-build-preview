const scope = self.registration.scope;
const cacheName = 'sunbreak-build-pwa:' + scope + ':20a157db43639b2596003e7e';
const integrity = {"app.js":"7f3df6cbd0fa04ba6352c33df8c6926d30a431ac8c6bb11bae3c24055b247547","charm-ocr.js":"64fa34a455aea95d268d7c49054e171a1e307c639cbd30055ea2dd578d75236b","engine.js":"55fea432ffac5278190c86dc896c86279a72d48b58328307be19006c7bbb605e","furigana.js":"1c5de946ffac2ea2dd8f6003ceae4bd77084d9a550904ce7f60a04c5a21b8a89","index.html":"4c746c0eb430d7451c13efda74b42963ef6517e0652509ac581dd422379f265f","model.js":"aab77d804d6248d2dc3874551c18478b1801a746e0572754b2acd79340187321","skill-guide.js":"5ac3c45d66e85dfab7e041358c968fa1eb90e4e2a5a8f5d9b8a3745dfae2d169","storage.js":"f298a752510765ce51f2300cd9bb606a18946a19df106223bca40062ebbaac8d","styles.css":"98f08a57dce55b0e4a912d7608a9aa228797a6328ed4f652d85c359efd8bef70","ui-readings.js":"22bf9d13b00d5d63c24ef9b79b641497d85e0c586d36d3fde41d9a44a9d0fc12","weakness.js":"17f924f35305d4c511d5ade95e1dc51ec1a0e023741e5d15c8abe2acde6fbf59","worker.js":"f0f7342595636614fec679b64db1f5a66d21d0c1551c2e385b4a79f6ef69583d","catalog-mhrice-3818fdef73f9-share2.json":"3e8e1510a5cfdaa4710cc742232fee96aa6dd89ef6d542f5603aaf69ba678e2f","catalog-manifest.json":"affeda856ee7297d635167b1aa52b400d60e9b916fc473a602ad5dea7182a7e2","icon-192.png":"e24af30acc0a1a5b69d710e4785f2fdaa9ac93408a952d0b26534c52000342cc","icon-512.png":"3f037d2f54e32e95d70c7f3890d8d5dfd5154cbb05f53fefefbbbaaa36d8d403","app.webmanifest":"523ac4a38949af2c5e1336c3148acc48bfaac19d1b88513339ce515ce5f6dfaf"};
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
      if (true) await self.skipWaiting();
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

