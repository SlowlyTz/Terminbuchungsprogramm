# Backend-API

Basis: `/api`, JSON. Zeiten sind ISO 8601 in UTC (`2026-12-16T08:00:00.000Z`).
Alle Endpunkte außer `health`, `config`, `auth/login` und `auth/logout` brauchen eine
Anmeldung, alles unter `/admin` zusätzlich die Admin-Rolle.

Die Anmeldung läuft über ein Session-Cookie (`raumbuchung.sid`, httpOnly,
SameSite=Lax, über HTTPS auch Secure). Konto und Rolle werden bei jeder Anfrage
neu gelesen: Sperren und Rollenwechsel wirken sofort.

Schreibende Anfragen mit Body brauchen `Content-Type: application/json`. Ein
fremder `Origin`-Header wird abgelehnt.

## Typen

```
User       { id, name, firstName, lastName, email, department, role: 'nutzer'|'admin' }
Room       { id, name, capacity, floor, equipment: string[] }
Invitee    { id, name, department, status: 'open'|'accepted'|'declined' }
Booking    { id, roomId, userId, userName, title, start, end, online,
             invitees: Invitee[], onlineInvitees: Invitee[] }
Invitation { id, fromName, title, roomId, start, end, createdAt, status }
AdminUser  { id, firstName, lastName, email, department, role, active, lastLogin: string|null }
AuditEntry { id, at, userName, action, details }
```

`Booking.id` und `Invitation.id` sind die `meeting_id` und bleiben über alle
Änderungen gleich.

## Öffentlich

| Endpunkt | Beschreibung |
| --- | --- |
| `GET /health` | `{ status, uptime }`, Lebenszeichen ohne Datenbankprüfung |
| `GET /config` | `{ demoMode }`; nur bei `DEMO_MODE=true` auch `demoPassword` und `demoAccounts` |
| `POST /auth/login` | `{ email, password, remember? }` → `{ user }` |
| `POST /auth/logout` | 204, auch ohne Sitzung |

Nach 5 Fehlversuchen ist ein Konto 15 Minuten gesperrt; ab dem dritten nennt die
Antwort `remainingAttempts`. Unbekannte Adressen verhalten sich genauso. Ohne
`remember` endet die Sitzung mit dem Browser oder nach 12 Stunden ohne Nutzung,
mit `remember` nach 30 Tagen.

## Angemeldet

| Endpunkt | Beschreibung |
| --- | --- |
| `GET /auth/me` | `{ user }` |
| `POST /auth/password` | `{ currentPassword, newPassword }` → 204; mindestens 8 Zeichen, beendet die anderen Sitzungen |
| `GET /rooms`, `GET /rooms/:id` | aktive Räume, Filter siehe unten |
| `GET /people` | aktive Personen außer der eigenen |
| `GET /bookings?from&to` | Buchungen, die den Zeitraum schneiden (höchstens 800 Tage), ohne abgesagte |
| `POST /bookings` | anlegen → 201 `Booking` |
| `PUT /bookings/:id` | ändern → `Booking` |
| `DELETE /bookings/:id` | absagen → 204 |
| `GET /invitations` | eigene Einladungen, Ende höchstens 30 Tage her |
| `PUT /invitations/:id` | `{ status: 'accepted'\|'declined' }` → `Invitation` |

Body für `POST` und `PUT /bookings`:

```json
{
  "roomId": 1,
  "start": "2026-12-16T08:00:00.000Z",
  "end": "2026-12-16T09:00:00.000Z",
  "title": "Besprechung",
  "inviteeIds": [4, 5],
  "online": true,
  "onlineInviteeIds": [6]
}
```

Regeln für Buchungen:

- Montag bis Freitag, 07:00 bis 19:00 Uhr deutscher Zeit, innerhalb eines Tages,
  nicht in der Vergangenheit. Bei einer laufenden Buchung darf der Beginn
  unverändert bleiben.
- Buchungen im selben Raum überschneiden sich nie, auch nicht bei gleichzeitigen
  Anfragen. Direkt aneinandergrenzende Buchungen sind erlaubt.
- Organisator und `inviteeIds` müssen in den Raum passen; online Zugeschaltete
  zählen nicht. Beim Ändern wird das nur geprüft, wenn der Raum wechselt oder mehr
  Personen im Raum sitzen sollen; eine nachträglich verkleinerte Kapazität sperrt
  bestehende Buchungen also nicht.
