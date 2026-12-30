import {
  ChangeDetectionStrategy,
  Component,
  Input,
  OnChanges,
} from '@angular/core';
import { NgIf } from '@angular/common';
import { TranslocoPipe } from '@ngneat/transloco';
import { fieldHelp } from '../../utilities/field-help';

/** About two lines of a form. */
const SHORT = 180;

/**
 * What a service type's schema says about a field, below it: only what its name
 * does not say, and the beginning of a long text until it is asked for.
 */
@Component({
  selector: 'df-field-info',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, TranslocoPipe],
  template: `<ng-container *ngIf="help"
    >{{ open || !long ? help : start + '…' }}
    <button
      *ngIf="long && !open"
      type="button"
      class="df-link"
      [attr.aria-label]="'fieldInfo' | transloco: { label: label }"
      (click)="open = true; $event.stopPropagation()">
      {{ 'more' | transloco }}
    </button></ng-container
  >`,
  styles: [
    `
      :host {
        display: block;
        color: var(--df-text-2);
        font: var(--df-type-note);
        overflow-wrap: anywhere;
      }
      :host:empty {
        display: none;
      }
    `,
  ],
})
export class DfFieldInfoComponent implements OnChanges {
  /** May carry markup. */
  @Input({ required: true }) text = '';
  @Input({ required: true }) label = '';
  help = '';
  start = '';
  long = false;
  open = false;

  ngOnChanges(): void {
    this.help = fieldHelp(this.text, this.label);
    this.long = this.help.length > SHORT;
    this.start = this.help.slice(0, this.help.lastIndexOf(' ', SHORT - 30));
  }
}
