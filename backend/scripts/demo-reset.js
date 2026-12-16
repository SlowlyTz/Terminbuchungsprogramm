import '../env.js';
import { createDatabase } from '../database.js';
import { DEMO_PASSWORD } from '../demo/accounts.js';
import { resetDemo } from '../demo/reset.js';

if (process.env.DEMO_MODE !== 'true') {
  console.error('Abgebrochen: demo:reset löscht alle Buchungen und läuft nur mit DEMO_MODE=true in backend/.env.');
  process.exit(1);
}

const database = createDatabase();
try {
  const result = await resetDemo(database);
  console.log(`Demo-Daten angelegt: ${result.meetings} Buchungen, ${result.auditEntries} Protokolleinträge.`);
  console.log(`Passwort aller Demo-Konten: ${DEMO_PASSWORD}`);
} catch (error) {
  console.error('Demo-Daten konnten nicht angelegt werden:', error.message, error.cause?.message ?? '');
  process.exitCode = 1;
} finally {
  await database.close();
}
