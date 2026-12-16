export interface User {
  id: number;
  name: string;
  firstName: string;
  department: string;
  isAdmin: boolean;
}

export interface Room {
  id: number;
  name: string;
  capacity: number;
  floor: string;
  equipment: string[];
}

export interface Booking {
  id: number;
  roomId: number;
  userId: number;
  userName: string;
  title: string;
  start: Date;
  end: Date;
  /** People attending in the room; limited by the room's capacity. */
  invitees: Invitee[];
  /** Also held as a video conference. */
  online: boolean;
  /** People joining by video; they do not take a seat. */
  onlineInvitees: Invitee[];
}

export interface BookingDraft {
  roomId: number;
  /** Null while the date field is empty or holds no bookable day. */
  date: Date | null;
  startTime: string; // "HH:mm"
  endTime: string;
  title: string;
  invitees: Invitee[];
  online: boolean;
  onlineInvitees: Invitee[];
}

export type Role = 'nutzer' | 'admin';

export interface AdminUser {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  department: string;
  role: Role;
  active: boolean;
  lastLogin: Date | null;
}

export type AuditAction =
  | 'login'
  | 'logout'
  | 'booking_created'
  | 'booking_changed'
  | 'booking_cancelled'
  | 'user_created'
  | 'user_changed'
  | 'role_changed'
  | 'user_locked'
  | 'password_reset'
  | 'room_created'
  | 'room_changed'
  | 'room_deleted';

export interface AuditEntry {
  id: number;
  at: Date;
  userName: string;
  action: AuditAction;
  details: string;
}

export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  login: 'Anmeldung',
  logout: 'Abmeldung',
  booking_created: 'Buchung angelegt',
  booking_changed: 'Buchung geändert',
  booking_cancelled: 'Buchung storniert',
  user_created: 'Benutzer angelegt',
  user_changed: 'Benutzer geändert',
  role_changed: 'Rolle geändert',
  user_locked: 'Konto gesperrt/entsperrt',
  password_reset: 'Passwort geändert',
  room_created: 'Raum angelegt',
  room_changed: 'Raum geändert',
  room_deleted: 'Raum gelöscht',
};

export const ROLE_LABELS: Record<Role, string> = {
  nutzer: 'Nutzer',
  admin: 'Admin',
};

export interface Invitee {
  id: number;
  name: string;
  department: string;
  /** Reply of the invited person; undefined counts as still open. */
  status?: InvitationStatus;
}

export type InvitationStatus = 'open' | 'accepted' | 'declined';

export interface Invitation {
  id: number;
  fromName: string;
  title: string;
  roomId: number;
  start: Date;
  end: Date;
  createdAt: Date;
  status: InvitationStatus;
}
