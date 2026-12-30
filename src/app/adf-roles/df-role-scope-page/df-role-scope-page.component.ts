import { NgIf } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { DfRoleScopeComponent } from 'src/app/shared/components/df-role-scope/df-role-scope.component';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';

/** Read-only view of everything one role can reach. */
@Component({
  selector: 'df-role-scope-page',
  standalone: true,
  imports: [
    NgIf,
    RouterLink,
    MatButtonModule,
    TranslocoPipe,
    DfRoleScopeComponent,
  ],
  template: `
    <a class="edit" mat-stroked-button [routerLink]="['..']">{{
      'roles.roleScope.back' | transloco
    }}</a>
    <df-role-scope
      *ngIf="roleId !== null"
      [roleId]="roleId"
      [heading]="false"
      (roleLoaded)="setTitle($event)">
      <a
        df-role-scope-error-action
        mat-stroked-button
        [routerLink]="['..', '..']">
        {{ 'roles.roleScope.errorRecovery' | transloco }}
      </a>
    </df-role-scope>
  `,
  styles: [
    `
      .edit {
        margin-bottom: var(--df-gap-block);
      }
    `,
  ],
})
export class DfRoleScopePageComponent implements OnInit {
  roleId: number | null = null;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private snackbarService: DfSnackbarService,
    private transloco: TranslocoService
  ) {}

  ngOnInit(): void {
    this.route.paramMap.subscribe(params => {
      const raw = params.get('id');
      const parsed = raw ? Number(raw) : NaN;
      this.roleId = Number.isFinite(parsed) ? parsed : null;
    });
  }

  /** The route ends in "scope", which names nothing. */
  setTitle(name: string): void {
    this.snackbarService.setPageLabel(
      this.router.url,
      this.transloco.translate('roles.roleScope.heading', { name }),
      name
    );
  }
}
