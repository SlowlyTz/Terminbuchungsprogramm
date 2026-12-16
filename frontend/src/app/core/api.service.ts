import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, firstValueFrom, timeout } from 'rxjs';

import { toApiError } from './api-error';
import {
  AdminUserDto,
  AuditEntryDto,
  BookingDto,
  BookingInput,
  InvitationDto,
  UserDto,
  toAdminUser,
  toAuditEntry,
  toBooking,
  toBookingBody,
  toInvitation,
  toUser,
} from './api.mapping';
import { AdminUser, AuditEntry, Booking, Invitation, InvitationStatus, Invitee, Room, User } from './models';

const BASE = '/api';
const TIMEOUT_MS = 20_000;

export interface AppConfig {
  demoMode: boolean;
  demoPassword?: string;
  demoAccounts?: { email: string; label: string }[];
}

export interface AdminOptions {
  departments: string[];
  equipment: string[];
  floors: string[];
}

export type UserInput = Pick<AdminUser, 'firstName' | 'lastName' | 'email' | 'department' | 'role'>;
export type RoomInput = Omit<Room, 'id'>;

/** The REST API, one method per endpoint. Failures are always thrown as ApiError. */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  // --- Session ---------------------------------------------------------------
  config(): Promise<AppConfig> {
    return this.get('/config');
  }

  async login(email: string, password: string, remember: boolean): Promise<User> {
    return toUser((await this.post<{ user: UserDto }>('/auth/login', { email, password, remember })).user);
  }

  logout(): Promise<void> {
    return this.post('/auth/logout', null);
  }

  async me(): Promise<User> {
    return toUser((await this.get<{ user: UserDto }>('/auth/me')).user);
  }

  changePassword(currentPassword: string, newPassword: string): Promise<void> {
    return this.post('/auth/password', { currentPassword, newPassword });
  }

  // --- Booking ---------------------------------------------------------------
  rooms(): Promise<Room[]> {
    return this.get('/rooms');
  }

  people(): Promise<Invitee[]> {
    return this.get('/people');
  }

  async bookings(from: Date, to: Date): Promise<Booking[]> {
    const params = { from: from.toISOString(), to: to.toISOString() };
    return (await this.get<BookingDto[]>('/bookings', params)).map(toBooking);
  }

  async createBooking(input: BookingInput): Promise<Booking> {
    return toBooking(await this.post('/bookings', toBookingBody(input)));
  }

  async updateBooking(id: number, input: BookingInput): Promise<Booking> {
    return toBooking(await this.put(`/bookings/${id}`, toBookingBody(input)));
  }

  cancelBooking(id: number): Promise<void> {
    return this.delete(`/bookings/${id}`);
  }

  async invitations(): Promise<Invitation[]> {
    return (await this.get<InvitationDto[]>('/invitations')).map(toInvitation);
  }

  async respond(id: number, status: InvitationStatus): Promise<Invitation> {
    return toInvitation(await this.put(`/invitations/${id}`, { status }));
  }

  // --- Administration --------------------------------------------------------
  adminOptions(): Promise<AdminOptions> {
    return this.get('/admin/options');
  }

  createRoom(room: RoomInput): Promise<Room> {
    return this.post('/admin/rooms', room);
  }

  updateRoom(id: number, room: RoomInput): Promise<Room> {
    return this.put(`/admin/rooms/${id}`, room);
  }

  deleteRoom(id: number): Promise<void> {
    return this.delete(`/admin/rooms/${id}`);
  }

  async users(): Promise<AdminUser[]> {
    return (await this.get<AdminUserDto[]>('/admin/users')).map(toAdminUser);
  }

  async createUser(user: UserInput): Promise<{ user: AdminUser; initialPassword: string }> {
    const res = await this.post<{ user: AdminUserDto; initialPassword: string }>('/admin/users', user);
    return { user: toAdminUser(res.user), initialPassword: res.initialPassword };
  }

  async updateUser(id: number, user: UserInput): Promise<AdminUser> {
    return toAdminUser(await this.put(`/admin/users/${id}`, user));
  }

  async setActive(id: number, active: boolean): Promise<AdminUser> {
    return toAdminUser(await this.put(`/admin/users/${id}/active`, { active }));
  }

  async resetPassword(id: number): Promise<string> {
    return (await this.post<{ initialPassword: string }>(`/admin/users/${id}/password`, null)).initialPassword;
  }

  async audit(): Promise<AuditEntry[]> {
    return (await this.get<AuditEntryDto[]>('/admin/audit')).map(toAuditEntry);
  }

  // --- HTTP --------------------------------------------------------------------
  private get<T>(path: string, params?: Record<string, string>): Promise<T> {
    return this.send(this.http.get<T>(BASE + path, { params }));
  }

  private post<T>(path: string, body: object | null): Promise<T> {
    return this.send(this.http.post<T>(BASE + path, body));
  }

  private put<T>(path: string, body: object): Promise<T> {
    return this.send(this.http.put<T>(BASE + path, body));
  }

  private delete(path: string): Promise<void> {
    return this.send(this.http.delete<void>(BASE + path));
  }

  private async send<T>(request: Observable<T>): Promise<T> {
    try {
      return await firstValueFrom(request.pipe(timeout(TIMEOUT_MS)));
    } catch (e) {
      throw toApiError(e);
    }
  }
}
