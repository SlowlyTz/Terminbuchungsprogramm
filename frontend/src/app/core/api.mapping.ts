import { AdminUser, AuditEntry, Booking, Invitation, Invitee, Role, User } from './models';

/** A model as it travels over HTTP: dates are ISO strings. */
type Dto<T> = { [K in keyof T]: T[K] extends Date ? string : T[K] extends Date | null ? string | null : T[K] };

export interface UserDto {
  id: number;
  name: string;
  firstName: string;
  lastName: string;
  email: string;
  department: string;
  role: Role;
}
export type BookingDto = Dto<Booking>;
export type InvitationDto = Dto<Invitation>;
export type AdminUserDto = Dto<AdminUser>;
export type AuditEntryDto = Dto<AuditEntry>;

/** Body of POST and PUT /bookings. */
export interface BookingInput {
  roomId: number;
  start: Date;
  end: Date;
  title: string;
  invitees: Invitee[];
  online: boolean;
  onlineInvitees: Invitee[];
}

export function toUser(dto: UserDto): User {
  return {
    id: dto.id,
    name: dto.name,
    firstName: dto.firstName,
    department: dto.department ?? '',
    isAdmin: dto.role === 'admin',
  };
}

export function toBooking(dto: BookingDto): Booking {
  return { ...dto, start: new Date(dto.start), end: new Date(dto.end) };
}

export function toInvitation(dto: InvitationDto): Invitation {
  return { ...dto, start: new Date(dto.start), end: new Date(dto.end), createdAt: new Date(dto.createdAt) };
}

export function toAdminUser(dto: AdminUserDto): AdminUser {
  return { ...dto, department: dto.department ?? '', lastLogin: dto.lastLogin ? new Date(dto.lastLogin) : null };
}

export function toAuditEntry(dto: AuditEntryDto): AuditEntry {
  return { ...dto, userName: dto.userName ?? '', details: dto.details ?? '', at: new Date(dto.at) };
}

export function toBookingBody(input: BookingInput): object {
  return {
    roomId: input.roomId,
    start: input.start.toISOString(),
    end: input.end.toISOString(),
    title: input.title.trim(),
    inviteeIds: input.invitees.map((i) => i.id),
    online: input.online,
    onlineInviteeIds: input.online ? input.onlineInvitees.map((i) => i.id) : [],
  };
}
