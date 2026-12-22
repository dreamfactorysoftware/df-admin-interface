import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule, MatMenuPanel } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfSemanticRunComponent } from './df-semantic-run.component';
import { SemanticEntryView } from './semantic-entry-view';

/** Why an entry needs attention. `quiet`: a summary already announced it. */
export interface SemanticProblem {
  text: string;
  quiet: boolean;
}

/** One entry: what it is called, what it says, where it lives in the data. */
@Component({
  selector: 'df-semantic-entry',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgIf,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatTooltipModule,
    TranslocoPipe,
    DfSemanticRunComponent,
  ],
  templateUrl: './df-semantic-entry.component.html',
  styleUrls: ['./df-semantic-entry.component.scss'],
})
export class DfSemanticEntryComponent implements OnChanges {
  @Input({ required: true }) service = '';
  @Input({ required: true }) view!: SemanticEntryView;
  /** One menu serves every row; it gets the row's view when it opens. */
  @Input({ required: true }) menu!: MatMenuPanel;
  /** Waits for approval (left side), or is in use (right side). */
  @Input() pending = false;
  /** Its own request is on the way. */
  @Input() busy = false;
  /** A run over all drafts is in progress. */
  @Input() locked = false;
  @Input() problem: SemanticProblem | null = null;
  /** It just got here. */
  @Input() fresh = false;

  @Output() edit = new EventEmitter<void>();
  @Output() approve = new EventEmitter<void>();

  menuData: { view: SemanticEntryView } | null = null;

  ngOnChanges(): void {
    if (this.menuData?.view !== this.view) this.menuData = { view: this.view };
  }
}
