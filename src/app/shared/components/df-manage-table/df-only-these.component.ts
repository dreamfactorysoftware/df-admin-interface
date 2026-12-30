import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  OnInit,
  Output,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';

/** The records a link asked for with `?only=1,2`, and the way back to all. A
 *  list without this line shows everything. */
@UntilDestroy()
@Component({
  selector: 'df-only-these',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, MatButtonModule, MatIconModule, TranslocoPipe],
  template: `<button
    *ngIf="only() as ids"
    mat-stroked-button
    type="button"
    data-testid="manage-table-only"
    (click)="showAll()">
    {{ 'showAllRows' | transloco: { n: ids.size } }}
    <mat-icon iconPositionEnd svgIcon="close"></mat-icon>
  </button>`,
})
export class DfOnlyTheseComponent implements OnInit {
  /** null: all. */
  @Output() ids = new EventEmitter<ReadonlySet<string> | null>();
  readonly only = signal<ReadonlySet<string> | null>(null);

  private router = inject(Router);
  private route = inject(ActivatedRoute);

  ngOnInit(): void {
    this.route.queryParams
      ?.pipe(untilDestroyed(this))
      .subscribe(({ only: asked }) => {
        const ids = `${asked ?? ''}`.split(',').filter(Boolean);
        if (!ids.length && !this.only()) return;
        this.only.set(ids.length ? new Set(ids) : null);
        this.ids.emit(this.only());
      });
  }

  showAll(): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { only: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
}
