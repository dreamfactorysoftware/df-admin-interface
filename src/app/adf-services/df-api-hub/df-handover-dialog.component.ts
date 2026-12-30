import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import {
  Observable,
  Subject,
  catchError,
  map,
  of,
  startWith,
  switchMap,
} from 'rxjs';
import {
  canCall,
  readersFirst,
  writes,
} from 'src/app/shared/access/access-rule';
import { Caller } from 'src/app/shared/access/access.types';
import {
  CopyText,
  DfCopyTextsComponent,
} from 'src/app/shared/access/df-copy-texts.component';
import { DfStatusCodesService } from 'src/app/shared/access/df-status-codes.service';
import { NamedFile } from 'src/app/shared/access/df-openapi-files.component';
import { curlFor } from 'src/app/shared/access/give-access.logic';
import { DfWriteSampleService } from 'src/app/shared/access/df-write-sample.service';
import {
  curlWrite,
  fetchFor,
  pythonFor,
} from 'src/app/shared/access/sample-code';
import {
  Handover,
  handoverText,
  sampleUrl,
} from 'src/app/shared/components/df-artifact-card/handover';
import { DfSkeletonComponent } from 'src/app/shared/components/df-skeleton/df-skeleton.component';
import { API_KEY_HEADER } from 'src/app/shared/constants/http-headers';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { shareOrigin } from 'src/app/shared/utilities/local-address';

interface NewRecord {
  table: string;
  body: string;
}

export type PersonalValues = Required<Pick<Handover, 'masked' | 'real'>>;

export interface HandoverData extends Pick<
  Handover,
  'serviceName' | 'serviceLabel' | 'tables'
> {
  /** Active keys that reach the API; the text can also go without one. */
  callers: Caller[];
  isDatabase: boolean;
  /** Which personal columns a key gets masked, which not. Fails
   *  when that cannot be read. */
  valuesFor: (caller: Caller, fresh?: boolean) => Observable<PersonalValues>;
}

/** What a developer gets for one API and one key, to read before it is copied. */
@Component({
  selector: 'df-handover-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatSelectModule,
    TranslocoPipe,
    DfCopyTextsComponent,
    DfSkeletonComponent,
  ],
  template: `
    <h2 mat-dialog-title>
      {{ 'services.hub.code.title' | transloco: { name: data.serviceLabel } }}
    </h2>
    <mat-dialog-content>
      <mat-form-field
        *ngIf="data.callers.length"
        appearance="outline"
        subscriptSizing="dynamic">
        <mat-label>{{ 'giveAccess.key' | transloco }}</mat-label>
        <mat-select
          data-testid="handover-key"
          [value]="caller()?.keyId ?? 0"
          (selectionChange)="choose($event.value)">
          <mat-option
            *ngFor="let item of data.callers; trackBy: trackKey"
            [value]="item.keyId"
            ><span class="df-name">{{ item.name }}</span
            >{{
              writes(item)
                ? ', ' + ('services.hub.copy.writes' | transloco)
                : ''
            }}</mat-option
          >
          <mat-option [value]="0">{{
            'services.hub.copy.withoutKey' | transloco
          }}</mat-option>
        </mat-select>
      </mat-form-field>
      <!-- Another key starts over: nothing of it was copied yet. -->
      <df-copy-texts
        *ngIf="texts() as shown; else reading"
        testId="handover"
        [primary]="true"
        [texts]="shown"
        [secret]="caller()?.apiKey ?? ''"
        [keyId]="caller()?.keyId ?? null"
        [keyName]="caller()?.name ?? ''"
        [limited]="!!caller()?.limits?.length"
        [covered]="true"
        [files]="files()"
        [lacks]="unread() ? 'failed' : null"
        (again)="again.next(true)"
        (left)="ref.close()"></df-copy-texts>
      <ng-template #reading>
        <df-skeleton variant="table-row" [count]="4"></df-skeleton>
      </ng-template>
    </mat-dialog-content>
    <mat-dialog-actions>
      <button mat-button type="button" mat-dialog-close>
        {{ 'services.access.dialog.close' | transloco }}
      </button>
    </mat-dialog-actions>
  `,
  styles: [
    `
      mat-dialog-content {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--df-gap-item);
      }
    `,
  ],
})
export class DfHandoverDialogComponent {
  readonly data = inject<HandoverData>(MAT_DIALOG_DATA);
  readonly ref = inject(MatDialogRef);
  private transloco = inject(TranslocoService);
  private codes = inject(DfStatusCodesService);

