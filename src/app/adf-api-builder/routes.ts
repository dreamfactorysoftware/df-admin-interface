import { Routes } from '@angular/router';
import { unsavedChangesGuard } from '../shared/guards/unsaved-changes.guard';
import { ROUTES } from '../shared/types/routes';

export const ApiBuilderRoutes: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./df-api-builder.component').then(m => m.DfApiBuilderComponent),
  },
  {
    path: ROUTES.CREATE,
    loadComponent: () =>
      import('./df-api-builder.component').then(m => m.DfApiBuilderComponent),
    canDeactivate: [unsavedChangesGuard],
  },
  {
    path: ':id',
    loadComponent: () =>
      import('./df-api-builder.component').then(m => m.DfApiBuilderComponent),
    canDeactivate: [unsavedChangesGuard],
  },
];
