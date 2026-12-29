# Hosting

Aplikacja potrzebuje serwera i trwałego dysku na bazę SQLite i załączniki. GitHub Pages, Vercel i Netlify się nie nadają: nie uruchomią serwera i nie zachowają plików. Na GitHub Pages działa tylko [demo](https://kkamilll.github.io/Helpdesk/) z fikcyjnymi danymi w przeglądarce.

## Porównanie

| | Na komputerze (teraz) | Własny serwer (VPS) | Render, Railway, Fly.io | Później: kilka serwerów |
| --- | --- | --- | --- | --- |
| Baza | SQLite | SQLite | SQLite na płatnym trwałym dysku | PostgreSQL, np. Neon lub Supabase |
| Gdzie są dane | `server/data/helpdesk.db`, załączniki w `server/uploads/` | wolumeny Dockera; ścieżki w `DB_PATH` i `UPLOAD_DIR` | dysk podłączony do usługi | w usłudze bazodanowej |
| HTTPS | niepotrzebny | Caddy | jest | jest |
| Zmiany w kodzie | nie | nie | nie | tak: `server/src/db/database.js` i zapytania w `server/src/routes/` |

SQLite to jeden plik obsługiwany przez samą aplikację, więc nie trzeba instalować ani opłacać serwera bazy. Wystarcza, dopóki aplikacja działa w jednej kopii.

## Opcja A: własny serwer (VPS) z Dockerem (zalecana)

1. Pobierz kod:

```bash
git clone https://github.com/kkamilll/Helpdesk.git
cd Helpdesk
```

2. W `docker-compose.yml`:
   - w `CLIENT_ORIGIN` wpisz swój adres, np. `https://helpdesk.example.com`,
   - zmień port na `"127.0.0.1:3001:3001"`, żeby nikt nie ominął HTTPS,
   - do `environment` dodaj pierwsze konto. W produkcji konta demo nie powstają, więc bez tego nie da się zalogować:

```yaml
      ADMIN_EMAIL: admin@example.com
      ADMIN_PASSWORD: "tu-wpisz-silne-haslo"
```

3. Uruchom:

```bash
docker compose up -d --build
```

4. HTTPS zapewni [Caddy](https://caddyserver.com/), który sam pobiera certyfikat. W `Caddyfile`:

```
helpdesk.example.com {
  reverse_proxy 127.0.0.1:3001
}
```

Aktualizacja: `git pull`, potem `docker compose up -d --build`. Dane zostają w wolumenach.

## Opcja B: Render, Railway lub Fly.io

1. Utwórz usługę z tego repozytorium na podstawie `Dockerfile`.
2. Podłącz trwały dysk pod `/app/data` i ustaw `UPLOAD_DIR=/app/data/uploads`, żeby baza i załączniki były na jednym dysku. Bez niego znikną po restarcie. Przy błędzie zapisu sprawdź uprawnienia dysku, bo aplikacja działa jako użytkownik `node`.
3. Ustaw `CLIENT_ORIGIN`, `ADMIN_EMAIL` i `ADMIN_PASSWORD`.
4. Adres do sprawdzania stanu: `/api/health`.

## Po wdrożeniu

- Zaloguj się, usuń `ADMIN_PASSWORD` z ustawień i zmień hasło.
- Jeśli konto nie powstało, sprawdź logi. Hasło musi mieć min. 10 znaków, małą i wielką literę, cyfrę i znak specjalny.
- Uruchamiaj tylko jedną kopię aplikacji na tej samej bazie.

## Kopie zapasowe

Aplikacja nie robi ich sama. Kopia przy Dockerze, z krótką przerwą w działaniu:

```bash
docker compose stop
docker compose cp helpdesk:/app/data ./kopia-baza
docker compose cp helpdesk:/app/uploads ./kopia-zalaczniki
docker compose start
```

Kopie trzymaj poza serwerem.
