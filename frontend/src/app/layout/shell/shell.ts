import { Component, DestroyRef, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { ButtonModule } from '@openng/optimus-ui/button';
import { DrawerModule } from '@openng/optimus-ui/drawer';
import { filter } from 'rxjs';

import { BootService } from '../../core/boot.service';
import { SyncService } from '../../core/sync.service';
import { AppSkeleton } from '../../shared/app-skeleton/app-skeleton';
import { Sidebar } from '../sidebar/sidebar';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, AppSkeleton, Sidebar, ButtonModule, DrawerModule],
  templateUrl: './shell.html',
  styleUrl: './shell.scss',
})
export class Shell {
  private readonly router = inject(Router);
  readonly boot = inject(BootService);
  readonly sync = inject(SyncService);

  readonly drawerOpen = signal(false);

  constructor() {
    // The shell is mounted once per session, so the initial load runs once.
    void this.boot.start();
    this.sync.start();

    // Close the mobile drawer after every navigation.
    const navigation = this.router.events
      .pipe(filter((e) => e instanceof NavigationEnd))
      .subscribe(() => this.drawerOpen.set(false));

    inject(DestroyRef).onDestroy(() => {
      this.sync.stop();
      navigation.unsubscribe();
    });
  }
}
