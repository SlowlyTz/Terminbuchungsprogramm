import './env.js';
import { createApp } from './app.js';
import { createDatabase } from './database.js';
import { deleteExpiredSessions } from './sessions.js';

const database = createDatabase();
const app = createApp({ database });
const port = Number(process.env.PORT) || 3000;
// Behind a reverse proxy on the same machine, HOST=127.0.0.1 keeps the port off the network.
const host = process.env.HOST || undefined;

const server = app.listen(port, host, () => {
  console.log(`Terminbuchung backend listening on ${host ?? 'all interfaces'}, port ${port}`);
});

if (process.env.DB_USER && process.env.DB_NAME) {
  const cleanUp = () => deleteExpiredSessions(database)
    .catch((error) => console.error('Could not delete expired sessions', error));
  cleanUp();
  setInterval(cleanUp, 60 * 60 * 1000).unref();
}

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  const timeout = setTimeout(() => process.exit(1), 10_000);
  timeout.unref();
  server.close(async () => {
    try {
      await database.close();
    } catch (error) {
      console.error('Could not close database pool', error);
      process.exitCode = 1;
    } finally {
      clearTimeout(timeout);
    }
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
