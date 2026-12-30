import { Injectable } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { AlertType } from 'src/app/shared/components/df-alert/df-alert.component';
import { DfSnackbarComponent } from 'src/app/shared/components/df-snackbar/df-snackbar.component';
import { BehaviorSubject } from 'rxjs';
import { AppError } from '../utilities/app-error';

export interface SnackbarLink {
  text: string;
  path: string;
}

const ERROR_DEDUPE_WINDOW_MS = 3000;

@Injectable({
  providedIn: 'root',
})
export class DfSnackbarService {
  snackbarLastEle$ = new BehaviorSubject<string>('');
  isEditPage$ = new BehaviorSubject<boolean>(false);
  /** Entity label for the current detail page, keyed by router URL so a
   * stale label can never paint another page's title. Detail components
   * publish it; df-side-nav uses it for the H1 when the last breadcrumb
   * is a raw dynamic segment (e.g. a numeric service id). */
  pageLabel$ = new BehaviorSubject<{
    url: string;
    label: string;
    record?: string;
  } | null>(null);
  private lastErrorToast: { key: string; at: number } | null = null;

  constructor(private snackBar: MatSnackBar) {}

  setPageLabel(url: string, label: string, record?: string): void {
    this.pageLabel$.next({ url, label, record });
  }

  /** Error toast for a normalized AppError with a Details action; dedupes
   * identical errors within 3s so N parallel failures show one toast. */
  openError(error: AppError): void {
    const key = `${error.status}|${error.url ?? ''}|${error.message}`;
    const now = Date.now();
    if (
      this.lastErrorToast &&
      this.lastErrorToast.key === key &&
      now - this.lastErrorToast.at < ERROR_DEDUPE_WINDOW_MS
    ) {
      return;
    }
    this.lastErrorToast = { key, at: now };
    this.snackBar.openFromComponent(DfSnackbarComponent, {
      duration: 8000,
      horizontalPosition: 'left',
      verticalPosition: 'bottom',
      data: {
        message: error.message,
        alertType: 'error',
        error,
      },
    });
  }

  dismiss(): void {
    this.snackBar.dismiss();
  }

  setSnackbarLastEle(config: string, isEditPage: boolean): void {
    this.snackbarLastEle$.next(config);
    this.isEditPage$.next(isEditPage);
  }

  /** `link`: where what it says can be put right. */
  openSnackBar(message: string, alertType: AlertType, link?: SnackbarLink) {
    this.snackBar.openFromComponent(DfSnackbarComponent, {
      duration: link ? 10_000 : 5000,
      horizontalPosition: 'left',
      verticalPosition: 'bottom',
      data: {
        message,
        alertType,
        ...(link && { link }),
      },
    });
  }
}
