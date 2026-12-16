import { Component, output, signal } from '@angular/core';

import { Booking } from '../../core/models';
import { BookingCancel } from '../booking-cancel/booking-cancel';
import { BookingDetail } from '../booking-detail/booking-detail';
import { BookingEdit } from '../booking-edit/booking-edit';

/** Details, editing and cancelling of an existing booking; pages only say which one. */
@Component({
  selector: 'app-booking-dialogs',
  imports: [BookingCancel, BookingDetail, BookingEdit],
  template: `
    <app-booking-detail [booking]="shown()" (close)="shown.set(null)" (edit)="edit($event)" (cancel)="cancel($event)" />
    <app-booking-edit [booking]="editing()" (close)="editing.set(null)" (saved)="onSaved($event)" />
    <app-booking-cancel [booking]="cancelling()" (close)="cancelling.set(null)" />
  `,
})
export class BookingDialogs {
  readonly saved = output<Booking>();

  readonly shown = signal<Booking | null>(null);
  readonly editing = signal<Booking | null>(null);
  readonly cancelling = signal<Booking | null>(null);

  show(b: Booking): void {
    this.shown.set(b);
  }

  edit(b: Booking): void {
    this.shown.set(null);
    this.editing.set(b);
  }

  cancel(b: Booking): void {
    this.shown.set(null);
    this.cancelling.set(b);
  }

  onSaved(b: Booking): void {
    this.editing.set(null);
    this.saved.emit(b);
  }
}
