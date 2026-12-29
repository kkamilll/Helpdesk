# SecureDesk

[![Testy](https://github.com/kkamilll/Helpdesk/actions/workflows/ci.yml/badge.svg)](https://github.com/kkamilll/Helpdesk/actions/workflows/ci.yml)

System helpdesk do obsługi zgłoszeń w firmie: SLA, załączniki, baza wiedzy, oceny i dziennik audytu.

**[Demo na żywo](https://kkamilll.github.io/Helpdesk/)** - działa w przeglądarce, na fikcyjnych danych, od razu na koncie administratora.

![Pulpit administratora](docs/screenshot.png)

## Funkcje

- **Zgłoszenia:** numeracja `HD-XXXX`, priorytety z SLA, tagi, listy kontrolne, historia zmian, akcje zbiorcze, eksport CSV
- **Załączniki:** przeciąganie plików, wklejanie zrzutów ekranu (`Ctrl+V`), galeria z podglądem
- **Praca zespołu:** notatki wewnętrzne, szablony odpowiedzi, czas pracy, baza wiedzy, powiadomienia
- **Analityka:** zgodność SLA, oceny satysfakcji (CSAT), obciążenie agentów
- **Administracja:** użytkownicy, kategorie, eksport dziennika audytu

## Uruchomienie

Wymaga Node.js 24.

```bash
npm run install:all
npm run build
npm start    # http://127.0.0.1:3001
```

| Komenda | Opis |
| --- | --- |
| `npm run dev:server` i `npm run dev:client` | Praca nad kodem, w dwóch terminalach |
| `npm test` | Testy API, bezpieczeństwa i demo |
| `npm run build:demo` | Buduje demo do katalogu `dist-demo/` |

| Konto demo | E-mail | Hasło |
| --- | --- | --- |
| Administrator | `admin@helpdesk.local` | `Admin!Helpdesk2026` |
| Agent | `agent@helpdesk.local` | `Agent!Helpdesk2026` |
| Użytkownik | `jan.kowalski@helpdesk.local` | `User!Helpdesk2026` |

## Konfiguracja

Skopiuj [`.env.example`](.env.example) do `.env`. Na serwerze ustaw `NODE_ENV=production`, `CLIENT_ORIGIN` (adres HTTPS), `TRUST_PROXY=true` i `COOKIE_SECURE=true`.

## Hosting

| | Gdzie | Baza | Co trzeba zrobić |
| --- | --- | --- | --- |
| **Teraz** | GitHub Pages (demo) | SQLite w przeglądarce, fikcyjne dane | nic, publikuje się po każdym `git push` |
| **Teraz** | Na komputerze | SQLite | patrz Uruchomienie |
| **Może być** | Własny serwer (VPS) | SQLite | Docker, domena i HTTPS (Caddy) |
| **Może być** | Render, Railway, Fly.io | SQLite | podłączyć repozytorium i płatny trwały dysk |
| **Później** | Kilka serwerów | PostgreSQL, np. Neon lub Supabase | zmiany w kodzie zapytań do bazy |

Uruchomienie na serwerze (baza i zdjęcia zostają w trwałych wolumenach):

```bash
docker compose up -d --build
```

Krok po kroku (HTTPS, pierwsze konto, Render, kopie): [docs/hosting.md](docs/hosting.md). Plany: [TODO.md](TODO.md).

## Bezpieczeństwo

Hasła haszowane scryptem, blokada po 5 błędnych próbach, sesje po stronie serwera, ochrona CSRF, role `user`, `agent` i `admin`, zapytania parametryzowane, nagłówki CSP. Typ plików jest sprawdzany po zawartości, a eksport CSV jest zabezpieczony przed formułami.

## Budowa

React 19, Vite, Tailwind CSS 4, Express 5, Zod i wbudowane w Node.js SQLite. Demo uruchamia ten sam kod serwera w przeglądarce dzięki [sql.js](https://github.com/sql-js/sql.js).

```
client/        interfejs
client/demo/   wersja działająca w przeglądarce (GitHub Pages)
server/        API, baza, pliki, testy
```

## Autor

[Kamil](https://github.com/kkamilll)
