import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ContentChildren,
  EventEmitter,
  Input,
  Output,
  QueryList,
  inject,
} from '@angular/core';
import { FormGroupDirective, NgControl, NgForm } from '@angular/forms';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { MatIconModule } from '@angular/material/icon';

let nextId = 0;

/**
 * A page section that starts closed: advanced options, a heavy table. Its
 * content is only rendered while open. `summary` is the one fact worth
 * knowing without opening it, such as a URL or "12 of 313 roles". Submitting
 * the form around it opens it when a field inside is still invalid.
 */
@UntilDestroy()
@Component({
  selector: 'df-disclosure',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, MatIconModule],
  templateUrl: './df-disclosure.component.html',
  styleUrls: ['./df-disclosure.component.scss'],
})
export class DfDisclosureComponent {
  @Input({ required: true }) title = '';
  @Input() summary?: string | null;
  @Input() open = false;
  @Output() openChange = new EventEmitter<boolean>();

  readonly panelId = `df-disclosure-${nextId++}`;

  @ContentChildren(NgControl, { descendants: true })
  private fields?: QueryList<NgControl>;

  constructor() {
    const form =
      inject(FormGroupDirective, { optional: true }) ??
      inject(NgForm, { optional: true });
    const changeDetector = inject(ChangeDetectorRef);
    form?.ngSubmit.pipe(untilDestroyed(this)).subscribe(() => {
      if (!this.open && this.fields?.some(field => !!field.invalid)) {
        this.toggle();
        changeDetector.markForCheck();
      }
    });
  }

  toggle(): void {
    this.open = !this.open;
    this.openChange.emit(this.open);
  }
}
