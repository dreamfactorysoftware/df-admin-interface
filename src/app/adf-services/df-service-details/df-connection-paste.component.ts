import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  HostBinding,
  Input,
  Output,
  ViewChild,
  signal,
} from '@angular/core';
import { NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe } from '@ngneat/transloco';
import { ConnectionParts, parseConnection } from './connection-string';

/**
 * Takes a pasted connection string and hands its parts to the form. The text
 * is read and dropped at once: it holds a password.
 */
@Component({
  selector: 'df-connection-paste',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgIf,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
  ],
  template: `
    <button
      *ngIf="!open(); else field"
      mat-stroked-button
      type="button"
      data-testid="connection-paste"
      (click)="show()">
      {{ 'services.paste.button' | transloco }}
    </button>
    <ng-template #field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>{{ 'services.paste.label' | transloco }}</mat-label>
        <input
          #input
          matInput
          autocomplete="off"
          spellcheck="false"
          data-testid="connection-paste-input"
          [placeholder]="example"
          (paste)="onPaste($event)"
          (input)="failed.set(false)"
          (blur)="onLeave()"
          (keydown.enter)="onEnter($event)"
          (keydown.escape)="close($event)" />
        <mat-hint>{{
          (failed() ? 'services.paste.unknown' : 'services.paste.hint')
            | transloco
        }}</mat-hint>
      </mat-form-field>
    </ng-template>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      mat-form-field {
        width: 100%;
      }
    `,
  ],
})
export class DfConnectionPasteComponent {
  @Input() example = 'postgresql://user:password@host:5432/database';
  @Output() parsed = new EventEmitter<ConnectionParts>();

  @ViewChild('input') private input?: ElementRef<HTMLInputElement>;
  readonly open = signal(false);
  readonly failed = signal(false);

  /** Takes the whole line then. */
  @HostBinding('class.open') get isOpen(): boolean {
    return this.open();
  }

  show(): void {
    this.open.set(true);
    setTimeout(() => this.input?.nativeElement.focus());
  }

  close(event?: Event): void {
    event?.stopPropagation();
    this.open.set(false);
    this.failed.set(false);
  }

  onPaste(event: ClipboardEvent): void {
    const text = event.clipboardData?.getData('text') ?? '';
    // Read before the field drops the line breaks.
    if (this.read(text)) event.preventDefault();
    else this.failed.set(true);
  }

  onEnter(event: Event): void {
    // Enter must not submit the form around this field.
    event.preventDefault();
    const text = this.input?.nativeElement.value ?? '';
    if (!this.read(text)) this.failed.set(true);
  }

  /** Typed and left with Tab. */
  onLeave(): void {
    const text = this.input?.nativeElement.value ?? '';
    if (this.open() && text.trim() && !this.read(text)) this.failed.set(true);
  }

  private read(text: string): boolean {
    const parts = parseConnection(text);
    if (!parts) return false;
    this.close();
    this.parsed.emit(parts);
    return true;
  }
}
