import {
  ChangeDetectionStrategy,
  Component,
  Input,
  OnChanges,
  OnDestroy,
  SimpleChanges,
  computed,
  inject,
  signal,
} from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { TranslocoDirective, provideTranslocoScope } from '@ngneat/transloco';
import { Subscription, firstValueFrom, switchMap, tap } from 'rxjs';
import { DfCompareLinkService } from 'src/app/adf-data-masking/compare-link.service';
import { SAMPLE_NAME } from '../sample/sample-name';
import { DfUserDataService } from '../services/df-user-data.service';
import { MOST_KEYS, forMeeting } from './compare.logic';
import { dialogOpener } from '../utilities/dialog-opener';
import { DfNewKeysRealComponent } from '../access/df-new-keys-real.component';
import { newKeysReal } from './who-reads';
import { openCompareSheet } from './open-compare-sheet';
import { DfComparePictureComponent } from './df-compare-picture.component';
import {
  Compared,
  CompareSubject,
  DfCompareService,
  RECORDS,
} from './df-compare.service';

/** "Compare" in the live data of a table: one record, asked for by everybody. */
@Component({
  selector: 'df-compare-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    TranslocoDirective,
    DfComparePictureComponent,
    DfNewKeysRealComponent,
  ],
  providers: [provideTranslocoScope('compare')],
  templateUrl: './df-compare-panel.component.html',
  styleUrls: ['./df-compare-panel.component.scss'],
})
export class DfComparePanelComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) service = '';
  @Input({ required: true }) table = '';
  /** What people call the API. */
  @Input() label = '';
  /** Raise it to ask again. */
  @Input() version = 0;

  private api = inject(DfCompareService);
  private dialog = inject(MatDialog);
  private link = inject(DfCompareLinkService);
  private user = toSignal(inject(DfUserDataService).userData$);

  readonly most = MOST_KEYS;
  /** With so many there are more in the table. */
  readonly read = RECORDS;
  readonly subject = signal<CompareSubject | null>(null);
  readonly compared = signal<Compared | null>(null);
  readonly picture = computed(() => {
    const picture = this.compared()?.picture;
    return picture && forMeeting(picture, false);
  });
  readonly keyIds = signal<number[]>([]);
  readonly at = signal(0);
  readonly shown = signal(false);
  readonly sample = signal(false);
  readonly newKeysReal = computed(() => {
    const subject = this.subject();
    return !!subject && newKeysReal(subject);
  });
  readonly failed = computed(() => {
    const subject = this.subject();
    return !!subject && !(subject.own && subject.own.status === 200);
  });

  private reading = new Subscription();
  private preparing = false;

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['service'] || changes['table'] || changes['version']) {
      // Another record's values are covered again.
      if (changes['service'] || changes['table']) {
        this.sample.set(this.service.startsWith(SAMPLE_NAME));
        this.shown.set(this.sample());
      }
      this.load();
    }
  }

  ngOnDestroy(): void {
    this.reading.unsubscribe();
  }

  load(): void {
    const { service, table } = this;
    this.reading.unsubscribe();
    this.subject.set(null);
    this.compared.set(null);
    this.at.set(0);
    if (!table) return;
    this.reading = this.api
      .read(service, table, this.link.columnOf(service, table))
      .pipe(
        tap(subject => {
          this.subject.set(subject);
          this.keyIds.set(subject.first);
        }),
        switchMap(subject => this.api.compare(subject, subject.first, 0))
      )
      .subscribe(compared => this.compared.set(compared));
  }

  /** The picture stays until the next one is there. */
  private ask(): void {
    const subject = this.subject();
    if (!subject) return;
    this.reading.unsubscribe();
    this.reading = this.api
      .compare(subject, this.keyIds(), this.at())
      .subscribe(compared => this.compared.set(compared));
  }

  next(): void {
    const count = this.subject()?.records.length ?? 0;
    if (count) this.at.update(at => (at + 1) % count);
    this.ask();
  }

  toggleKey(id: number): void {
    const ids = this.keyIds();
    if (ids.includes(id)) {
      this.keyIds.set(ids.filter(other => other !== id));
    } else if (ids.length < MOST_KEYS) {
      this.keyIds.set([...ids, id]);
    } else {
      return;
    }
    this.ask();
  }

  /** The page for a meeting. */
  async openPage(): Promise<void> {
    const subject = this.subject();
    if (!subject || !this.compared() || this.preparing) return;
    this.preparing = true;
    const opener = dialogOpener();
    try {
      const user = this.user();
      const compared = await firstValueFrom(
        this.api.forMeeting(subject, this.at())
      );
      await openCompareSheet(
        this.dialog,
        {
          api: this.label || this.service,
          person: user?.name || user?.email || '',
          subject,
          compared,
          sample: this.sample(),
        },
        opener
      );
    } finally {
      this.preparing = false;
    }
  }

  trackKey = (_: number, key: { id: number }): number => key.id;
}
