import { createHash, randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';

const COST = 12;
// Without characters that are easily confused when read out or typed (0/O, 1/l/I).
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
// Compared when the account does not exist, so both cases take equally long.
const DUMMY_HASH = '$2b$12$boBZ17X9U.FFlcVZhYXJW.9T19Wri4jqa3.Q5ygM5c.yPsmp5thp.';

export function hashPassword(password) {
  return bcrypt.hash(password, COST);
}

export async function verifyPassword(password, hash) {
  const matches = await bcrypt.compare(password, hash ?? DUMMY_HASH);
  return matches && hash !== undefined;
}

/** For example "k7mp-x2ra-9tnc". */
export function initialPassword() {
  const group = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  return [group(), group(), group()].join('-');
}

/** Stored in the session; a changed password makes every older session worthless. */
export function passwordMark(hash) {
  return createHash('sha256').update(hash).digest('hex').slice(0, 16);
}
