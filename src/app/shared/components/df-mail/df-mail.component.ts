import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { NgIf } from '@angular/common';

/** A name that may be a mail address: a narrow line ends before its @, not in
 *  the middle of a word. Copied, it is the same text. */
@Component({
  selector: 'df-mail',
  standalone: true,
  imports: [NgIf],
  template: `{{ before
    }}<ng-container *ngIf="after"><wbr />{{ after }}</ng-container>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DfMailComponent {
  before = '';
  after = '';

  @Input({ required: true }) set text(text: string) {
    const at = text.indexOf('@');
    this.before = at > 0 ? text.slice(0, at) : text;
    this.after = at > 0 ? text.slice(at) : '';
  }
}
