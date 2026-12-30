import { Component, Inject, Optional } from '@angular/core';
import { A11yModule } from '@angular/cdk/a11y';
import { NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@ngneat/transloco';
import { Router } from '@angular/router';
import { ROUTES } from '../../types/routes';
import { PopupOverlayService } from './popup-overlay.service';
import { POPUP_CONFIG, PopupConfig } from './popup-config';

@Component({
  selector: 'df-popup',
  templateUrl: './df-popup.component.html',
  standalone: true,
  styleUrls: ['./df-popup.component.scss'],
  imports: [A11yModule, NgIf, MatButtonModule, TranslocoPipe],
})
export class PopupComponent {
  constructor(
    private router: Router,
    private popupOverlay: PopupOverlayService,
    @Optional() @Inject(POPUP_CONFIG) public config: PopupConfig
  ) {}

  get message() {
    return (
      this.config?.message ||
      'Yours has fewer than 16 characters. It still works, but a longer one is harder to guess.'
    );
  }
  get showRemindMeLater() {
    return this.config?.showRemindMeLater !== false;
  }

  closePopup(shouldRedirect = false) {
    this.popupOverlay.close();
    if (shouldRedirect) {
      // Change it while signed in. Logging out to the reset-code page left
      // people who have no emailed code (or no mail at all) locked out.
      this.router.navigate([ROUTES.PROFILE], {
        queryParams: { tab: 'password' },
      });
    }
  }
}
