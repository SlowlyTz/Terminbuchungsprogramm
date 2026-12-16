import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { TagModule } from '@openng/optimus-ui/tag';

import { AuthService } from '../../core/auth.service';
import { DataService } from '../../core/data.service';
import { Booking, InvitationStatus } from '../../core/models';

const STATUS_META: Record<InvitationStatus, { label: string; icon: string; severity: 'success' | 'secondary' | 'warn' }> = {
  accepted: { label: 'zugesagt', icon: 'pi pi-check', severity: 'success' },
  declined: { label: 'abgesagt', icon: 'pi pi-times', severity: 'secondary' },
  open: { label: 'offen', icon: 'pi pi-clock', severity: 'warn' },
};

/** Everything about one booking as a list; used by the details and the confirmation after booking. */
@Component({
  selector: 'app-booking-facts',
  imports: [DatePipe, NgTemplateOutlet, TagModule],
  templateUrl: './booking-facts.html',
  styleUrl: './booking-facts.scss',
})
export class BookingFacts {
  private readonly data = inject(DataService);
  private readonly auth = inject(AuthService);

  readonly booking = input.required<Booking>();
  readonly personLabel = input('Gebucht von');

  readonly room = computed(() => this.data.roomById().get(this.booking().roomId) ?? null);
  readonly isOwn = computed(() => this.booking().userId === this.auth.user().id);

  readonly status = (s: InvitationStatus | undefined) => STATUS_META[s ?? 'open'];
}
