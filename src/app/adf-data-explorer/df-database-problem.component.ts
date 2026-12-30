import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  Input,
  OnChanges,
  inject,
} from '@angular/core';
import { NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { TranslocoModule } from '@ngneat/transloco';
import { Subscription, catchError, map, of } from 'rxjs';
import {
  ConnectionProblem,
  connectionProblem,
  saidBy,
} from 'src/app/adf-services/df-service-details/connection-problem';
import { DfCallLogComponent } from 'src/app/shared/calls/df-call-log.component';
import { URLS } from 'src/app/shared/constants/urls';
import { NOT_ASKED } from 'src/app/shared/interceptors/paid-reads.interceptor';
import { AppError } from 'src/app/shared/utilities/app-error';
import { silent } from 'src/app/shared/utilities/http-contexts';

interface Connection {
  id: number;
  config?: Record<string, unknown>;
}

/** Why a database does not answer, and the way to the page to put it right. */
@Component({
  selector: 'df-database-problem',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgIf,
    DfCallLogComponent,
    MatButtonModule,
    RouterLink,
    TranslocoModule,
  ],
  template: `
    <ng-container *transloco="let t; scope: 'dataExplorer'">
      <ng-container *transloco="let s; scope: 'services'">
        <p *ngIf="problem as known; else other" data-testid="database-problem">
          {{ s('services.connect.problem.' + known.id) }}
        </p>
        <ng-template #other>
          <p *ngIf="message">{{ error.message | transloco }}</p>
          <p *ngIf="said as text" data-testid="database-said">
            {{ s('services.connect.said') }} <code>{{ text }}</code>
          </p>
          <df-call-log
            *ngIf="error.trace as number"
            [number]="number"
            [said]="said"></df-call-log>
        </ng-template>
        <a
          *ngIf="!notAsked && connection as c"
          mat-stroked-button
          data-testid="fix-connection"
          [routerLink]="['/api-connections/api-types/database', c.id]"
          >{{ t('dataExplorer.fixConnection') }}</a
        >
      </ng-container>
    </ng-container>
  `,
  styles: [
    `
      p {
        margin: 0;
        padding: var(--df-gap-control) 0;
        overflow-wrap: anywhere;
      }
    `,
  ],
})
export class DfDatabaseProblemComponent implements OnChanges {
  @Input({ required: true }) error!: AppError;
  @Input({ required: true }) service = '';
  /** What the server said, when the cause is not a known one. Off where the
   *  page shows it already. */
  @Input() message = true;

  /** Nothing is wrong with the connection: nobody has said yes to the cost. */
  get notAsked(): boolean {
    return this.error.code === NOT_ASKED;
  }

  /** The first line of the server's own words, where the page has no better
   *  sentence and does not show it already. */
  get said(): string {
    const said = saidBy(this.error);
    return this.message &&
      this.error.kind === 'server' &&
      said !== this.error.message
      ? said
      : '';
  }

  problem: ConnectionProblem | null = null;
  connection: Connection | null = null;

  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private request?: Subscription;

  ngOnChanges(): void {
    this.problem = connectionProblem(this.error, {});
    this.connection = null;
    this.request?.unsubscribe();
    this.request = this.http
      .get<{ resource?: Connection[] }>(URLS.SYSTEM_SERVICE, {
        params: { filter: `name="${this.service}"`, fields: '*' },
        context: silent(),
      })
      .pipe(
        map(res => res.resource?.[0] ?? null),
        catchError(() => of(null))
      )
      .subscribe(connection => {
        this.connection = connection;
        this.problem = connectionProblem(this.error, connection?.config ?? {});
        this.cdr.markForCheck();
      });
  }
}
