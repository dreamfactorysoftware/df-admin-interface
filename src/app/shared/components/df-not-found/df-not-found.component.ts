import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@ngneat/transloco';

/** An address no page answers to. The shell writes the heading. */
@Component({
  selector: 'df-not-found',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, MatButtonModule, TranslocoPipe],
  template: `<a mat-flat-button color="primary" routerLink="/home">{{
    'errors.goHome' | transloco
  }}</a>`,
})
export class DfNotFoundComponent {}