- Ändern und absagen dürfen nur der Organisator und Admins.
- Ändern sich Raum oder Zeit, werden alle Eingeladenen erneut gefragt.
- Ein leerer Titel wird zu „Besprechung“. Ohne `online` wird `onlineInviteeIds`
  nicht beachtet.

Filter für `GET /rooms`, kombinierbar:

- `minCapacity=10`: mindestens zehn Plätze.
- `equipment=Beamer&equipment=Whiteboard`: alle genannten Merkmale, höchstens 20.
  Treffer enthalten trotzdem ihre vollständige Ausstattung.

## Verwaltung

| Endpunkt | Beschreibung |
| --- | --- |
| `GET /admin/options` | `{ departments, equipment, floors }` für Auswahlfelder |
| `POST /admin/rooms`, `PUT /admin/rooms/:id` | `{ name, capacity, floor, equipment }` → `Room` |
| `DELETE /admin/rooms/:id` | 204, nur ohne anstehende Buchungen |
| `GET /admin/users` | alle Konten |
| `POST /admin/users` | `{ firstName, lastName, email, department, role }` → 201 `{ user, initialPassword }` |
| `PUT /admin/users/:id` | gleicher Body → `AdminUser` |
| `PUT /admin/users/:id/active` | `{ active }` → `AdminUser`; Entsperren setzt auch Fehlversuche zurück |
| `POST /admin/users/:id/password` | ohne Body → `{ initialPassword }`, beendet alle Sitzungen der Person |
| `GET /admin/audit` | die neuesten 1000 Protokolleinträge |

Das Startpasswort steht nur in dieser einen Antwort und muss persönlich
weitergegeben werden; die Anwendung verschickt keine E-Mails. Abteilung und
Ausstattung müssen in der Datenbank vorhanden sein. Ein neuer Raum mit dem Namen
eines gelöschten reaktiviert diesen.

Protokollierte Aktionen: `login`, `logout`, `booking_created`, `booking_changed`,
`booking_cancelled`, `user_created`, `user_changed`, `role_changed`, `user_locked`
(sperren und entsperren), `room_created`, `room_changed`, `room_deleted`,
`password_reset` (auch eigene Passwortänderungen).

## Fehler

```json
{ "error": { "code": "ROOM_CONFLICT", "message": "Der Raum ist …", "conflict": {} } }
```

`message` ist deutscher Text zum Anzeigen. Technische Details stehen nur im
Serverprotokoll.

| HTTP | Code | Bedeutung |
| --- | --- | --- |
| 400 | `INVALID_INPUT`, `INVALID_JSON` | ungültige Eingabe |
| 400 | `IN_PAST`, `OUTSIDE_HOURS`, `ROOM_FULL` | Buchungsregel verletzt |
| 400 | `WRONG_PASSWORD` | aktuelles Passwort falsch |
| 401 | `UNAUTHENTICATED` | nicht angemeldet |
| 401 | `INVALID_CREDENTIALS` | Anmeldung falsch, ggf. `remainingAttempts` |
| 403 | `ACCOUNT_DISABLED` | Konto gesperrt (nur bei richtigem Passwort) |
| 403 | `FORBIDDEN`, `FORBIDDEN_ORIGIN` | keine Berechtigung, fremde Website |
| 404 | `NOT_FOUND`, `ROOM_NOT_FOUND`, `BOOKING_NOT_FOUND`, `INVITATION_NOT_FOUND`, `USER_NOT_FOUND` | nicht vorhanden |
| 409 | `ROOM_CONFLICT` | Raum belegt, mit `conflict: { title, start, end, userName }` |
| 409 | `BOOKING_PAST` | Termin ist vorbei (ändern, absagen, antworten) |
| 409 | `NAME_TAKEN`, `EMAIL_TAKEN` | Name oder Adresse vergeben |
| 409 | `ROOM_HAS_BOOKINGS` | Raum hat anstehende Buchungen, mit `count` |
| 409 | `SELF_CHANGE` | eigenes Konto sperren oder eigene Admin-Rolle entziehen |
| 413 | `PAYLOAD_TOO_LARGE` | Body größer als 100 KB |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | Body ist kein JSON |
| 423 | `ACCOUNT_LOCKED` | zu viele Fehlversuche, mit `lockedUntil` |
| 429 | `TOO_MANY_REQUESTS` | über 200 Fehlversuche in 15 Minuten von einer IP-Adresse |
| 503 | `DATABASE_UNAVAILABLE`, `DATABASE_BUSY` | Datenbank nicht erreichbar oder überlastet |
| 500 | `INTERNAL_ERROR` | unerwarteter Fehler |
