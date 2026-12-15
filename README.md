# SecureDesk — Bezpieczny System Helpdesk

Nowoczesna, pełnostosowa aplikacja typu **Helpdesk / Service Desk** zaprojektowana w podejściu *security-first*. Gotowa do natychmiastowego uruchomienia lokalnie oraz wdrożenia na własnym hostingu (VPS / Docker / chmura).

## Stack technologiczny
- **Backend:** Node.js 24 (`node:sqlite`), Express 5, Helmet, Zod, Multer
- **Frontend:** React 19, Vite, Tailwind CSS v4, Lucide Icons
- **Baza danych i pliki:** SQLite (WAL) + warstwa abstrakcji storage (`local`, gotowa pod S3 / Cloudflare R2)

## Kluczowe funkcje
- **Zarządzanie zgłoszeniami:** numeracja `HD-XXXX`, priorytety z SLA, tagi, lista kontrolna (podzadania), historia zmian, akcje zbiorcze, szybkie akcje oraz eksport do CSV.
- **Zdjęcia i załączniki:** wieloplikowy upload, *drag & drop*, wklejanie zrzutów ekranu (`Ctrl+V`), galeria z podglądem pełnoekranowym (Lightbox) oraz zdjęcia profilowe (avatary).
- **Wsparcie zespołu:** notatki wewnętrzne, szablony odpowiedzi (makra ze zmiennymi), śledzenie czasu pracy (worklogs), baza wiedzy (FAQ), powiadomienia w aplikacji oraz oceny satysfakcji **CSAT**.
- **Analityka i administracja:** pulpit KPI (zgodność SLA, średni CSAT, obciążenie agentów), zarządzanie użytkownikami, kategoriami i eksport dziennika audytu.

## Bezpieczeństwo
- **Uwierzytelnianie:** haszowanie `scrypt` z unikalną solą, polityka silnych haseł, blokada brute-force (5 prób → 15 min) i rate limiting.
- **Sesje i CSRF:** serwerowe sesje (hash SHA-256 w bazie), cookies `HttpOnly` + `SameSite=Strict`, token `X-CSRF-Token` + walidacja `Origin`, zarządzanie aktywnymi sesjami.
- **Autoryzacja i ochrona danych:** RBAC (`user`, `agent`, `admin`), ochrona przed IDOR, 100% parametryzowanych zapytań SQL, walidacja `zod`, nagłówki `Helmet` (CSP, `X-Frame-Options: DENY`), ochrona przed **CSV Formula Injection**.
- **Walidacja plików:** biała lista typów + weryfikacja sygnatur binarnych (*magic bytes*), losowe nazwy UUID, niezmienny **Security Audit Log**.

## Szybki start (lokalnie)
```bash
npm run install:all
npm run build
npm start
```
Aplikacja działa pod adresem: `http://127.0.0.1:3001`

### Testy automatyczne (bezpieczeństwo + API)
```bash
npm test
```

## Wdrożenie na hosting (Docker / VPS)
1. Skopiuj `.env.example` → `.env` i ustaw domenę HTTPS (`CLIENT_ORIGIN`, `NODE_ENV=production`, `TRUST_PROXY=true`, `COOKIE_SECURE=true`).
2. Uruchom kontener z trwałymi wolumenami na bazę i zdjęcia:
```bash
docker compose up -d --build
```
3. Skieruj reverse proxy z SSL (np. Caddy lub Nginx + Certbot) na port `3001`.

## Konta demonstracyjne
| Rola | E-mail | Hasło |
|---|---|---|
| Administrator | `admin@helpdesk.local` | `Admin!Helpdesk2026` |
| Agent | `agent@helpdesk.local` | `Agent!Helpdesk2026` |
| Użytkownik | `jan.kowalski@helpdesk.local` | `User!Helpdesk2026` |
