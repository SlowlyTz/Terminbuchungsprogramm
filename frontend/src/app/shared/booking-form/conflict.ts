import { ApiError } from '../../core/api-error';

/** Another booking in the way; from the loaded data or from the server's ROOM_CONFLICT. */
export interface ConflictInfo {
  title: string;
  start: Date;
  end: Date;
  userName: string;
}

/** The booking named by ROOM_CONFLICT, or null for any other error. */
export function conflictFrom(error: ApiError): ConflictInfo | null {
  const c = error.extra['conflict'] as { title: string; start: string; end: string; userName: string } | undefined;
  if (error.code !== 'ROOM_CONFLICT' || !c) return null;
  return { title: c.title, userName: c.userName, start: new Date(c.start), end: new Date(c.end) };
}
