/* 긍정마켓 특가라운지 — Service Worker
 * 전략: 네트워크 우선(network-first)
 *  - 매일 상품·가격이 바뀌므로 항상 네트워크에서 최신 페이지를 먼저 받아오고,
 *    받아오면 캐시를 최신본으로 덮어쓴다.
 *  - 오프라인(네트워크 실패)일 때만 캐시를 꺼내 쓴다.
 *  - 같은 출처(GitHub Pages) GET 요청만 다룬다. 외부 폰트·이미지·제휴 링크는 그대로 통과.
 */
const CACHE_NAME = "positive-market-v1";
// 설치 단계에는 가벼운 자산만 미리 받는다. (index.html은 3.6MB라 설치를 막지 않고,
// 첫 방문 후 백그라운드 및 다음 페이지 이동 때 network-first 흐름에서 캐시된다.)
const CORE_ASSETS = ["/manifest.webmanifest", "/icon-192.png", "/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.all(
          CORE_ASSETS.map((url) =>
            cache.add(new Request(url, { cache: "reload" })).catch(() => {})
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
      .then(() => {
        // 첫 방문 직후 백그라운드로 첫 페이지를 캐시에 데워 둔다 (실패해도 무해).
        fetch("/")
          .then((res) => {
            if (res && res.ok) return caches.open(CACHE_NAME).then((c) => c.put("/", res));
          })
          .catch(() => {});
      })
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  let url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }
  if (url.origin !== self.location.origin) return;

  event.respondWith(networkFirst(req));
});

async function networkFirst(req) {
  const cache = await caches.open(CACHE_NAME);
  // 페이지 이동(navigate)은 쿼리스트링과 무관하게 "/" 하나로 캐시해 둔다.
  const isNavigate = req.mode === "navigate";
  const key = isNavigate ? "/" : req;

  try {
    const res = await fetch(req);
    if (res && res.ok && res.status === 200 && res.type === "basic") {
      cache.put(key, res.clone()).catch(() => {});
    }
    return res;
  } catch (err) {
    const cached = await cache.match(key);
    if (cached) return cached;

    if (isNavigate) {
      const shell = (await cache.match("/")) || (await cache.match("/index.html"));
      if (shell) return shell;
    }
    return new Response("오프라인 상태입니다. 연결 후 다시 열어 주세요.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}
