import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
  ViewChild,
  inject,
} from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule, MatMenuTrigger } from '@angular/material/menu';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { classDef, classesByTier } from '../data-masking.catalog';
import { Verdict } from '../data-masking.types';

/**
 * df-class-picker: the class on a column row.
 * Hollow while the column needs review, without a mark when not personal.
 * Opens a menu grouped by tier with "Not personal" last. Emits the picked class id, or null.
 */
@Component({
  selector: 'df-class-picker',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, NgFor, MatIconModule, MatMenuModule, TranslocoPipe],
  templateUrl: './df-class-picker.component.html',
  styleUrls: ['./df-class-picker.component.scss'],
})
export class DfClassPickerComponent {
  @Input() cls: string | null = null;
  @Input() verdict: Verdict = 'clear';
  /** Clear only because the scan has no answer: nobody decided it. */
  @Input() open: 'review' | 'none' | null = null;
  /** A person decided it, and the server can take that back. */
  @Input() canUndecide = false;
  @Input() disabled = false;
  /** Roving tabindex from the grid: -1 keeps the chip out of the Tab order. */
  @Input() tabIndex: number | null = null;
  @Output() pick = new EventEmitter<string | null>();
  @Output() undecide = new EventEmitter<void>();

  @ViewChild('trigger') private trigger?: MatMenuTrigger;

  readonly groups = classesByTier();
  private transloco = inject(TranslocoService);

  /**
   * The chip's text: the class, "Not personal" when clear, and "Choose a
   * class" for a masked or review column without one (the server redacts
   * it; "Not personal" there would say the opposite).
   */
  get labelKey(): string {
    if (this.open) return `dataMasking.filters.${this.open}`;
    if (this.verdict === 'clear') return 'dataMasking.notSensitive';
    return this.cls
      ? `dataMasking.classes.${this.cls}`
      : 'dataMasking.detection.pickClass';
  }

  get label(): string {
    return this.transloco.translate(this.labelKey);
  }

  /** Asks for the kind, from a button beside it. */
  ask(): void {
    this.trigger?.openMenu();
  }

  choose(cls: string | null): void {
    if (cls === this.cls && this.verdict !== 'review' && !this.open) return;
    this.pick.emit(cls);
  }
}
