import { AsyncPipe, NgIf } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfErrorService } from '../services/df-error.service';
import { DfBackComponent } from './df-back.component';
import { DfPageNameService } from './df-page-name.service';

/** One way back and the headline, for every page that has none of its own. The
 *  shell puts it on top of the page. */
@Component({
  selector: 'df-page-head',
  standalone: true,
  imports: [AsyncPipe, NgIf, TranslocoPipe, DfBackComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header *ngIf="(error$ | async) === false && page.head() as head">
      <df-back *ngIf="head.back as back" [to]="back"></df-back>
      <h1
        class="page-header df-title"
        [class.df-name]="!head.key"
        tabindex="-1">
        {{ head.key ? (head.key | transloco) : head.label }}
      </h1>
    </header>
  `,
  styleUrls: ['./df-page-head.component.scss'],
})
export class DfPageHeadComponent {
  readonly page = inject(DfPageNameService);
  readonly error$ = inject(DfErrorService).hasError$;
}
