# Raumbuchung

Web-App zur Buchung von Meetingräumen.

Stack: Angular 21 + Optimus UI · Express 5 (Node 22) · MariaDB 10.11

## Struktur

```
backend/    Express-API, liefert den Angular-Build aus (Port 3000)
frontend/   Angular-App
db/         Schema (010), Testdaten (02x), Ergänzungen für die Anwendung (030)
docs/       API, Personas, Stack-Entscheidung, Aufgabenplan, ERD (docs/db/)
```

## Dokumentation

- [API](docs/api.md)
- [Aufgabenplan](docs/plan.md)
- [Personas](<docs/Personas - LF10 Benutzerschnittstellen.pdf>)
- [Stack-Entscheidung](<docs/Stack-Entscheidung Raumbuchung - Vorbereitung Kundengespraech (1).pdf>)
- ERD: [Entity-Relationship-Modell](docs/db/entity-relationship-model.html) · [Erweitertes ERD](docs/db/erweitertes-erd.html) · [Erweitertes ERD (Chen, PNG)](docs/db/erweitertes-erd-chen.png)

## Einrichten

Voraussetzungen: Node 22, npm ≥ 11, MariaDB ab 10.11. Alle Befehle im Projektordner.

**1. Datenbank** – als Datenbank-Admin, hier über `sudo mariadb`:

```bash
sudo mariadb < db/010_init_db.sql
for file in db/02*.sql; do sudo mariadb < "$file"; done   # Testdaten, nur einmal laden
sudo mariadb < db/030_app.sql
sudo mariadb -e "CREATE USER raumbuchung@localhost IDENTIFIED BY '<passwort>';
GRANT SELECT, INSERT, UPDATE, DELETE ON raumbuchung.* TO raumbuchung@localhost;
CREATE USER raumbuchung@127.0.0.1 IDENTIFIED BY '<passwort>';
GRANT SELECT, INSERT, UPDATE, DELETE ON raumbuchung.* TO raumbuchung@127.0.0.1;"
```

Das Backend verbindet sich per TCP mit `127.0.0.1`. Ist in MariaDB `skip-name-resolve`
aktiv, passt dazu nur der zweite Benutzer; ohne ihn antwortet jede Anfrage mit
`DATABASE_UNAVAILABLE`.

`010` und `030` lassen sich gefahrlos wiederholen. Ohne die Testdaten fehlen auch
Rollen, Abteilungen und das erste Admin-Konto.

**2. Pakete und Konfiguration**

```bash
npm run setup
cp backend/.env.example backend/.env
```

In `backend/.env` mindestens `DB_PASSWORD` und `SESSION_SECRET` eintragen, für eine
Vorführung zusätzlich `DEMO_MODE=true`. Die Datei erklärt alle Variablen.

**3. Demo-Daten** (nur mit `DEMO_MODE=true`)

```bash
npm run demo:reset
```

Das löscht alle Buchungen, das Protokoll und alle Sitzungen, stellt Testkonten und
Testräume wieder her und legt Buchungen rund um die aktuelle Woche an. Vor jeder
Vorführung wiederholbar. Selbst angelegte Konten und Räume bleiben bestehen.

**4. Starten** – in zwei Terminals:

```bash
npm run start:backend   # http://localhost:3000
npm start               # http://localhost:4200, leitet /api an das Backend weiter
```

## Demo-Konten

Nach `demo:reset` haben alle Testkonten das Passwort `demo`, zum Beispiel:

| E-Mail | Rolle |
| --- | --- |
| `felix.brandt@firma.de` | Administrator |
| `harald.weizmann@firma.de` | Mitarbeiter |
| `jonas.pfeiffer@firma.de` | gesperrtes Konto |

## Tests

```bash
npm run test:backend
```

Tests mit echter Datenbank laufen nur, wenn `TEST_DB_NAME` in `backend/.env` gesetzt
ist; sonst werden sie übersprungen. Die Testdatenbank wird bei jedem Lauf geleert:

```bash
sudo mariadb -e "CREATE DATABASE raumbuchung_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
GRANT ALL ON raumbuchung_test.* TO raumbuchung@localhost;"
```

## Produktion

```bash
npm run setup
npm run build                     # das Backend liefert frontend/dist mit aus
pm2 start ecosystem.config.cjs    # später: pm2 restart terminbuchung
```

- `SESSION_SECRET` ist Pflicht, sonst startet das Backend nicht.
- Erstes Admin-Konto ohne Testdaten anlegen (gibt ein Startpasswort aus; mit einer
  vorhandenen Adresse wird das Konto zum Admin, entsperrt und neu verschlüsselt):

  ```bash
  npm run create-admin -- vorname.nachname@firma.de Vorname Nachname
  ```

- Läuft nginx auf demselben Rechner, `HOST=127.0.0.1` in `backend/.env` setzen. Sonst
  ist Port 3000 direkt erreichbar, und ein Client kann über `X-Forwarded-For` die
  Begrenzung der Fehlversuche pro IP-Adresse umgehen.
- Mit echten Daten `DEMO_MODE=false` und andere Passwörter: Im Demo-Modus zeigt die
  Login-Seite Zugangsdaten für ein Admin-Konto. Eine öffentlich erreichbare Demo kann
  daher jeder als Admin verändern; `npm run demo:reset` stellt sie wieder her.
- HTTPS übernimmt ein Reverse Proxy, der Host und Protokoll weitergibt. Beispiel nginx:

```nginx
location / {
  proxy_pass http://127.0.0.1:3000;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
}
```

Kommt der Host nicht an, werden Anmeldungen mit „fremde Website“ abgelehnt; dann
`APP_ORIGIN=https://<domain>` setzen.

Eine bestehende Installation aktualisieren:

```bash
mariadb-dump raumbuchung > <backup>.sql
git pull
npm run setup
mariadb < db/030_app.sql          # als Datenbank-Admin
# SESSION_SECRET in backend/.env ergänzen
npm run build
pm2 restart terminbuchung
```
