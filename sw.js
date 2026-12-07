const scope = self.registration.scope;
const cacheName = 'sunbreak-build-pwa:' + scope + ':31361f673e1b5222bd9394ec';
const integrity = {"app.js":"3aa1a0a3315c7b50edde5af8a3a940c2cf66f34b2137d91019b555265c81b380","charm-ocr.js":"64fa34a455aea95d268d7c49054e171a1e307c639cbd30055ea2dd578d75236b","engine.js":"39e0fd6edfc5e3b8c63ae216a528061b9ba1cad292a3e113b99d59f897f66405","index.html":"d201f4d9fab151a3165b1abbbe4cfec234abf2a68d9d7f8d1f75fc46c70260f4","model.js":"aaf8c4bbbe2103f278d37ed9adeb3b179fc7353a5e24d507ac8982f9c2c1526f","storage.js":"a896b9287637fb1d0d7a9e270597c183b6768663484433a3b9167e9221fdd514","styles.css":"ab3023c3fe31a51e396fb6d3fbef6d3caf32afb6c99f8389e8eba3d457c173aa","weakness.js":"17f924f35305d4c511d5ade95e1dc51ec1a0e023741e5d15c8abe2acde6fbf59","worker.js":"f0f7342595636614fec679b64db1f5a66d21d0c1551c2e385b4a79f6ef69583d","catalog-fixture-2.json":"cd9a6ad523ed88afb25ccc5a37b481e7b29513e42ab9c1b68a003b55f1a85415","catalog-manifest.json":"b11e16ed7c3ef879505e2f887a38b55552f14f0be7e33e4bbd08ff62b6a0329d","icon-192.png":"e24af30acc0a1a5b69d710e4785f2fdaa9ac93408a952d0b26534c52000342cc","icon-512.png":"3f037d2f54e32e95d70c7f3890d8d5dfd5154cbb05f53fefefbbbaaa36d8d403","app.webmanifest":"523ac4a38949af2c5e1336c3148acc48bfaac19d1b88513339ce515ce5f6dfaf"};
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

