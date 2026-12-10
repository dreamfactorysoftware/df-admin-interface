import {
  Component,
  DestroyRef,
  OnInit,
  ViewChild,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import { DfManageAdminsTableComponent } from './df-manage-admins-table.component';
import { EXPORT_TYPES } from 'src/app/shared/constants/supported-extensions';

import { AsyncPipe, NgFor, NgIf, UpperCasePipe } from '@angular/common';
import { MatMenuModule } from '@angular/material/menu';
import { MatRadioModule } from '@angular/material/radio';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { MatButtonModule } from '@angular/material/button';
import { faDownload, faUpload } from '@fortawesome/free-solid-svg-icons';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { EMPTY, catchError, combineLatest, finalize, switchMap } from 'rxjs';
import { DfThemeService } from 'src/app/shared/services/df-theme.service';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { URLS } from 'src/app/shared/constants/urls';
import { canManageAdmins } from 'src/app/shared/utilities/admins-access';

/** df-compliance setting: other admins may view (not change) the admin list. */
export const ADMINS_VISIBILITY_URL = `${URLS.SYSTEM}/compliance_setting/admins_visible_to_non_root`;

@Component({
  selector: 'df-manage-admins',
  templateUrl: './df-manage-admins.component.html',
  styleUrls: ['./df-manage-admins.component.scss'],
  standalone: true,
  imports: [
    DfManageAdminsTableComponent,
    MatButtonModule,
    MatRadioModule,
    FontAwesomeModule,
    MatMenuModule,
    NgFor,
    NgIf,
    UpperCasePipe,
    TranslocoPipe,
    AsyncPipe,
  ],
})
export class DfManageAdminsComponent implements OnInit {
  themeService = inject(DfThemeService);
  private readonly userDataService = inject(DfUserDataService);
  private readonly systemConfigDataService = inject(DfSystemConfigDataService);
  private readonly http = inject(HttpClient);
  private readonly snackbarService = inject(DfSnackbarService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  faUpload = faUpload;
  faDownload = faDownload;
  exportTypes = EXPORT_TYPES;
  @ViewChild(DfManageAdminsTableComponent)
  manageAdminTableComponent: DfManageAdminsTableComponent;
  isDarkMode = this.themeService.darkMode$;

  /** Create, edit, delete and import. Viewers get the list read only. */
  canManage = false;
  /**
   * The root admin, on a backend whose df-compliance has the
   * admins_visible_to_non_root setting (the environment reports it).
   */
  canChangeVisibility = false;
  visibleToNonRoot = false;
  savingVisibility = false;

  ngOnInit(): void {
    combineLatest([
      this.userDataService.userData$,
      this.systemConfigDataService.environment$,
    ])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(([user, environment]) => {
        const setting = environment.platform?.adminsVisibleToNonRoot;
        this.canManage = canManageAdmins(user);
        this.canChangeVisibility =
          !!user?.isSysAdmin && !!user.isRootAdmin && setting !== undefined;
        if (!this.savingVisibility) {
          this.visibleToNonRoot = setting === true;
        }
      });
  }

  setVisibility(value: boolean) {
    const previous = this.visibleToNonRoot;
    this.visibleToNonRoot = value;
    this.savingVisibility = true;
    this.http
      .patch(ADMINS_VISIBILITY_URL, { value })
      .pipe(
        // The error interceptor reports a failed save; show the stored value.
        catchError(() => {
          this.visibleToNonRoot = previous;
          return EMPTY;
        }),
        switchMap(() => {
          this.snackbarService.openSnackBar(
            this.transloco.translate('admins.visibility.saved'),
            'success'
          );
          // Saved: keep the new value even if this refresh fails; the nav
          // and guards catch up on the next environment load.
          return this.systemConfigDataService
            .fetchEnvironmentData()
            .pipe(catchError(() => EMPTY));
        }),
        finalize(() => (this.savingVisibility = false))
      )
      .subscribe();
  }

  uploadAdminList(event: Event) {
    const input = event.target as HTMLInputElement;
    if (input.files) {
      this.manageAdminTableComponent.uploadAdminList(input.files);
    }
  }

  downLoadAdminList(type: string) {
    this.manageAdminTableComponent.downloadAdminList(type);
  }
}
