import {
  ChangeDetectionStrategy,
  Component,
  Injectable,
  inject,
} from '@angular/core';
import { AsyncPipe, NgFor, NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
} from '@angular/material/dialog';
import { TranslocoPipe } from '@ngneat/transloco';
import { Observable } from 'rxjs';
import { DfSkeletonComponent } from '../../shared/components/df-skeleton/df-skeleton.component';
import { relTime } from '../dm-time';
import { ImpactCaller, MaskingImpact, columnNames } from '../masking-impact';

export interface TurnOnData {
  /** "5 columns", "2 databases". */
  columns: string;
  databases: string;
  review: number;
  /** This admin keeps the real values. */
  seesReal: boolean;
  /** Only the super admin may switch back. */
  canLower: boolean;
  impact$: Observable<MaskingImpact | null>;
}

/** Turning masking on: what changes, key by key, before it does. */
@Component({
  selector: 'df-dm-turn-on-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AsyncPipe,
    NgFor,
    NgIf,
    MatButtonModule,
    MatDialogModule,
    TranslocoPipe,
    DfSkeletonComponent,
  ],
  templateUrl: './df-dm-turn-on-dialog.component.html',
  styleUrls: ['./df-dm-turn-on-dialog.component.scss'],
})
export class DfDmTurnOnDialogComponent {
  readonly data = inject<TurnOnData>(MAT_DIALOG_DATA);
  readonly names = columnNames;
  readonly ago = relTime;
  trackCaller = (_: number, c: ImpactCaller) => c.keyId;
}

@Injectable({ providedIn: 'root' })
export class DfTurnOnMasking {
  private dialog = inject(MatDialog);

  /** True when the person said yes. */
  ask(data: TurnOnData): Observable<boolean | undefined> {
    return this.dialog
      .open(DfDmTurnOnDialogComponent, {
        data,
        autoFocus: 'dialog',
        width: '680px',
        maxWidth: 'calc(100vw - 32px)',
      })
      .afterClosed();
  }
}
