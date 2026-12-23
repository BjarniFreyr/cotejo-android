/** Keeps the program in the tablet, to open without internet, and says when a new version is ready. Nothing changes until `apply` is called. */
export function watchVersions(ready: (apply: () => void) => void) {
  const workers = navigator.serviceWorker;
  if (!workers) return;
  const updating = !!workers.controller; // the first one to arrive is not a change of version
  workers.addEventListener('controllerchange', () => { if (updating) location.reload(); });
  workers.register('./sw.js', { updateViaCache: 'none' }).then((registration) => {
    const look = () => { if (registration.waiting && workers.controller) ready(() => registration.waiting?.postMessage('apply')); };
    look();
    registration.addEventListener('updatefound', () => { registration.installing?.addEventListener('statechange', look); });
    addEventListener('online', () => { registration.update().catch(() => {}); });
  }).catch(() => {}); // without internet the first time, or in a page that was not opened by its address
}
