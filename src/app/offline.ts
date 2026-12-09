import { modelUrl, type ModelSize } from './pose';

/**
 * Registers the service worker and pre-downloads the heavy files (MediaPipe
 * runtime + pose model) so the app works at the gym without signal.
 * Calls `onStatus` with a short message for the home screen.
 */
export async function setupOffline(model: ModelSize, onStatus: (msg: string) => void) {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  try {
    // Registering re-checks sw.js on the network; with no signal that fails,
    // but an already-installed worker keeps serving from cache, so carry on.
    await navigator.serviceWorker.register('./sw.js').catch((e) => {
      if (!navigator.serviceWorker.controller) throw e;
    });
    await navigator.serviceWorker.ready;
    const base = import.meta.env.BASE_URL;
    // The page itself and its hashed JS/CSS: on the very first visit these were
    // loaded before the service worker existed, so fetch them again through it.
    const assets = [...document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>('script[src], link[href]')]
      .map((el) => ('src' in el ? el.src : el.href))
      .filter((u) => u.startsWith(location.origin));
    const urls = ['./', ...assets, `${base}mediapipe/wasm/vision_wasm_internal.js`, `${base}mediapipe/wasm/vision_wasm_internal.wasm`, modelUrl(model)];
    const cache = await caches.open('formcheck-v1');
    const missing = [];
    for (const u of urls) if (!(await cache.match(new URL(u, location.href).href, { ignoreSearch: true, ignoreVary: true }))) missing.push(u);
    if (missing.length && !navigator.onLine) {
      onStatus('Open once with signal to enable offline use');
      return;
    }
    if (missing.length) {
      onStatus('Downloading for offline use…');
      // Fetching through the service worker stores each file in the cache.
      await Promise.all(missing.map((u) => fetch(u).then((r) => r.arrayBuffer())));
    }
    onStatus('✓ Ready offline');
  } catch (e) {
    console.warn('offline setup failed', e);
    onStatus('');
  }
}
