import { invalidInput } from './errors.js';

const MAX_ID = 4294967295;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function body(req) {
  const value = req.body;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw invalidInput('Die Anfrage enthält keine gültigen Daten.');
  }
  return value;
}

export function positiveInteger(value, name, max) {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || Number(value) > max) {
    throw invalidInput(`${name} muss eine positive ganze Zahl bis ${max} sein.`);
  }
  return Number(value);
}

export function idParam(req) {
  return positiveInteger(req.params.id, 'id', MAX_ID);
}

export function integer(value, name, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw invalidInput(`${name} muss eine ganze Zahl von ${min} bis ${max} sein.`);
  }
  return value;
}

export function id(value, name) {
  return integer(value, name, 1, MAX_ID);
}

export function idList(value, name) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 500) {
    throw invalidInput(`${name} muss eine Liste mit höchstens 500 Einträgen sein.`);
  }
  return [...new Set(value.map((entry) => id(entry, name)))];
}

export function text(value, name, max, { optional = false } = {}) {
  if (optional && (value === undefined || value === null)) return '';
  if (typeof value !== 'string') throw invalidInput(`${name} fehlt.`);
  const trimmed = value.trim();
  if (!trimmed && !optional) throw invalidInput(`${name} darf nicht leer sein.`);
  if (trimmed.length > max) throw invalidInput(`${name} darf höchstens ${max} Zeichen lang sein.`);
  return trimmed;
}

export function boolean(value, name, fallback) {
  if (value === undefined && fallback !== undefined) return fallback;
  if (typeof value !== 'boolean') throw invalidInput(`${name} muss true oder false sein.`);
  return value;
}

export function oneOf(value, name, allowed) {
  if (!allowed.includes(value)) throw invalidInput(`${name} muss einer dieser Werte sein: ${allowed.join(', ')}.`);
  return value;
}

export function email(value) {
  const address = text(value, 'E-Mail-Adresse', 255).toLowerCase();
  if (!EMAIL.test(address)) throw invalidInput('Bitte geben Sie eine gültige E-Mail-Adresse ein.');
  return address;
}

export function isoDate(value, name) {
  const date = typeof value === 'string' && ISO_DATE.test(value) ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime()) || date.getUTCFullYear() < 2000 || date.getUTCFullYear() > 2100) {
    throw invalidInput(`${name} muss ein Zeitpunkt im Format 2026-12-16T08:00:00.000Z sein.`);
  }
  return date;
}

// bcrypt ignores everything after 72 bytes, so longer passwords are refused.
export function newPassword(value) {
  if (typeof value !== 'string' || value.length < 8) {
    throw invalidInput('Das neue Passwort muss mindestens 8 Zeichen lang sein.');
  }
  if (Buffer.byteLength(value) > 72) throw invalidInput('Das neue Passwort ist zu lang (höchstens 72 Zeichen).');
  return value;
}
