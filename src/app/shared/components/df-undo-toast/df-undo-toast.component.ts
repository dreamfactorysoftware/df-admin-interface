import {
  Component,
  Inject,
  Injectable,
  Injector,
  ViewEncapsulation,
  inject,
} from '@angular/core';
import { NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import {
  MAT_SNACK_BAR_DATA,
  MatSnackBar,
  MatSnackBarRef,
} from '@angular/material/snack-bar';
import { TranslocoPipe } from '@ngneat/transloco';

export interface UndoToastData {
  message: string;
  action: string;
  /** Only some of it was saved. */
  partly?: boolean;
}

/** The app's success toast (df-snackbar) with one action, Undo. */
@Component({
  selector: 'df-undo-toast',
  standalone: true,
  imports: [NgIf, MatButtonModule, MatIconModule, TranslocoPipe],
  template: `
    <div
      class="alert-container"
      [class.success]="!data.partly"
      [class.warning]="data.partly">
      <span class="alert-message" role="status"
        >{{ data.message
        }}<i *ngIf="data.partly" class="df-square un" aria-hidden="true"></i
      ></span>
      <button
        mat-button
        type="button"
        (click)="ref.dismissWithAction()"
        data-testid="dm-undo">
        {{ data.action }}
      </button>
      <button
        mat-icon-button
        type="button"
        [attr.aria-label]="'alerts.close' | transloco"
        (click)="ref.dismiss()">
        <mat-icon svgIcon="close"></mat-icon>
      </button>
    </div>
  `,
  styleUrls: ['./df-undo-toast.component.scss'],
  // The toast has its own surface, so Material's container around it has to go.
  encapsulation: ViewEncapsulation.None,
})
export class DfUndoToastComponent {
  constructor(
    public ref: MatSnackBarRef<DfUndoToastComponent>,
    @Inject(MAT_SNACK_BAR_DATA) public data: UndoToastData
  ) {}
}

/**
 * Opens the undo toast; `onUndo` runs when its action is clicked. The snack
 * bar is resolved when first needed (the app root provides it).
 */
@Injectable({ providedIn: 'root' })
export class DfUndoToastService {
  private injector = inject(Injector);
  private ref?: MatSnackBarRef<DfUndoToastComponent>;

  /** What it offers to undo changed since. */
  close(): void {
    this.ref?.dismiss();
    this.ref = undefined;
  }

  open(
    message: string,
    action: string,
    onUndo: () => void,
    partly = false
  ): void {
    const ref = this.injector
      .get(MatSnackBar)
      .openFromComponent(DfUndoToastComponent, {
        duration: 8000,
        horizontalPosition: 'left',
        verticalPosition: 'bottom',
        data: { message, action, partly },
      });
    this.ref = ref;
    ref.onAction().subscribe(onUndo);
    ref.afterDismissed().subscribe(() => {
      if (this.ref === ref) this.ref = undefined;
    });
  }
}
