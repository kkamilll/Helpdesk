import { hashPassword, validatePasswordStrength } from '../security/password.js';

/**
 * Idempotent initial seed:
 * - Always initializes default categories and tags.
 * - In production (NODE_ENV=production): NEVER seeds hardcoded demo passwords;
 *   optionally bootstraps an admin from ADMIN_EMAIL + ADMIN_PASSWORD env vars.
 * - In development/test: seeds demo accounts, sample tickets, macros, and KB articles.
 */
export function seedDatabase(db, config) {
  const categoryCount = db.prepare('SELECT COUNT(*) AS cnt FROM categories').get().cnt;
  if (categoryCount === 0) {
    const insertCat = db.prepare('INSERT INTO categories (name, description) VALUES (?, ?)');
    const categories = [
      ['Sprzęt IT', 'Laptopy, monitory, drukarki, akcesoria biurowe'],
      ['Oprogramowanie', 'Instalacje, licencje, błędy aplikacji firmowych'],
      ['Dostępy i Uprawnienia', 'Konta użytkowników, reset haseł, uprawnienia do zasobów'],
      ['Sieć i VPN', 'Wi-Fi, dostęp zdalny VPN, połączenia sieciowe'],
      ['Bezpieczeństwo', 'Podejrzane wiadomości phishingowe, incydenty bezpieczeństwa'],
      ['Inne', 'Pozostałe zgłoszenia wsparcia'],
    ];
    for (const [name, desc] of categories) {
      insertCat.run(name, desc);
    }
  }

  const tagCount = db.prepare('SELECT COUNT(*) AS cnt FROM tags').get().cnt;
  if (tagCount === 0) {
    const insertTag = db.prepare('INSERT INTO tags (name, color) VALUES (?, ?)');
    const tags = [
      ['PILNE', 'red'],
      ['VPN', 'blue'],
      ['Phishing', 'rose'],
      ['VIP', 'amber'],
      ['Hardware', 'slate'],
      ['ERP', 'indigo'],
      ['Bezpieczeństwo', 'purple'],
    ];
    for (const [name, color] of tags) {
      insertTag.run(name, color);
    }
  }

  const userCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;

  if (config.isProd) {
    if (userCount === 0 && process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
      const check = validatePasswordStrength(process.env.ADMIN_PASSWORD);
      if (check.valid) {
        db.prepare(`
          INSERT INTO users (email, full_name, password_hash, role, is_active)
          VALUES (?, ?, ?, 'admin', 1)
        `).run(
          process.env.ADMIN_EMAIL.trim().toLowerCase(),
          process.env.ADMIN_NAME?.trim() || 'Administrator',
          hashPassword(process.env.ADMIN_PASSWORD)
        );
      } else {
        console.warn('[Helpdesk] Pominięto ADMIN_PASSWORD z .env - hasło nie spełnia polityki bezpieczeństwa.');
      }
    }
    return;
  }

  if (userCount === 0) {
    const insertUser = db.prepare(`
      INSERT INTO users (email, full_name, password_hash, role, is_active)
      VALUES (?, ?, ?, ?, 1)
    `);
    insertUser.run('admin@helpdesk.local', 'Anna Nowak (Admin)', hashPassword('Admin!Helpdesk2026'), 'admin');
    insertUser.run('agent@helpdesk.local', 'Piotr Wiśniewski (Agent)', hashPassword('Agent!Helpdesk2026'), 'agent');
    insertUser.run('jan.kowalski@helpdesk.local', 'Jan Kowalski', hashPassword('User!Helpdesk2026'), 'user');
    insertUser.run('maria.zielinska@helpdesk.local', 'Maria Zielińska', hashPassword('User!Helpdesk2026'), 'user');
  }

  const admin = db.prepare("SELECT id FROM users WHERE email = 'admin@helpdesk.local'").get();
  const agent = db.prepare("SELECT id FROM users WHERE email = 'agent@helpdesk.local'").get();
  const jan = db.prepare("SELECT id FROM users WHERE email = 'jan.kowalski@helpdesk.local'").get();
  const maria = db.prepare("SELECT id FROM users WHERE email = 'maria.zielinska@helpdesk.local'").get();
  const cats = db.prepare('SELECT id, name FROM categories').all();
  const catByName = Object.fromEntries(cats.map((c) => [c.name, c.id]));

  const macroCount = db.prepare('SELECT COUNT(*) AS cnt FROM canned_responses').get().cnt;
  if (macroCount === 0 && admin && agent) {
    const insertMacro = db.prepare(`
      INSERT INTO canned_responses (title, shortcut, body, category_id, created_by)
      VALUES (?, ?, ?, ?, ?)
    `);
    insertMacro.run(
      'Powitanie i przyjęcie zgłoszenia',
      '/powitanie',
      'Dzień dobry {{userName}},\n\nDziękujemy za zgłoszenie {{ticketNumber}}. Sprawdzamy temat i wrócimy z odpowiedzią najszybciej jak to możliwe.\n\nPozdrawiamy,\nZespół Wsparcia IT',
      null,
      agent.id
    );
    insertMacro.run(
      'Prośba o zrzut ekranu / logi',
      '/logi',
      'Dzień dobry {{userName}},\n\nAby przyspieszyć analizę zgłoszenia {{ticketNumber}}, prosimy o załączenie zrzutu ekranu z komunikatem błędu lub pliku logów (.log / .txt).\n\nDziękujemy!',
      catByName['Oprogramowanie'] || null,
      agent.id
    );
    insertMacro.run(
      'Instrukcja resetu VPN',
      '/vpn',
      'Dzień dobry {{userName}},\n\nProsimy o odinstalowanie starego profilu VPN, ponowne uruchomienie komputera i pobranie aktualnego certyfikatu z portalu firmowego. Jeśli błąd 809 nadal występuje, prosimy o informację zwrotną.',
      catByName['Sieć i VPN'] || null,
      agent.id
    );
    insertMacro.run(
      'Potwierdzenie incydentu phishingu',
      '/phishing',
      'Dziękujemy za czujność!\n\nWiadomość została zakwalifikowana jako próba phishingu. Domena nadawcy została zablokowana na bramce pocztowej. Jeśli nie klikano w link ani nie podawano hasła, żadne dalsze działania nie są wymagane.',
      catByName['Bezpieczeństwo'] || null,
      admin.id
    );
  }

  const ticketCount = db.prepare('SELECT COUNT(*) AS cnt FROM tickets').get().cnt;
  if (ticketCount === 0 && admin && agent && jan && maria) {
    const addHours = (hours) => new Date(Date.now() + hours * 3600 * 1000).toISOString();

    const insertTicket = db.prepare(`
      INSERT INTO tickets (ticket_number, title, description, status, priority, category_id, created_by, assigned_to, sla_due_at, resolved_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const t1 = insertTicket.run(
      'HD-0001',
      'Brak dostępu do firmowego VPN po aktualizacji systemu',
      'Po wczorajszej aktualizacji Windows klient VPN zwraca błąd certyfikatu (kod 809). Nie mogę połączyć się z repozytorium ani serwerem plików z pracy zdalnej.',
      'in_progress',
      'high',
      catByName['Sieć i VPN'],
      jan.id,
      agent.id,
      addHours(config.slaHours.high),
      null
    );

    const t2 = insertTicket.run(
      'HD-0002',
      'Podejrzany e-mail z prośbą o pilną zmianę hasła do bankowości',
      'Otrzymałem wiadomość z domeny przypominającej naszą firmową z linkiem do logowania. Nie klikałem w link, przesyłam zgłoszenie do analizy zespołu bezpieczeństwa.',
      'open',
      'critical',
      catByName['Bezpieczeństwo'],
      jan.id,
      null,
      addHours(-1),
      null
    );

    const t3 = insertTicket.run(
      'HD-0003',
      'Prośba o dostęp do modułu raportowego ERP',
      'W związku ze zmianą stanowiska potrzebuję uprawnień tylko do odczytu w module raportowania sprzedaży ERP. Akceptacja przełożonego dostępna na życzenie.',
      'waiting',
      'medium',
      catByName['Dostępy i Uprawnienia'],
      maria.id,
      agent.id,
      addHours(config.slaHours.medium),
      null
    );

    const t4 = insertTicket.run(
      'HD-0004',
      'Drukarka na 2. piętrze nie pobiera papieru',
      'Drukarka HP LaserJet w pokoju 204 wyświetla komunikat o zacięciu w podajniku nr 2 mimo pustej tacy.',
      'resolved',
      'low',
      catByName['Sprzęt IT'],
      maria.id,
      agent.id,
      addHours(48),
      new Date().toISOString()
    );

    // Assign tags to sample tickets
    const allTags = db.prepare('SELECT id, name FROM tags').all();
    const tagByName = Object.fromEntries(allTags.map((t) => [t.name, t.id]));
    const attachTag = db.prepare('INSERT OR IGNORE INTO ticket_tags (ticket_id, tag_id) VALUES (?, ?)');
    if (tagByName['VPN']) attachTag.run(t1.lastInsertRowid, tagByName['VPN']);
    if (tagByName['Phishing']) attachTag.run(t2.lastInsertRowid, tagByName['Phishing']);
    if (tagByName['PILNE']) attachTag.run(t2.lastInsertRowid, tagByName['PILNE']);
    if (tagByName['ERP']) attachTag.run(t3.lastInsertRowid, tagByName['ERP']);
    if (tagByName['Hardware']) attachTag.run(t4.lastInsertRowid, tagByName['Hardware']);

    // Checklist items for ticket 1 & 2
    const insertChecklist = db.prepare(
      'INSERT INTO ticket_checklists (ticket_id, title, is_done, created_by) VALUES (?, ?, ?, ?)'
    );
    insertChecklist.run(t1.lastInsertRowid, 'Zweryfikować ważność certyfikatu Root CA', 1, agent.id);
    insertChecklist.run(t1.lastInsertRowid, 'Wypchnąć nowy profil GPO na stację roboczą', 0, agent.id);
    insertChecklist.run(t1.lastInsertRowid, 'Potwierdzić połączenie VPN z użytkownikiem', 0, agent.id);
    insertChecklist.run(t2.lastInsertRowid, 'Przeanalizować nagłówki SPF/DKIM/DMARC', 0, admin.id);
    insertChecklist.run(t2.lastInsertRowid, 'Zablokować domenę nadawcy na bramce pocztowej', 0, admin.id);

    // Worklogs
    const insertWorklog = db.prepare(
      'INSERT INTO ticket_worklogs (ticket_id, author_id, minutes, note) VALUES (?, ?, ?, ?)'
    );
    insertWorklog.run(t1.lastInsertRowid, agent.id, 35, 'Diagnoza logów klienta VPN i weryfikacja certyfikatów');
    insertWorklog.run(t4.lastInsertRowid, agent.id, 20, 'Czyszczenie rolek podajnika nr 2 i test wydruku');

    // CSAT rating for resolved ticket 4
    db.prepare('INSERT INTO ticket_ratings (ticket_id, user_id, rating, comment) VALUES (?, ?, ?, ?)').run(
      t4.lastInsertRowid,
      maria.id,
      5,
      'Bardzo szybka i sprawna naprawa, dziękuję!'
    );

    const insertComment = db.prepare(`
      INSERT INTO ticket_comments (ticket_id, author_id, body, is_internal)
      VALUES (?, ?, ?, ?)
    `);
    insertComment.run(
      t1.lastInsertRowid,
      agent.id,
      'Dziękuję za zgłoszenie. Proszę o sprawdzenie, czy w Menedżerze Certyfikatów widoczny jest nowy certyfikat Root CA z tego miesiąca.',
      0
    );
    insertComment.run(
      t1.lastInsertRowid,
      agent.id,
      'Notatka wewnętrzna: znany problem po KB5034441 - jeśli brak certyfikatu, wypchnąć profil GPO.',
      1
    );
    insertComment.run(
      t3.lastInsertRowid,
      agent.id,
      'Wysłaliśmy prośbę o akceptację do kierownika działu. Czekamy na potwierdzenie.',
      0
    );

    const insertHistory = db.prepare(`
      INSERT INTO ticket_history (ticket_id, actor_id, action, old_value, new_value)
      VALUES (?, ?, ?, ?, ?)
    `);
    insertHistory.run(t1.lastInsertRowid, jan.id, 'created', null, 'open');
    insertHistory.run(t1.lastInsertRowid, agent.id, 'status_changed', 'open', 'in_progress');
    insertHistory.run(t2.lastInsertRowid, jan.id, 'created', null, 'open');
    insertHistory.run(t4.lastInsertRowid, agent.id, 'status_changed', 'in_progress', 'resolved');

    // Sample notifications
    const insertNotif = db.prepare(`
      INSERT INTO notifications (user_id, type, title, message, ticket_id, is_read)
      VALUES (?, ?, ?, ?, ?, 0)
    `);
    insertNotif.run(
      jan.id,
      'comment',
      'Nowa odpowiedź w HD-0001',
      'Piotr Wiśniewski (Agent) dodał odpowiedź do Twojego zgłoszenia.',
      t1.lastInsertRowid
    );
    insertNotif.run(
      agent.id,
      'sla',
      'Przekroczony czas SLA: HD-0002',
      'Krytyczne zgłoszenie bezpieczeństwa oczekuje na przypisanie!',
      t2.lastInsertRowid
    );
    insertNotif.run(
      admin.id,
      'security',
      'Zgłoszenie incydentu bezpieczeństwa',
      'Nowe zgłoszenie krytyczne HD-0002 wymaga uwagi zespołu SOC.',
      t2.lastInsertRowid
    );

    const insertKb = db.prepare(`
      INSERT INTO kb_articles (title, category_id, content, published, author_id, views)
      VALUES (?, ?, ?, 1, ?, ?)
    `);
    insertKb.run(
      'Jak bezpiecznie skonfigurować dostęp VPN na laptopie firmowym',
      catByName['Sieć i VPN'],
      '1. Upewnij się, że system operacyjny ma zainstalowane najnowsze aktualizacje bezpieczeństwa.\n2. Otwórz klienta VPN i wybierz profil "Firma-SSO".\n3. Zaloguj się kontem domenowym i potwierdź logowanie w aplikacji uwierzytelniającej (MFA).\n4. W razie błędu certyfikatu uruchom ponownie usługę i zgłoś ticket w kategorii Sieć i VPN.',
      admin.id,
      42
    );
    insertKb.run(
      'Jak rozpoznać i zgłosić próbę phishingu',
      catByName['Bezpieczeństwo'],
      'Zwróć uwagę na:\n- Nietypowy adres nadawcy (literówki w domenie).\n- Presję czasu ("natychmiast zablokujemy konto").\n- Podejrzane załączniki (.zip, .html, .exe) lub linki do formularzy logowania.\n\nNigdy nie podawaj hasła w linku z maila! Utwórz pilne zgłoszenie w kategorii Bezpieczeństwo z priorytetem Krytyczny.',
      admin.id,
      87
    );
    insertKb.run(
      'Zasady tworzenia silnych haseł i zarządzanie kontem',
      catByName['Dostępy i Uprawnienia'],
      'Silne hasło powinno zawierać minimum 10 znaków, w tym wielką literę, małą literę, cyfrę oraz znak specjalny.\nNie używaj tego samego hasła w różnych serwisach. Po 5 nieudanych próbach logowania konto jest automatycznie blokowane na 15 minut w celu ochrony przed atakami brute-force.',
      agent.id,
      31
    );

    db.prepare(`
      INSERT INTO audit_logs (user_id, action, target_type, target_id, ip_address, details)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(admin.id, 'system.seed', 'system', 'init', '127.0.0.1', JSON.stringify({ message: 'Zainicjalizowano bazę danych' }));
  }
}
