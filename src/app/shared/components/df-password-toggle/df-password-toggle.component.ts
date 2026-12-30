import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { TranslocoPipe } from '@ngneat/transloco';

/** Shows what was typed into a password field: put it in as its matSuffix. */
@Component({
  selector: 'df-password-toggle',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoPipe],
  template: `
    <button
      class="act"
      type="button"
      [attr.aria-label]="(shown ? 'hidePassword' : 'showPassword') | transloco"
      (click)="toggle()">
      {{ (shown ? 'hide' : 'show') | transloco }}
    </button>
  `,
})
export class DfPasswordToggleComponent {
  @Input({ required: true }) field!: HTMLInputElement;
  shown = false;

  toggle(): void {
    this.shown = !this.shown;
    this.field.type = this.shown ? 'text' : 'password';
  }
}
