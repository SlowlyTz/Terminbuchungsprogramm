import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ButtonModule } from '@openng/optimus-ui/button';

import { ThemeService } from '../../core/theme.service';

/** There is no reset by e-mail: administrators assign a new password in the user administration. */
@Component({
  selector: 'app-password-reset',
  imports: [RouterLink, ButtonModule],
  templateUrl: './password-reset.html',
  styleUrl: './password-reset.scss',
})
export class PasswordReset {
  readonly theme = inject(ThemeService);
}
