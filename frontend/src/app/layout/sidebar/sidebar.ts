import { Component, computed, inject, input, output, signal } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { MenuItem } from '@openng/optimus-ui/api';
import { AvatarModule } from '@openng/optimus-ui/avatar';
import { ButtonModule } from '@openng/optimus-ui/button';
import { MenuModule } from '@openng/optimus-ui/menu';

import { toApiError } from '../../core/api-error';
import { AuthService } from '../../core/auth.service';
import { NotificationService } from '../../core/notification.service';
import { Notify } from '../../core/notify.service';
import { ThemeService } from '../../core/theme.service';

interface NavItem {
  label: string;
  icon: string;
  link: string;
  exact?: boolean;
}

@Component({
  selector: 'app-sidebar',
  imports: [RouterLink, RouterLinkActive, AvatarModule, ButtonModule, MenuModule],
  templateUrl: './sidebar.html',
  styleUrl: './sidebar.scss',
})
export class Sidebar {
  private readonly auth = inject(AuthService);
  private readonly notify = inject(Notify);
  readonly theme = inject(ThemeService);
  readonly notifications = inject(NotificationService);

  readonly showClose = input(false);
  readonly close = output<void>();

  readonly user = this.auth.user;
  readonly roleText = this.auth.roleText;
  readonly initials = this.auth.initials;

  /** Drives the icon animation; toggled on every theme switch. */
  readonly themeSpin = signal(false);

  readonly nav: NavItem[] = [
    { label: 'Start', icon: 'pi pi-home', link: '/', exact: true },
    { label: 'Kalender', icon: 'pi pi-calendar-plus', link: '/kalender' },
    { label: 'Meine Buchungen', icon: 'pi pi-list', link: '/meine-buchungen' },
    { label: 'Benachrichtigungen', icon: 'pi pi-bell', link: '/benachrichtigungen' },
  ];

  // Opens upward automatically: the trigger sits at the bottom of the viewport.
  readonly profileMenu = computed<MenuItem[]>(() => [
    { label: 'Einstellungen', icon: 'pi pi-cog', routerLink: '/einstellungen' },
    { label: 'Verwaltung', icon: 'pi pi-shield', routerLink: '/verwaltung', visible: this.auth.isAdmin() },
    { separator: true },
    {
      id: 'theme',
      label: this.theme.dark() ? 'Heller Modus' : 'Dunkler Modus',
      icon: this.theme.dark() ? 'pi pi-sun' : 'pi pi-moon',
      command: () => this.toggleTheme(),
    },
    { separator: true },
    { label: 'Abmelden', icon: 'pi pi-sign-out', command: () => this.logout() },
  ]);

  /** Called from the custom item template; keeps the menu open by swallowing the menu's own click handling. */
  onThemeClick(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.toggleTheme();
  }

  /** Signing out is harmless and quickly undone, so it needs no confirmation. */
  async logout(): Promise<void> {
    try {
      await this.auth.logout();
    } catch (e) {
      this.notify.error(`Sie sind noch angemeldet. ${toApiError(e).message}`, 'Abmelden nicht möglich');
    }
  }

  toggleTheme(): void {
    this.themeSpin.set(true);
    this.theme.toggle();
    setTimeout(() => this.themeSpin.set(false), 500);
  }
}
