# Frontend

Angular 21 + Optimus UI. Spricht ausschließlich mit der REST-API unter `/api` (gleiche Origin, Session-Cookie).

## Entwickeln

```bash
npm ci
npm start             # http://localhost:4200
```

`ng serve` leitet `/api` an das Backend auf `http://localhost:3000` weiter (`proxy.conf.json`), es muss also laufen.
Für ein anderes Ziel eine eigene Datei angeben: `npm start -- --proxy-config <datei>`.

```bash
npm test              # Vitest
npm run build         # Build nach dist/frontend/browser, wird vom Backend ausgeliefert
```

## Aufbau

```
src/app/core/      Datenschicht: API, Session, Guards, Regeln für Buchungen
src/app/layout/    Rahmen mit Seitenleiste
src/app/pages/     Seiten
src/app/shared/    Dialoge und Bausteine für mehrere Seiten
```

- `api.service.ts` enthält alle Endpunkte und liefert Modelle mit `Date`. Fehler kommen immer als `ApiError` mit
  einer deutschen, anzeigbaren `message`.
- `data.service.ts`, `notification.service.ts` und `admin-data.service.ts` halten die Daten als Signals. Änderungen gehen
  zuerst an den Server. `sync.service.ts` lädt alle 30 Sekunden und beim Zurückkehren ins Fenster nach.
- `session.ts` kennt die angemeldete Person. Endet die Sitzung, leeren sich alle Dienste über `onReset`.
- `booking-rules.ts` prüft Datum und Uhrzeit vor dem Absenden; verbindlich prüft der Server.
- `Action` (`action.ts`) steht hinter jedem Knopf, der den Server anspricht: Ladezustand, Fehlertext, kein doppeltes
  Absenden.
