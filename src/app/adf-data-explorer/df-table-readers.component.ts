import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  inject,
} from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { TranslocoModule, TranslocoService } from '@ngneat/transloco';
import { take } from 'rxjs';
import { DfSkeletonComponent } from 'src/app/shared/components/df-skeleton/df-skeleton.component';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { formatRelativeTime } from 'src/app/shared/utilities/access-usage';
import { saveRawAsFile } from 'src/app/shared/utilities/file';
import {
  PersonalColumn,
  Reader,
  ReaderKind,
  TableReaders,
  readersCsv,
} from './table-readers';

interface Row {
  reader: Reader;
  through: string;
  used: string;
  /** The light of a key or AI server that gets personal data. */
  light: 'open' | 'ok' | null;
}

interface Group {
  kind: ReaderKind;
  /** Null: could not be read. */
  rows: Row[] | null;
}

/** Everyone who gets the rows of one table, and what they see of the personal
 *  data in it. */
@Component({
  selector: 'df-table-readers',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    MatButtonModule,
    MatIconModule,
    RouterLink,
    TranslocoModule,
    DfSkeletonComponent,
  ],
  templateUrl: './df-table-readers.component.html',
  styleUrls: ['./df-side-panel.scss', './df-table-readers.component.scss'],
})
export class DfTableReadersComponent implements OnChanges {
  /** Null while they are worked out. */
  @Input() readers: TableReaders | null = null;
  @Input() personal: PersonalColumn[] = [];
  @Input() service = '';
  @Input() table = '';
  @Input() canGive = false;
  @Output() closeClicked = new EventEmitter<void>();
  @Output() giveAccess = new EventEmitter<void>();

  private transloco = inject(TranslocoService);
  private userData = inject(DfUserDataService);

  groups: Group[] = [];
  personalNames = '';
  exported = '';

  ngOnChanges(): void {
    this.exported = '';
    this.personalNames = this.personal.map(c => c.name).join(', ');
    const { readers } = this;
    this.groups = readers
      ? (
          [
            ['key', readers.keys],
            ['agent', readers.agents],
            ['person', readers.people],
            ['admin', readers.admins],
          ] as Array<[ReaderKind, Reader[] | null]>
        ).map(([kind, list]) => ({
          kind,
          rows: list?.map(reader => this.row(reader)) ?? null,
        }))
      : [];
  }

  private row(reader: Reader): Row {
    const { kind, sight } = reader;
    const reaches =
      kind === 'key' || (kind === 'agent' && !!reader.through.length);
    return {
      reader,
      through: reader.through.join(', '),
      used: reader.lastUsedAt
        ? formatRelativeTime(
            reader.lastUsedAt,
            Date.now(),
            this.transloco.getActiveLang()
          )
        : '',
      light:
        !reaches || sight === 'none' || sight === 'unknown'
          ? null
          : sight === 'masked'
            ? 'ok'
            : 'open',
    };
  }

  exportCsv(): void {
    const { readers } = this;
    if (!readers) return;
    this.userData.userData$.pipe(take(1)).subscribe(user => {
      const checkedAt = new Date();
      const file = `who-can-read_${this.service}_${this.table}_${checkedAt
        .toISOString()
        .slice(0, 10)}.csv`.replace(/[^\w.-]+/g, '-');
      saveRawAsFile(
        readersCsv(
          readers,
          this.personal,
          {
            instance: window.location.host,
            service: this.service,
            table: this.table,
            checkedAt,
            checkedBy: user ? `${user.name} <${user.email}>` : '',
          },
          (key, params) => this.transloco.translate(key, params)
        ),
        file,
        'csv'
      );
      this.exported = file;
    });
  }

  trackGroup = (_: number, group: Group): string => group.kind;
  trackRole = (_: number, role: { id: number }): number => role.id;
  trackRow = (_: number, row: Row): number => row.reader.id;
}
