// Start demo: uruchamia serwer w przeglądarce, kieruje do niego żądania /api i wczytuje zwykły interfejs.
import wasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';
import { start, handle } from './backend.js';
import './demo.css';

const isApi = (url) => typeof url === 'string' && url.startsWith('/api/');
const nativeFetch = window.fetch.bind(window);

window.fetch = async (url, options = {}) => {
  if (!isApi(url)) return nativeFetch(url, options);
  const res = await handle(options.method || 'GET', url, options);
  return new Response(res.body, { status: res.status, headers: res.headers });
};

const blobUrl = (res) => URL.createObjectURL(new Blob([res.body], { type: res.headers['content-type'] }));

// Zdjęcia z API nie mają adresu w sieci, więc dostają adres pliku z pamięci.
const nativeSetAttribute = HTMLImageElement.prototype.setAttribute;
HTMLImageElement.prototype.setAttribute = function setAttribute(name, value) {
  if (name !== 'src' || !isApi(value)) return nativeSetAttribute.call(this, name, value);
  handle('GET', value).then((res) => { if (res.status === 200) nativeSetAttribute.call(this, 'src', blobUrl(res)); });
};

// Odnośniki do plików z API: załączniki i eksport CSV.
document.addEventListener('click', async (e) => {
  const link = e.target.closest?.('a[href^="/api/"]');
  if (!link) return;
  e.preventDefault();
  const res = await handle('GET', link.getAttribute('href'));
  if (res.status !== 200) return;
  const disposition = res.headers['content-disposition'] || '';
  const encoded = /filename\*=UTF-8''([^;]+)/.exec(disposition)?.[1];
  const name = encoded ? decodeURIComponent(encoded) : /filename="([^"]+)"/.exec(disposition)?.[1] || 'plik';
  Object.assign(document.createElement('a'), { href: blobUrl(res), download: name }).click();
});

try {
  const wasm = await nativeFetch(wasmUrl);
  if (!wasm.ok) throw new Error('nie wczytano bazy danych');
  await start(await wasm.arrayBuffer());
  await handle('POST', '/api/auth/login', { body: JSON.stringify({ email: 'admin@helpdesk.local', password: 'Admin!Helpdesk2026' }) });
  await import('../src/main.jsx');
} catch (e) {
  console.error(e);
  document.getElementById('root').textContent = `Nie udało się uruchomić demo: ${e.message}`;
}
