import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfErrorDetailComponent } from 'src/app/shared/components/df-error-detail/df-error-detail.component';
import {
  DfSampleDataService,
  SAMPLE_STEPS,
} from 'src/app/shared/sample/df-sample-data.service';
import { SAMPLE_MEMBERS } from 'src/app/shared/sample/sample-data';
import { DfSetupService } from 'src/app/shared/setup/df-setup.service';
import { AppError, normalizeError } from 'src/app/shared/utilities/app-error';

/** What most people connect. The rest is one click further. */
const COMMON = ['pgsql', 'mysql', 'sqlsrv', 'oracle', 'snowflake', 'mongodb'];

/** Nothing connected yet: your own database, or one that is ready to try. */
@Component({
  selector: 'df-home-start',
  templateUrl: './df-home-start.component.html',
  styleUrls: ['./df-home-start.component.scss'],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    TranslocoPipe,
    DfErrorDetailComponent,
  ],
})
export class DfHomeStartComponent {
  private setup = inject(DfSetupService);
  private sample = inject(DfSampleDataService);
  private router = inject(Router);

  readonly types = computed(() => {
    const names = this.setup.typeNames();
    return COMMON.filter(name => names[name]).map(name => ({
      name,
      label: names[name],
    }));
  });
  readonly otherKinds = ['network', 'file', 'scripting'];
  readonly preview = SAMPLE_MEMBERS.slice(0, 4);

  readonly step = this.sample.step;
  readonly progress = computed(() => {
    const step = this.step();
    return step ? SAMPLE_STEPS.indexOf(step) + 1 : 0;
  });
  readonly steps = SAMPLE_STEPS;
  readonly error = signal<AppError | null>(null);

  trackType = (_: number, type: { name: string }) => type.name;

  createSample(): void {
    if (this.step()) return;
    this.error.set(null);
    this.sample.create().subscribe({
      next: ({ id }) => {
        // Someone who went on elsewhere meanwhile stays there.
        if (this.router.url.startsWith('/home')) {
          this.router.navigate(['/api-connections/api-types/database', id]);
        }
      },
      error: error => this.error.set(normalizeError(error)),
    });
  }
}
