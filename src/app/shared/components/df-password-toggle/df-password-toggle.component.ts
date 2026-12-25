import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe } from '@ngneat/transloco';

/** Shows what was typed into a password field: put it in as its matSuffix. */
@Component({
  selector: 'df-password-toggle',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatIconModule, TranslocoPipe],
  template: `
    <button
      mat-icon-button
      type="button"
      [attr.aria-label]="'showPassword' | transloco"
      [attr.aria-pressed]="shown"
      (click)="toggle()">
      <mat-icon [svgIcon]="shown ? 'visibility_off' : 'visibility'"></mat-icon>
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
