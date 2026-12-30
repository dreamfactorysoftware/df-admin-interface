import { NgIf } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import type { BackTo } from './df-page-name.service';

/** The one way back above a title: it names the page and brings its filters. */
@Component({
  selector: 'df-back',
  standalone: true,
  imports: [NgIf, RouterLink, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a
      *ngIf="to as back"
      class="back"
      [class.df-name]="!back.key"
      [attr.data-testid]="back.testId"
      [routerLink]="back.path"
      [queryParams]="back.query">
      <span aria-hidden="true">&larr;</span>
      {{ back.key ? (back.key | transloco) : back.label }}
    </a>
  `,
  styleUrls: ['./df-back.component.scss'],
})
export class DfBackComponent {
  @Input({ required: true }) to: BackTo | null = null;
}
