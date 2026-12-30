import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Input,
  computed,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { DfSetupService } from 'src/app/shared/setup/df-setup.service';
import { newsTime } from '../news-time';
import { DfApiHealthService } from './df-api-health.service';

/**
 * On the page of an API that did not answer: what Home says of it, since when,
 * and another try. Nothing while it answers or was not called. The way to the
 * setting is the content, as only the page knows it.
 */
@Component({
  selector: 'df-api-problem',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, MatButtonModule, TranslocoPipe],
  template: `
    <div role="status">
      <div *ngIf="problem() as p" class="problem" data-testid="api-problem">
        <p>
          <span class="port" aria-hidden="true" data-st="open"
            ><i class="lk"></i><i class="ac"></i
          ></span>
          {{ p.error }}
          <ng-container *ngIf="p.since as when">{{
            'home.health.since' | transloco: { when }
          }}</ng-container>
          <span *ngIf="!p.time; else checked" class="quiet">{{
            'home.health.running' | transloco
          }}</span>
          <ng-template #checked>
            <span *ngIf="p.time !== p.since" class="quiet">{{
              'home.health.at' | transloco: { time: p.time }
            }}</span>
          </ng-template>
        </p>
        <details *ngIf="p.detail as said">
          <summary>{{ 'errors.details' | transloco }}</summary>
          {{ said }}
        </details>
        <span class="do">
          <button
            mat-button
            type="button"
            data-testid="api-problem-again"
            [attr.aria-disabled]="!p.time || null"
            (click)="again()">
            {{ 'home.health.again' | transloco }}
          </button>
          <ng-content></ng-content>
        </span>
      </div>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .problem {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--df-gap-control) var(--df-gap-item);
      }
      p {
        flex: 0 1 auto;
        margin: 0;
        overflow-wrap: anywhere;
      }
      .port {
        margin-right: var(--df-gap-control);
      }
      .quiet {
        margin-left: var(--df-gap-control);
        color: var(--df-text-2);
      }
      details {
        order: 1;
        flex: 1 0 100%;
        color: var(--df-text-2);
        overflow-wrap: anywhere;
      }
      summary {
        cursor: pointer;
      }
      .do {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--df-gap-control) var(--df-gap-item);
      }
    `,
  ],
})
export class DfApiProblemComponent {
  private health = inject(DfApiHealthService);
  private setup = inject(DfSetupService);
  private transloco = inject(TranslocoService);
  private locale = this.transloco.getActiveLang();
  private readonly id = signal<number | null>(null);

  @Input({ required: true }) set apiId(id: number) {
    this.id.set(id);
  }

  readonly problem = computed(() => {
    const id = this.id();
    const found = id === null ? null : this.health.of(id);
    const api = this.setup.state()?.rows.find(row => row.id === id);
    const since = api && this.health.failingSince()[api.name];
    return found?.error
      ? {
          error: this.transloco
            .translate<string>(found.error)
            .replace(/([^.!?])$/, '$1.'),
          detail: found.detail,
          since: since ? newsTime(since, new Date(), this.locale) : '',
          time: found.at ? newsTime(found.at, new Date(), this.locale) : '',
        }
      : null;
  });

  again(): void {
    const api = this.setup.state()?.rows.find(({ id }) => id === this.id());
    if (api) this.health.again(api);
  }
}
