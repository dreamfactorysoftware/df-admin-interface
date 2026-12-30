import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  Output,
  ViewChild,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe } from '@ngneat/transloco';

/** Asks for the name of what is about to end, where nothing on these pages
 *  brings it back. */
@Component({
  selector: 'df-type-name',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, MatFormFieldModule, MatInputModule, TranslocoPipe],
  template: `
    <mat-form-field appearance="outline" subscriptSizing="dynamic">
      <mat-label
        >{{ 'apps.stop.typeName' | transloco }}
        <span class="df-name">{{ name }}</span></mat-label
      >
      <input
        #field
        matInput
        class="df-name"
        autocomplete="off"
        spellcheck="false"
        data-testid="type-name"
        [ngModel]="typed()"
        (ngModelChange)="type($event)"
        [errorStateMatcher]="wrong"
        (keydown.enter)="$event.preventDefault(); entered.emit()" />
      <mat-error>{{ 'apps.stop.typeWrong' | transloco: { name } }}</mat-error>
    </mat-form-field>
  `,
  styles: [':host { display: block; }'],
})
export class DfTypeNameComponent {
  @Input({ required: true }) name = '';
  @Output() entered = new EventEmitter<void>();
  /** Whether what is typed is the name. */
  @Output() fits = new EventEmitter<boolean>();
  @ViewChild('field') private field?: ElementRef<HTMLInputElement>;

  readonly typed = signal('');
  readonly asked = signal(false);
  readonly wrong: ErrorStateMatcher = {
    isErrorState: () => this.asked() && !this.same(),
  };

  type(text: string): void {
    this.typed.set(text);
    this.asked.set(false);
    this.fits.emit(this.same());
  }

  private same(): boolean {
    return this.typed().trim() === this.name.trim();
  }

  /** Whether it may go on; otherwise says what is missing and goes there. */
  check(): boolean {
    if (this.same()) return true;
    this.asked.set(true);
    this.field?.nativeElement.focus();
    return false;
  }
}
