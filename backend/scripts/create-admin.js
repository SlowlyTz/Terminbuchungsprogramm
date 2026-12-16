import '../env.js';
import { createDatabase } from '../database.js';
import { hashPassword, initialPassword } from '../passwords.js';

// Creates the first administrator of a real installation, or restores admin access to an
// existing account (admin role, unlocked, new start password). Without demo data there is
// otherwise no way to sign in.
const [rawEmail, firstName, lastName] = process.argv.slice(2).map((value) => value?.trim());
// Login compares lower-case addresses.
const email = rawEmail?.toLowerCase();
if (!email?.includes('@') || (!firstName !== !lastName)) {
  console.error('Aufruf: npm run create-admin -- <e-mail> [<vorname> <nachname>]');
  console.error('Vor- und Nachname sind nur für ein neues Konto nötig.');
  process.exit(1);
}

const database = createDatabase();
try {
  const password = initialPassword();
  const hash = await hashPassword(password);
  const created = await database.transaction(async (tx) => {
    const [role] = await tx.execute("SELECT role_id FROM roles WHERE name = 'Admin'");
    if (!role) throw new Error('Die Rolle "Admin" fehlt; db/021_seed_roles.sql laden.');
    const [user] = await tx.execute('SELECT user_id FROM users WHERE email = ? FOR UPDATE', [email]);
    if (user) {
      await tx.execute(`UPDATE users SET role_id = ?, password_hash = ?, is_active = 1,
        failed_login_count = 0, locked_until = NULL WHERE user_id = ?`, [role.role_id, hash, user.user_id]);
      return false;
    }
    if (!firstName) throw new Error(`Kein Konto mit ${email}; für ein neues Konto Vor- und Nachname angeben.`);
    await tx.execute(
      'INSERT INTO users (role_id, email, password_hash, first_name, last_name) VALUES (?, ?, ?, ?, ?)',
      [role.role_id, email, hash, firstName, lastName]);
    return true;
  });
  console.log(`${created ? 'Admin-Konto angelegt' : 'Konto zum Admin gemacht und entsperrt'}: ${email}`);
  console.log(`Startpasswort: ${password}`);
  console.log('Nach der ersten Anmeldung unter Einstellungen ein eigenes Passwort setzen.');
} catch (error) {
  console.error('Fehlgeschlagen:', error.message, error.cause?.message ?? '');
  process.exitCode = 1;
} finally {
  await database.close();
}
