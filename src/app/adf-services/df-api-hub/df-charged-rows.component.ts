import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { DatePipe, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnInit,
  Output,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { TranslocoPipe } from '@ngneat/transloco';
import { finalize } from 'rxjs';
import { URLS } from 'src/app/shared/constants/urls';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { silent, toastOff } from 'src/app/shared/utilities/http-contexts';

/** Whether rows of an API are shown that cost money each time. */
export interface ChargedRows {
  serviceId: number;
  charged: boolean;
  showRows: boolean;
  /** Who switched it last; null: nobody ever did. */
  by: string | null;
  at: string | null;
}

/** Nothing that could cost money goes on by itself. */
export const UNKNOWN: ChargedRows = {
  serviceId: 0,
  charged: true,
  showRows: false,
  by: null,
  at: null,
};

export const hasSwitch = ({
  environment,
}: Pick<DfSystemConfigDataService, 'environment'>): boolean =>
  !!environment?.platform?.rules?.chargedRows;

/**
 * Rows of a database that costs money per use stay hidden from people who
 * fetch a key, until an administrator switches them on and says that the cost
 * is known. Nothing here where the server has no such switch or the API costs
 * nothing.
 */
@Component({
  selector: 'df-charged-rows',
  standalone: true,
  imports: [DatePipe, NgIf, MatButtonModule, MatCheckboxModule, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section
      *ngIf="state() as now"
      [class.df-section]="titled"
      data-testid="charged-rows">
      <h2 *ngIf="titled">{{ 'charged.title' | transloco }}</h2>
      <p>
        {{
          (now.showRows ? 'charged.on' : 'charged.off')
            | transloco: { api: label }
        }}
        <span *ngIf="now.by" class="who">{{
          'charged.by'
            | transloco: { by: now.by, at: now.at | date: 'MMM d, y' }
        }}</span>
      </p>
      <mat-checkbox
        *ngIf="!now.showRows"
        data-testid="charged-known"
        [checked]="known()"
        (change)="known.set($event.checked)"
        >{{ 'charged.known' | transloco }}</mat-checkbox
      >
      <button
        mat-stroked-button
        type="button"
        data-testid="charged-switch"
        [attr.aria-disabled]="busy() || (!now.showRows && !known()) || null"
        (click)="set(!now.showRows)">
        {{ (now.showRows ? 'charged.hide' : 'charged.show') | transloco }}
      </button>
      <p *ngIf="wrong() as text" class="wrong" role="alert">
        {{ text | transloco }}
      </p>
    </section>
  `,
  styles: [
    `
      section {
        display: flex;
        flex-direction: column;
        gap: var(--df-gap-item);
        align-items: flex-start;
      }
      p {
        max-width: var(--df-measure);
        margin: 0;
      }
      .who {
        color: var(--df-text-2);
      }
      .wrong {
        color: var(--df-danger);
      }
    `,
  ],
})
export class DfChargedRowsComponent implements OnInit {
  private http = inject(HttpClient);
  private config = inject(DfSystemConfigDataService);

  @Input({ required: true }) serviceId!: number;
  @Input() label = '';
  /** A part of a page, or a line in a form. */
  @Input() titled = true;
  /** Now, and after each change. Null: its rows cost nothing, or this server
   *  or this person has no such switch. */
  @Output() is = new EventEmitter<ChargedRows | null>();

  readonly state = signal<ChargedRows | null>(null);
  readonly known = signal(false);
  readonly busy = signal(false);
  readonly wrong = signal('');

  private get url(): string {
    return `${URLS.SYSTEM}/charged_rows/${this.serviceId}`;
  }

  ngOnInit(): void {
    if (!hasSwitch(this.config)) return;
    this.http.get<ChargedRows>(this.url, { context: silent() }).subscribe({
      next: state => (state.charged ? this.put(state) : this.is.emit(null)),
      error: (error: unknown) => {
        const refused =
          error instanceof HttpErrorResponse &&
          [403, 404].includes(error.status);
        // Not known: nothing that could cost money goes on by itself.
        this.is.emit(refused ? null : UNKNOWN);
      },
    });
  }

  set(showRows: boolean): void {
    if (this.busy() || (showRows && !this.known())) return;
    this.busy.set(true);
    this.wrong.set('');
    this.http
      .patch<ChargedRows>(
        this.url,
        { showRows, ...(showRows && { acknowledgedCost: true }) },
        { context: toastOff() }
      )
      .pipe(finalize(() => this.busy.set(false)))
      .subscribe({
        next: state => {
          // Switching it on again asks again.
          this.known.set(false);
          this.put(state);
        },
        error: error => this.wrong.set(normalizeError(error).message),
      });
  }

  private put(state: ChargedRows): void {
    this.state.set(state);
    this.is.emit(state);
  }
}
