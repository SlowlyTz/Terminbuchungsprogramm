import { DatePipe } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { ButtonModule } from '@openng/optimus-ui/button';
import { TableModule } from '@openng/optimus-ui/table';
import { TagModule } from '@openng/optimus-ui/tag';

import { AuthService } from '../../core/auth.service';
import { Clock } from '../../core/clock.service';
import { DataService } from '../../core/data.service';
import { Booking } from '../../core/models';
import { BookingDialogs } from '../../shared/booking-dialogs/booking-dialogs';
import { EmptyState } from '../../shared/empty-state/empty-state';

@Component({
  selector: 'app-my-bookings',
  imports: [DatePipe, ButtonModule, TableModule, TagModule, BookingDialogs, EmptyState],
  templateUrl: './my-bookings.html',
  styleUrl: './my-bookings.scss',
})
export class MyBookings {
  private readonly auth = inject(AuthService);
  private readonly data = inject(DataService);
  private readonly router = inject(Router);
  private readonly now = inject(Clock).now;

  readonly bookings = computed(() => this.data.bookingsForUser(this.auth.user().id, this.now()));
  readonly roomName = (id: number) => this.data.roomName(id);
  readonly isPast = (b: Booking) => b.end <= this.now();

  book(): void {
    this.router.navigate(['/kalender']);
  }
}
