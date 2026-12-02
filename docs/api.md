# Backend-API – aktueller Stand

Basis: `/api`. Antworten sind JSON. Die Raum-Endpunkte sind vorerst ohne Anmeldung
lesbar. Schreibzugriffe gibt es noch nicht. Vor einer produktiven Nutzung müssen
Session-Anmeldung und Rechteprüfung ergänzt werden.

## Räume

- `GET /api/rooms`: aktive Räume, sortiert nach Name und ID.
- `GET /api/rooms?minCapacity=10`: Räume mit mindestens zehn Plätzen.
  Der optionale Filter akzeptiert ganze Zahlen von 1 bis 65535.
  Ein mehrfach angegebener Kapazitätsfilter ergibt `400`.
- `GET /api/rooms?equipment=Beamer&equipment=Whiteboard`: nur Räume, die **alle**
  angefragten Ausstattungen besitzen. Mit `minCapacity` kombinierbar.
  `equipment` darf bis zu 20-mal angegeben werden, mit je 1 bis 100 Zeichen.
  Leerzeichen am Anfang und Ende werden entfernt, doppelte Namen zusammengefasst.
  Leere oder zu lange Namen sowie unbekannte Filter ergeben `400`.
  Die Namenssuche verwendet die Kollation der Datenbank (im vorhandenen Schema
  ohne Unterscheidung von Groß- und Kleinschreibung). Inaktive Ausstattungen und
  inaktive Zuordnungen zählen nicht. Unbekannte Ausstattungen ergeben `[]`.
- `GET /api/rooms/:id`: ein aktiver Raum; unbekannte oder inaktive Räume ergeben
  `404`. Die ID muss eine ganze Zahl von 1 bis 4294967295 sein.

Raumobjekt (entspricht `Room` in `frontend/src/app/core/models.ts`):

```json
{
  "id": 1,
  "name": "A_01",
  "capacity": 12,
  "floor": "EG",
  "equipment": ["Beamer", "Whiteboard"]
}
```

Die Liste enthält diese Objekte als Array, bei keinem Treffer `[]`.
Eine fehlende Etage wird als `""` geliefert. Nur aktive Ausstattungen und aktive
Raumzuordnungen werden berücksichtigt. Ausstattungsnamen werden nicht mehrfach
ausgegeben; Mengen spielen in diesem DTO keine Rolle.
Auch bei aktivem Ausstattungsfilter enthält jeder Treffer seine vollständige
aktive Ausstattung, nicht nur die angefragten Merkmale.

## Health und Fehler

`GET /api/health` liefert weiterhin `{ "status": "ok", "uptime": 123.4 }`.
Das ist eine Lebenszeichenprüfung des Prozesses, keine Datenbankprüfung.

Fehlerformat:

```json
{
  "error": {
    "code": "INVALID_INPUT",
    "message": "minCapacity muss eine positive ganze Zahl bis 65535 sein."
  }
}
```

| HTTP | Code | Bedeutung |
| --- | --- | --- |
| 400 | `INVALID_INPUT` | Ungültiger Filter oder ungültige ID |
| 400 | `INVALID_JSON` | Ungültiger JSON-Body |
| 404 | `ROOM_NOT_FOUND` | Raum fehlt oder ist inaktiv |
| 404 | `NOT_FOUND` | API-Endpunkt existiert nicht |
| 413 | `PAYLOAD_TOO_LARGE` | JSON-Body überschreitet das Limit von 100 KB |
| 503 | `DATABASE_UNAVAILABLE` | Datenbank nicht konfiguriert oder Abfrage fehlgeschlagen |
| 500 | `INTERNAL_ERROR` | Unerwarteter Serverfehler |

Technische Fehlerdetails werden nur serverseitig protokolliert.

## Tests und nächste Schritte

`cd backend && npm ci && npm test` führt HTTP-Tests mit Supertest und Node Test
Runner aus. Datenbankantworten werden dabei ersetzt; getestet werden DTOs,
Validierung, parametrisierte Abfragen, Fehlerverhalten und der SPA-Fallback.
Ein Test gegen eine echte MariaDB ist damit noch nicht abgedeckt.

Die Angular-Services verwenden weiterhin ihre Demo-Daten. Als nächste Schritte
bieten sich Session-Login mit dem vorhandenen Benutzerschema, danach die
Angular-Anbindung und Buchungs-Endpunkte mit Überschneidungsprüfung an.
