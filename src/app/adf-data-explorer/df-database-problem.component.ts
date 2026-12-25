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
} from 'src/app/adf-services/df-service-details/connection-problem';
import { URLS } from 'src/app/shared/constants/urls';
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
  imports: [NgIf, MatButtonModule, RouterLink, TranslocoModule],
  template: `
    <ng-container *transloco="let t; scope: 'dataExplorer'">
      <ng-container *transloco="let s; scope: 'services'">
        <p *ngIf="problem as known; else other" data-testid="database-problem">
          {{ s('services.connect.problem.' + known.id) }}
        </p>
        <ng-template #other>
          <p *ngIf="message">{{ error.message | transloco }}</p>
        </ng-template>
        <a
          *ngIf="connection as c"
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
        padding: var(--df-space-2) 0;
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
