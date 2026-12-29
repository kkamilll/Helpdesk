// Testy demo: prawdziwe API z server/src na zamiennikach modułów Node.js.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { loadDemo } from './load.js';

let demo;
let csrf = '';

async function call(method, path, body) {
  const headers = csrf ? { 'X-CSRF-Token': csrf } : {};
  const res = await demo.handle(method, `/api/${path}`, { headers, body: body instanceof FormData ? body : body && JSON.stringify(body) });
  return { ...res, data: res.headers['content-type']?.includes('json') ? JSON.parse(res.body) : res.body };
}
async function login(email, password) {
  const res = await call('POST', 'auth/login', { email, password });
  if (res.status === 200) csrf = res.data.csrfToken;
  return res.status;
}
const asAdmin = () => login('admin@helpdesk.local', 'Admin!Helpdesk2026');
const asUser = () => login('jan.kowalski@helpdesk.local', 'User!Helpdesk2026');

before(async () => { demo = await loadDemo(); });

test('demo: logowanie, złe hasło i ochrona CSRF', async () => {
  assert.equal((await call('GET', 'tickets')).status, 401);
  assert.equal(await login('admin@helpdesk.local', 'zle-haslo'), 401);
  assert.equal(await asAdmin(), 200);
  const good = csrf;
  csrf = '';
  assert.equal((await call('POST', 'notifications/read-all')).status, 403);
  csrf = good;
  assert.equal((await call('POST', 'notifications/read-all')).status, 200);
});

test('demo: dane przykładowe we wszystkich widokach administratora', async () => {
  await asAdmin();
  assert.equal((await call('GET', 'tickets')).data.tickets.length, 4);
  for (const p of ['stats', 'categories', 'tags', 'agents', 'kb', 'macros', 'notifications', 'admin/users', 'admin/audit-logs', 'auth/sessions', 'tickets/1']) {
    assert.equal((await call('GET', p)).status, 200, p);
  }
  assert.match((await call('GET', 'tickets/export')).data, /HD-0001/);
  assert.equal((await call('GET', 'nie-ma')).status, 404);
});

test('demo: zgłoszenie, komentarz i zmiana statusu', async () => {
  await asUser();
  const created = await call('POST', 'tickets', { title: 'Nie działa myszka', description: 'Kursor nie reaguje na ruch.', categoryId: 1 });
  assert.equal(created.status, 201);
  const { id } = created.data.ticket;
  assert.equal((await call('POST', 'tickets', { title: 'x' })).status, 400);
  assert.equal((await call('GET', 'admin/users')).status, 403);

  await asAdmin();
  assert.equal((await call('POST', `tickets/${id}/comments`, { body: 'Notatka', isInternal: true })).status, 201);
  assert.equal((await call('PATCH', `tickets/${id}`, { status: 'resolved' })).status, 200);

  await asUser();
  const seen = (await call('GET', `tickets/${id}`)).data;
  assert.equal(seen.ticket.status, 'resolved');
  assert.equal(seen.comments.length, 0, 'użytkownik nie widzi notatek wewnętrznych');
});

test('demo: załączniki są sprawdzane i można je pobrać', async () => {
  await asUser();
  const upload = (name, type, data) => {
    const form = new FormData();
    form.append('files', new Blob([data], { type }), name);
    return call('POST', 'tickets/1/attachments', form);
  };
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 1, 2]);
  const ok = await upload('zrzut.png', 'image/png', png);
  assert.equal(ok.status, 201);
  const file = await call('GET', `tickets/1/attachments/${ok.data.attachment.id}?inline=1`);
  assert.equal(file.headers['content-type'], 'image/png');
  assert.deepEqual([...file.body], [...png]);
  assert.equal((await upload('strona.html', 'text/html', '<b>x</b>')).status, 400);
  assert.equal((await upload('udaje.png', 'image/png', 'tekst')).status, 400);
  assert.equal((await upload('duzy.txt', 'text/plain', new Uint8Array(5 * 1024 * 1024 + 1).fill(65))).status, 413);
});
