# Raumbuchung

Web-App zur Buchung von Meetingräumen.

Stack: Angular 21 + Optimus UI · Express 5 (Node 22) · MariaDB 10.11

## Struktur

```
backend/    Express-API, liefert den Angular-Build aus (Port 3000)
frontend/   Angular-App
db/         Schema und Seeds
docs/       Personas, Stack-Entscheidung, Aufgabenplan, ERD (docs/db/)
```

## Dokumentation

- [Aufgabenplan](docs/plan.md)
- [Personas](<docs/Personas - LF10 Benutzerschnittstellen.pdf>)
- [Stack-Entscheidung](<docs/Stack-Entscheidung Raumbuchung - Vorbereitung Kundengespraech (1).pdf>)
- ERD: [Entity-Relationship-Modell](docs/db/entity-relationship-model.html) · [Erweitertes ERD](docs/db/erweitertes-erd.html) · [Erweitertes ERD (Chen, PNG)](docs/db/erweitertes-erd-chen.png)

## Voraussetzungen

Node 22, npm ≥ 11, MariaDB.

## Start

```bash
npm run start         # Frontend auf http://localhost:4200
```

Beim ersten Mal vorher `npm install` in `frontend/` ausführen.

## Frontend

```bash
cd frontend
npm install
npm run start         # http://localhost:4200
npm run build         # Build nach frontend/dist
```

## Backend

```bash
cd backend
npm install
npm run dev           # http://localhost:3000, liefert frontend/dist aus, falls vorhanden
npm test              # HTTP-API-Tests, keine laufende Datenbank nötig
```

Für die Raum-API vor dem Start `backend/.env.example` nach `backend/.env` kopieren
und die lokalen Datenbank-Zugangsdaten eintragen. Das Backend lädt diese Datei
beim Start automatisch; bereits gesetzte Umgebungsvariablen haben Vorrang.
Ohne Datenbankkonfiguration funktionieren Health-Endpunkt und statische Dateien
weiterhin; die Raum-API liefert dann `503`.

Verfügbar: `GET /api/rooms`, optional mit `?minCapacity=10` und/oder
`?equipment=Beamer&equipment=Whiteboard` (alle Ausstattungen erforderlich), und
`GET /api/rooms/:id`. [API-Vertrag und Fehlerformat](docs/api.md).
Das Frontend verwendet weiterhin Demo-Daten.

## Datenbank

```bash
sudo mysql -e "CREATE DATABASE raumbuchung CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER raumbuchung@localhost IDENTIFIED BY 'geheim';
GRANT SELECT, INSERT, UPDATE, DELETE ON raumbuchung.* TO raumbuchung@localhost;"
```

Zugangsdaten in `backend/.env`:

```
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=raumbuchung
DB_USER=raumbuchung
DB_PASSWORD=geheim
```

Danach das vorhandene Schema mit einem Datenbank-Admin importieren und bei Bedarf
die Seed-Dateien in nummerierter Reihenfolge laden:

```bash
mariadb -u root -p < db/010_init_db.sql
# Optional: Testdaten; auf einer frischen Datenbank einmalig ausführen.
for file in db/02*.sql; do mariadb -u root -p raumbuchung < "$file"; done
```

Der Anwendungsbenutzer benötigt keine DDL-Rechte. Die Backend-Verbindungen
verwenden UTC.
