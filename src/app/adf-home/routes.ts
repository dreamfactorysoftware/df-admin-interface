import { Routes } from '@angular/router';

export const HomeRoutes: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./df-welcome-page/df-welcome-page.component').then(
        m => m.DfWelcomePageComponent
      ),
  },
];