  /** The same as in the API docs. */
  readonly caller = signal<Caller | undefined>(
    readersFirst(this.data.callers, this.data.serviceName)[0]
  );
  /** Null while it is not known what the key gets masked. */
  readonly texts = signal<CopyText[] | null>(null);
  readonly files = computed((): NamedFile[] => [
    {
      service: this.data.serviceName,
      label: this.data.serviceLabel,
      withTables: this.data.isDatabase,
      key: this.caller(),
      ...(this.caller() && { who: { key: this.caller()!.keyId } }),
    },
  ]);

  private records = inject(DfWriteSampleService);
  readonly again = new Subject<true>();
  /** What the key gets masked could not be read. */
  readonly unread = signal(false);

  constructor() {
    toObservable(this.caller)
      .pipe(
        switchMap(caller =>
          this.again.pipe(
            startWith(false),
            switchMap(fresh => {
              this.unread.set(false);
              return caller
                ? this.data.valuesFor(caller, fresh).pipe(
                    switchMap(values =>
                      this.bodyFor(caller).pipe(
                        map(body => this.write(caller, values, body)),
                        startWith(this.write(caller, values))
                      )
                    ),
                    catchError(() => {
                      this.unread.set(true);
                      return of(this.write(caller));
                    }),
                    startWith(null)
                  )
                : [null, this.write()];
            })
          )
        ),
        takeUntilDestroyed()
      )
      .subscribe(texts => this.texts.set(texts));
  }

  readonly writes = ({ rows }: Caller): boolean =>
    writes(rows, this.data.serviceName);

  choose(keyId: number): void {
    this.caller.set(this.data.callers.find(c => c.keyId === keyId));
  }

  /** The table it may add to, and a record for it. */
  private bodyFor(caller: Caller): Observable<NewRecord | null> {
    const { serviceName, tables } = this.data;
    const table = tables.find(name =>
      canCall(caller.rows, serviceName, 'POST', `_table/${name}`)
    );
    return table
      ? this.records
          .body(serviceName, table)
          .pipe(map(body => (body ? { table, body } : null)))
      : of(null);
  }

  private write(
    caller?: Caller,
    values?: PersonalValues,
    record: NewRecord | null = null
  ): CopyText[] {
    const handover = {
      ...this.data,
      caller,
      ...values,
      codes: this.codes.active(),
    };
    const url = sampleUrl(handover);
    const key = caller?.apiKey ?? 'YOUR_API_KEY';
    return [
      { id: 'developer', text: handoverText(handover, this.transloco) },
      ...(url
        ? ([
            { id: 'curl', text: curlFor(url, API_KEY_HEADER, key) },
            ...(record ? [this.addText(record, key)] : []),
            { id: 'javascript', text: fetchFor(url, key), url },
            { id: 'python', text: pythonFor(url, key) },
          ] as CopyText[])
        : []),
    ];
  }

  private addText({ table, body }: NewRecord, key: string): CopyText {
    const url =
      `${shareOrigin()}${BASE_URL}/` +
      `${encodeURIComponent(this.data.serviceName)}/_table/` +
      encodeURIComponent(table);
    return { id: 'write', text: curlWrite(url, key, body), changes: table };
  }

  trackKey = (_: number, { keyId }: Caller): number => keyId;
}
