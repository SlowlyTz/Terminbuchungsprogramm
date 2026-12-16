import { Component, computed, inject, input, output } from '@angular/core';
import { ButtonModule } from '@openng/optimus-ui/button';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { MessageModule } from '@openng/optimus-ui/message';
import { TagModule } from '@openng/optimus-ui/tag';

import { AuthService } from '../../core/auth.service';
import { Clock } from '../../core/clock.service';
import { DataService } from '../../core/data.service';
import { Booking } from '../../core/models';
import { BookingFacts } from '../booking-facts/booking-facts';

/** Read-only view of a booking. Organisers and administrators can go on to edit or cancel it. */
@Component({
  selector: 'app-booking-detail',
  imports: [ButtonModule, DialogModule, MessageModule, TagModule, BookingFacts],
  templateUrl: './booking-detail.html',
  styleUrl: './booking-detail.scss',
})
export class BookingDetail {
  private readonly auth = inject(AuthService);
  private readonly data = inject(DataService);
  private readonly clock = inject(Clock);

  readonly booking = input<Booking | null>(null);

  readonly close = output<void>();
  readonly edit = output<Booking>();
  readonly cancel = output<Booking>();

  readonly open = computed(() => this.booking() !== null);
  private readonly live = computed(() => this.data.bookingById().get(this.booking()?.id ?? 0));
  /** Follows changes by others while the dialog is open. */
  readonly current = computed(() => this.live() ?? this.booking());
  readonly gone = computed(() => this.open() && !this.live());

  readonly isOwn = computed(() => this.booking()?.userId === this.auth.user().id);
  readonly isPast = computed(() => {
    const b = this.current();
    return !!b && b.end <= this.clock.now();
  });
  readonly canAct = computed(() => (this.isOwn() || this.auth.isAdmin()) && !this.isPast() && !this.gone());

  onVisibleChange(visible: boolean): void {
    if (!visible) this.close.emit();
  }
}
