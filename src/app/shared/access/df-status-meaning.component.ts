import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Input,
  computed,
  inject,
  signal,
} from '@angular/core';
import { TranslocoPipe } from '@ngneat/transloco';
import { Sent, meaningOf } from './answers';
import { DfCodesLinkComponent } from './df-codes-link.component';
import { DfStatusCodesService } from './df-status-codes.service';

/** "401: the key is good, the role does not allow it.", beside the number, with
 *  the way to other numbers for whoever may choose them. */
@Component({
  selector: 'df-status-meaning',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, TranslocoPipe, DfCodesLinkComponent],
  template: `
    <ng-container *ngIf="says() as why"
      ><span data-testid="status-meaning"
        >{{ code() }}: {{ 'giveAccess.codes.says.' + why | transloco }}</span
      >
      &ngsp;<ng-container *ngIf="differs && codes.active() === 'classic'">{{
        'giveAccess.codes.differ' | transloco
      }}</ng-container>
      &ngsp;<df-codes-link *ngIf="link"></df-codes-link
    ></ng-container>
  `,
  styles: [
    `
      :host {
        color: var(--df-text-2);
      }
    `,
  ],
})
export class DfStatusMeaningComponent {
  @Input({ required: true }) set status(status: number) {
    this.code.set(status);
  }
  /** What the call was sent with. */
  @Input() set sent(sent: Sent) {
    this.with.set(sent);
  }
  /** Says as well what other APIs answer. */
  @Input() differs = false;
  /** Off where another line has the way to the setting already. */
  @Input() link = true;

  readonly codes = inject(DfStatusCodesService);
  readonly code = signal(0);
  private with = signal<Sent>('key');
  readonly says = computed(() =>
    meaningOf(this.code(), this.with(), this.codes.active())
  );
}
