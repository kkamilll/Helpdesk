import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

let server;
let baseUrl;
let db;
let tmpUploadDir;

async function apiFetch(urlPath, { method = 'GET', cookie = '', csrfToken = '', body, rawBody, headers = {} } = {}) {
  const reqHeaders = { ...headers };
  if (cookie) reqHeaders.Cookie = cookie;
  if (csrfToken) reqHeaders['X-CSRF-Token'] = csrfToken;

  let finalBody = rawBody;
  if (body !== undefined) {
    reqHeaders['Content-Type'] = 'application/json';
    finalBody = JSON.stringify(body);
  }

  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: reqHeaders,
    body: finalBody,
  });

  const setCookie = res.headers.get('set-cookie') || '';
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : await res.text();
  return { status: res.status, headers: res.headers, setCookie, data };
}

async function loginAs(email, password) {
  const res = await apiFetch('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  assert.equal(res.status, 200, `Login failed for ${email}: ${JSON.stringify(res.data)}`);
  const cookiePair = res.setCookie.split(';')[0];
  return { cookie: cookiePair, csrfToken: res.data.csrfToken, user: res.data.user, rawSetCookie: res.setCookie };
}

const auth = ({ cookie, csrfToken }) => ({ cookie, csrfToken });

before(async () => {
  tmpUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'helpdesk-test-uploads-'));
  const created = createApp({
    dbPath: ':memory:',
    uploadDir: tmpUploadDir,
    disableRateLimit: true,
    nodeEnv: 'test',
  });
  db = created.db;
  await new Promise((resolve) => {
    server = created.app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (db) db.close();
  if (tmpUploadDir) fs.rmSync(tmpUploadDir, { recursive: true, force: true });
});

describe('SecureDesk - Security & Functional Integration Tests', () => {
  it('sets strict HTTP security headers and hides X-Powered-By', async () => {
    const res = await apiFetch('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(res.headers.get('content-security-policy')?.includes("default-src 'self'"));
    assert.ok(res.headers.get('permissions-policy')?.includes('camera=()'));
  });

  it('sets HttpOnly and SameSite=Strict session cookies on login', async () => {
    const session = await loginAs('jan.kowalski@helpdesk.local', 'User!Helpdesk2026');
    assert.ok(session.rawSetCookie.toLowerCase().includes('httponly'));
    assert.ok(session.rawSetCookie.toLowerCase().includes('samesite=strict'));
    assert.ok(session.csrfToken && session.csrfToken.length >= 20);
  });

  it('rejects weak passwords and ignores role field during registration', async () => {
    const weak = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: { email: 'weak@helpdesk.local', fullName: 'Weak User', password: 'password123' },
    });
    assert.equal(weak.status, 400);

    const reg = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'newuser@helpdesk.local',
        fullName: 'Nowy Użytkownik',
        password: 'Strong!Password2026',
        role: 'admin', // Attempted privilege escalation
      },
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.data.user.role, 'user');
  });

  it('blocks state-changing requests missing or with invalid CSRF token', async () => {
    const jan = await loginAs('jan.kowalski@helpdesk.local', 'User!Helpdesk2026');

    const noCsrf = await apiFetch('/api/tickets', {
      method: 'POST',
      cookie: jan.cookie,
      body: { title: 'Test bez CSRF', description: 'Opis testowy powyżej 10 znaków', categoryId: 1, priority: 'low' },
    });
    assert.equal(noCsrf.status, 403);
    assert.equal(noCsrf.data.code, 'CSRF_MISSING');

    const badCsrf = await apiFetch('/api/tickets', {
      method: 'POST',
      cookie: jan.cookie,
      csrfToken: 'invalid-token-value',
      body: { title: 'Test zły CSRF', description: 'Opis testowy powyżej 10 znaków', categoryId: 1, priority: 'low' },
    });
    assert.equal(badCsrf.status, 403);
    assert.equal(badCsrf.data.code, 'CSRF_INVALID');
  });

  it('enforces IDOR protection and hides internal notes from regular users', async () => {
    const jan = await loginAs('jan.kowalski@helpdesk.local', 'User!Helpdesk2026');
    const agent = await loginAs('agent@helpdesk.local', 'Agent!Helpdesk2026');

    // Ticket 1 belongs to Jan and has 1 public comment + 1 internal note
    const janTicket1 = await apiFetch('/api/tickets/1', { cookie: jan.cookie });
    assert.equal(janTicket1.status, 200);
    assert.ok(janTicket1.data.comments.every((c) => !c.isInternal), 'User must never see internal notes');

    // Agent CAN see internal notes on Ticket 1
    const agentTicket1 = await apiFetch('/api/tickets/1', { cookie: agent.cookie });
    assert.equal(agentTicket1.status, 200);
    assert.ok(agentTicket1.data.comments.some((c) => c.isInternal), 'Agent should see internal notes');

    // Ticket 3 belongs to Maria - Jan must be blocked (403)
    const idorRead = await apiFetch('/api/tickets/3', { cookie: jan.cookie });
    assert.equal(idorRead.status, 403);

    const idorComment = await apiFetch('/api/tickets/3/comments', {
      method: 'POST',
      cookie: jan.cookie,
      csrfToken: jan.csrfToken,
      body: { body: 'Próba dostępu do cudzego zgłoszenia' },
    });
    assert.equal(idorComment.status, 403);

    // Regular user trying to post an internal note gets forced to public
    const forcedPublic = await apiFetch('/api/tickets/1/comments', {
      method: 'POST',
      cookie: jan.cookie,
      csrfToken: jan.csrfToken,
      body: { body: 'Próba notatki wewnętrznej', isInternal: true },
    });
    assert.equal(forcedPublic.status, 201);
    assert.equal(forcedPublic.data.comment.isInternal, false);
  });

  it('enforces RBAC on admin endpoints', async () => {
    const jan = await loginAs('jan.kowalski@helpdesk.local', 'User!Helpdesk2026');
    const agent = await loginAs('agent@helpdesk.local', 'Agent!Helpdesk2026');
    const admin = await loginAs('admin@helpdesk.local', 'Admin!Helpdesk2026');

    assert.equal((await apiFetch('/api/admin/users', { cookie: jan.cookie })).status, 403);
    assert.equal((await apiFetch('/api/admin/users', { cookie: agent.cookie })).status, 403);
    assert.equal((await apiFetch('/api/admin/audit-logs', { cookie: agent.cookie })).status, 403);

    const adminLogs = await apiFetch('/api/admin/audit-logs', { cookie: admin.cookie });
    assert.equal(adminLogs.status, 200);
    assert.ok(adminLogs.data.logs.some((l) => l.action === 'security.idor_blocked'));
  });

  it('prevents SQL injection in ticket search', async () => {
    const jan = await loginAs('jan.kowalski@helpdesk.local', 'User!Helpdesk2026');
    const sqli = await apiFetch(`/api/tickets?search=${encodeURIComponent("' OR '1'='1")}`, {
      cookie: jan.cookie,
    });
    assert.equal(sqli.status, 200);
    assert.equal(sqli.data.tickets.length, 0);
  });

  it('rejects disguised malicious uploads and accepts valid PNG with safe download headers', async () => {
    const jan = await loginAs('jan.kowalski@helpdesk.local', 'User!Helpdesk2026');

    // Fake PNG containing HTML/JS
    const fakeForm = new FormData();
    fakeForm.append('file', new Blob(['<html><script>alert(1)</script></html>'], { type: 'image/png' }), 'evil.png');
    const rejected = await apiFetch('/api/tickets/1/attachments', {
      method: 'POST',
      cookie: jan.cookie,
      csrfToken: jan.csrfToken,
      rawBody: fakeForm,
    });
    assert.equal(rejected.status, 400);

    // Valid PNG magic bytes
    const validPngBytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const validForm = new FormData();
    validForm.append('file', new Blob([validPngBytes], { type: 'image/png' }), 'screenshot.png');
    const uploaded = await apiFetch('/api/tickets/1/attachments', {
      method: 'POST',
      cookie: jan.cookie,
      csrfToken: jan.csrfToken,
      rawBody: validForm,
    });
    assert.equal(uploaded.status, 201);

    const attId = uploaded.data.attachment.id;
    const download = await apiFetch(`/api/tickets/1/attachments/${attId}`, { cookie: jan.cookie });
    assert.equal(download.status, 200);
    assert.ok(download.headers.get('content-disposition')?.startsWith('attachment;'));
    assert.equal(download.headers.get('x-content-type-options'), 'nosniff');
  });

  it('locks account after 5 failed login attempts (brute-force protection)', async () => {
    for (let i = 0; i < 4; i++) {
      const fail = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: { email: 'maria.zielinska@helpdesk.local', password: 'WrongPassword!123' },
      });
      assert.equal(fail.status, 401);
    }

    const fifth = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: { email: 'maria.zielinska@helpdesk.local', password: 'WrongPassword!123' },
    });
    assert.equal(fifth.status, 423);
    assert.equal(fifth.data.code, 'ACCOUNT_LOCKED');

    // Even with correct password, account stays locked
    const blockedCorrect = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: { email: 'maria.zielinska@helpdesk.local', password: 'User!Helpdesk2026' },
    });
    assert.equal(blockedCorrect.status, 423);
  });

  it('prevents CSV formula injection on export and enforces RBAC on bulk/macros/worklogs/CSAT', async () => {
    const jan = await loginAs('jan.kowalski@helpdesk.local', 'User!Helpdesk2026');
    const agent = await loginAs('agent@helpdesk.local', 'Agent!Helpdesk2026');

    // Regular user cannot use staff-only endpoints
    assert.equal((await apiFetch('/api/tickets/export', { cookie: jan.cookie })).status, 403);
    assert.equal((await apiFetch('/api/macros', { cookie: jan.cookie })).status, 403);
    assert.equal(
      (
        await apiFetch('/api/tickets/bulk', {
          method: 'POST',
          cookie: jan.cookie,
          csrfToken: jan.csrfToken,
          body: { ticketIds: [1], status: 'closed' },
        })
      ).status,
      403
    );

    // Create ticket with Excel formula payload
    const created = await apiFetch('/api/tickets', {
      method: 'POST',
      cookie: jan.cookie,
      csrfToken: jan.csrfToken,
      body: {
        title: '=HYPERLINK("http://evil.test","Kliknij")',
        description: 'Test ochrony przed CSV Formula Injection w eksporcie.',
        categoryId: 1,
        priority: 'medium',
      },
    });
    assert.equal(created.status, 201);
    const newId = created.data.ticket.id;

    // Export CSV as agent and verify formula is neutralized with leading single quote
    const csvRes = await apiFetch('/api/tickets/export', { cookie: agent.cookie });
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.data.includes(`"'=HYPERLINK`), 'CSV formula must be prefixed with single quote');

    // Agent can log worklog, add checklist item, and bulk-resolve ticket
    const wl = await apiFetch(`/api/tickets/${newId}/worklogs`, {
      method: 'POST',
      cookie: agent.cookie,
      csrfToken: agent.csrfToken,
      body: { minutes: 25, note: 'Analiza i naprawa' },
    });
    assert.equal(wl.status, 201);

    const bulk = await apiFetch('/api/tickets/bulk', {
      method: 'POST',
      cookie: agent.cookie,
      csrfToken: agent.csrfToken,
      body: { ticketIds: [newId], status: 'resolved' },
    });
    assert.equal(bulk.status, 200);
    assert.equal(bulk.data.updatedCount, 1);

    // Creator can submit CSAT rating on resolved ticket; agent cannot rate creator's ticket
    const agentRate = await apiFetch(`/api/tickets/${newId}/rating`, {
      method: 'POST',
      cookie: agent.cookie,
      csrfToken: agent.csrfToken,
      body: { rating: 5, comment: 'Self rating attempt' },
    });
    assert.equal(agentRate.status, 403);

    const janRate = await apiFetch(`/api/tickets/${newId}/rating`, {
      method: 'POST',
      cookie: jan.cookie,
      csrfToken: jan.csrfToken,
      body: { rating: 5, comment: 'Świetna pomoc!' },
    });
    assert.equal(janRate.status, 201);
  });

  it('supports multi-image upload, safe inline preview only for images, and user avatars', async () => {
    const jan = await loginAs('jan.kowalski@helpdesk.local', 'User!Helpdesk2026');

    const pngBytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const gifBytes = new TextEncoder().encode('GIF89a\x01\x00\x01\x00');
    const txtBytes = new TextEncoder().encode('Log line 1\nLog line 2\n');

    const multiForm = new FormData();
    multiForm.append('files', new Blob([pngBytes], { type: 'image/png' }), 'photo1.png');
    multiForm.append('files', new Blob([gifBytes], { type: 'image/gif' }), 'anim.gif');
    multiForm.append('files', new Blob([txtBytes], { type: 'text/plain' }), 'error.txt');

    const uploaded = await apiFetch('/api/tickets/1/attachments', {
      method: 'POST',
      cookie: jan.cookie,
      csrfToken: jan.csrfToken,
      rawBody: multiForm,
    });
    assert.equal(uploaded.status, 201);
    assert.equal(uploaded.data.attachments.length, 3);

    const pngAtt = uploaded.data.attachments.find((a) => a.originalName === 'photo1.png');
    const txtAtt = uploaded.data.attachments.find((a) => a.originalName === 'error.txt');
    assert.equal(pngAtt.isImage, true);
    assert.equal(txtAtt.isImage, false);

    // Image with ?inline=1 -> Content-Disposition: inline
    const inlineImg = await apiFetch(`/api/tickets/1/attachments/${pngAtt.id}?inline=1`, { cookie: jan.cookie });
    assert.equal(inlineImg.status, 200);
    assert.ok(inlineImg.headers.get('content-disposition')?.startsWith('inline;'));
    assert.equal(inlineImg.headers.get('x-content-type-options'), 'nosniff');

    // Text file with ?inline=1 -> still forced to attachment
    const inlineTxt = await apiFetch(`/api/tickets/1/attachments/${txtAtt.id}?inline=1`, { cookie: jan.cookie });
    assert.equal(inlineTxt.status, 200);
    assert.ok(inlineTxt.headers.get('content-disposition')?.startsWith('attachment;'));

    // Avatar rejects non-images (.txt)
    const badAvatar = new FormData();
    badAvatar.append('avatar', new Blob([txtBytes], { type: 'text/plain' }), 'not-an-image.txt');
    const badAvRes = await apiFetch('/api/auth/avatar', {
      method: 'POST',
      cookie: jan.cookie,
      csrfToken: jan.csrfToken,
      rawBody: badAvatar,
    });
    assert.equal(badAvRes.status, 400);

    // Avatar accepts valid PNG and serves it
    const goodAvatar = new FormData();
    goodAvatar.append('avatar', new Blob([pngBytes], { type: 'image/png' }), 'me.png');
    const goodAvRes = await apiFetch('/api/auth/avatar', {
      method: 'POST',
      cookie: jan.cookie,
      csrfToken: jan.csrfToken,
      rawBody: goodAvatar,
    });
    assert.equal(goodAvRes.status, 200);
    assert.equal(goodAvRes.data.hasAvatar, true);

    const fetchAv = await apiFetch(`/api/auth/avatar/${jan.user.id}`, { cookie: jan.cookie });
    assert.equal(fetchAv.status, 200);
    assert.equal(fetchAv.headers.get('content-type'), 'image/png');
    assert.equal(fetchAv.headers.get('content-security-policy'), "default-src 'none'; sandbox");
  });

  it('keeps Polish file names and serves them in a valid header', async () => {
    const jan = await loginAs('jan.kowalski@helpdesk.local', 'User!Helpdesk2026');
    const form = new FormData();
    form.append('files', new Blob(['log'], { type: 'text/plain' }), 'błąd żółć (1).txt');
    const uploaded = await apiFetch('/api/tickets/1/attachments', { method: 'POST', ...auth(jan), rawBody: form });
    assert.equal(uploaded.status, 201);
    assert.equal(uploaded.data.attachment.originalName, 'błąd żółć (1).txt');

    const file = await apiFetch(`/api/tickets/1/attachments/${uploaded.data.attachment.id}`, { cookie: jan.cookie });
    assert.equal(file.status, 200);
    const encoded = file.headers.get('content-disposition').split("filename*=UTF-8''")[1];
    assert.equal(decodeURIComponent(encoded), 'błąd żółć (1).txt');
  });

  it('records history, timestamps and notifications for bulk updates', async () => {
    const jan = await loginAs('jan.kowalski@helpdesk.local', 'User!Helpdesk2026');
    const agent = await loginAs('agent@helpdesk.local', 'Agent!Helpdesk2026');
    const created = await apiFetch('/api/tickets', {
      method: 'POST',
      ...auth(jan),
      body: { title: 'Akcja zbiorcza', description: 'Sprawdzenie historii zmian.', categoryId: 1, priority: 'medium' },
    });
    const { id, slaDueAt } = created.data.ticket;
    const bulk = (body) => apiFetch('/api/tickets/bulk', { method: 'POST', ...auth(agent), body: { ticketIds: [id], ...body } });
    const read = async () => (await apiFetch(`/api/tickets/${id}`, { cookie: jan.cookie })).data;

    assert.equal((await bulk({ status: 'resolved', priority: 'medium' })).data.updatedCount, 1);
    const resolved = await read();
    assert.ok(resolved.ticket.resolvedAt);
    assert.equal(resolved.ticket.slaDueAt, slaDueAt, 'unchanged priority must not restart the SLA clock');
    assert.ok(resolved.history.some((h) => h.action === 'status_changed' && h.newValue === 'resolved'));
    const { notifications } = (await apiFetch('/api/notifications', { cookie: jan.cookie })).data;
    assert.ok(notifications.some((n) => n.ticketId === id && n.type === 'status'));

    await bulk({ status: 'in_progress' });
    assert.equal((await read()).ticket.resolvedAt, null);
    assert.equal((await bulk({ assignedTo: jan.user.id })).status, 400);
  });

  it('keeps a draft article unpublished when only its title is edited', async () => {
    const agent = await loginAs('agent@helpdesk.local', 'Agent!Helpdesk2026');
    const draft = await apiFetch('/api/kb', {
      method: 'POST',
      ...auth(agent),
      body: { title: 'Szkic artykułu', content: 'Treść w przygotowaniu.', published: false },
    });
    const url = `/api/kb/${draft.data.id}`;
    assert.equal((await apiFetch(url, { method: 'PATCH', ...auth(agent), body: { title: 'Nowy tytuł' } })).status, 200);
    assert.equal((await apiFetch(url, { cookie: agent.cookie })).data.article.published, false);
    assert.equal((await apiFetch(url, { method: 'PATCH', ...auth(agent), body: { categoryId: 9999 } })).status, 400);
  });

  it('starts counting failed logins from zero after a lock expires', async () => {
    const email = 'maria.zielinska@helpdesk.local';
    db.prepare('UPDATE users SET failed_login_attempts = 5, locked_until = ? WHERE email = ?')
      .run(new Date(Date.now() - 1000).toISOString(), email);
    const wrong = await apiFetch('/api/auth/login', { method: 'POST', body: { email, password: 'WrongPassword!123' } });
    assert.equal(wrong.status, 401);
    await loginAs(email, 'User!Helpdesk2026');
  });

  it('hides sessions that expired earlier the same day and rejects oversized requests with 413', async () => {
    const jan = await loginAs('jan.kowalski@helpdesk.local', 'User!Helpdesk2026');
    db.prepare("INSERT INTO sessions (token_hash, user_id, csrf_token, expires_at) VALUES ('stara', ?, 'x', ?)")
      .run(jan.user.id, new Date(Date.now() - 2000).toISOString());
    const { sessions } = (await apiFetch('/api/auth/sessions', { cookie: jan.cookie })).data;
    assert.ok(sessions.every((s) => new Date(s.expires_at) > new Date()));

    const huge = await apiFetch('/api/tickets', { method: 'POST', ...auth(jan), body: { title: 'x'.repeat(300 * 1024) } });
    assert.equal(huge.status, 413);
  });

  it('enforces no-store API caching, Origin/Referer checks, and rejects non-JSON form POSTs', async () => {
    const health = await apiFetch('/api/health');
    assert.ok(health.headers.get('cache-control')?.includes('no-store'));
    assert.equal(health.headers.get('cross-origin-resource-policy'), 'same-origin');
    assert.equal(health.headers.get('cross-origin-opener-policy'), 'same-origin');

    // Mismatched Origin rejected with 403
    const badOrigin = await apiFetch('/api/auth/login', {
      method: 'POST',
      headers: { Origin: 'https://evil.example' },
      body: { email: 'jan.kowalski@helpdesk.local', password: 'User!Helpdesk2026' },
    });
    assert.equal(badOrigin.status, 403);
    assert.equal(badOrigin.data.code, 'CSRF_ORIGIN_MISMATCH');

    // Mismatched Referer rejected with 403
    const badReferer = await apiFetch('/api/auth/login', {
      method: 'POST',
      headers: { Referer: 'https://evil.example/phish' },
      body: { email: 'jan.kowalski@helpdesk.local', password: 'User!Helpdesk2026' },
    });
    assert.equal(badReferer.status, 403);
    assert.equal(badReferer.data.code, 'CSRF_REFERER_MISMATCH');

    // text/plain POST rejected with 415 (blocks simple cross-site form CSRF)
    const plainPost = await apiFetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      rawBody: '{"email":"a@b.c","password":"x"}',
    });
    assert.equal(plainPost.status, 415);
    assert.equal(plainPost.data.code, 'UNSUPPORTED_MEDIA_TYPE');
  });
});
