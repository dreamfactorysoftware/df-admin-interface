import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Input,
  OnChanges,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfAlertChannelsService } from 'src/app/adf-alerts/df-alert-channels.service';
import { ROUTES } from 'src/app/shared/types/routes';

/** Says that the alerts go out through this mail service, so that whoever
 *  changes it knows what depends on it. */
@Component({
  selector: 'df-mail-service-note',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, RouterLink, TranslocoPipe],
  template: `
    <p *ngIf="sends()" data-testid="mail-service-alerts">
      {{ 'services.mail.alerts' | transloco }}
      <a class="df-link" [routerLink]="alerts">{{
        'services.mail.open' | transloco
      }}</a>
    </p>
  `,
  styles: [
    `
      p {
        margin: 0 0 var(--df-gap-block);
        color: var(--df-text-2);
      }
    `,
  ],
})
export class DfMailServiceNoteComponent implements OnChanges {
  @Input({ required: true }) serviceId!: number;

  private channels = inject(DfAlertChannelsService);
  private destroyRef = inject(DestroyRef);
  readonly alerts = `/${ROUTES.ALERTS}`;
  readonly sends = signal(false);

  ngOnChanges(): void {
    const { serviceId } = this;
    this.sends.set(false);
    this.channels
      .forKeys()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(found => {
        if (serviceId !== this.serviceId) return;
        this.sends.set(
          found?.mail?.service_id === serviceId &&
            found.channels.some(({ type }) => type === 'email')
        );
      });
  }
}
