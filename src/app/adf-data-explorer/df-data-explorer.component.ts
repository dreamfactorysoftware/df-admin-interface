import {
  AfterViewInit,
  Component,
  ElementRef,
  NgZone,
  OnDestroy,
  OnInit,
} from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoModule } from '@ngneat/transloco';
import { Subject, Subscription } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { DfErrorDetailComponent } from 'src/app/shared/components/df-error-detail/df-error-detail.component';
import { DfSkeletonComponent } from 'src/app/shared/components/df-skeleton/df-skeleton.component';
import { AppError, normalizeError } from 'src/app/shared/utilities/app-error';
import {
  DataExplorerService,
  DatabaseService,
  TableInfo,
} from './services/data-explorer.service';
import { DfDataGridComponent } from './df-data-grid.component';
import { DfDatabaseProblemComponent } from './df-database-problem.component';
import { forgetShown } from './shown-values';
import { DfNoTablesComponent } from './df-no-tables.component';
import { costsPerUse } from 'src/app/shared/rules/charged';
import { isLeaving } from 'src/app/shared/utilities/route';

/** The database this browser opened last. */
const LAST_KEY = 'df-data-explorer-service';

/**
 * Databases, then their tables, then rows. The URL holds the place
 * (`?service=&table=&filter=`), so a reload, a shared link and the browser's
 * back button all work. Rows are only read of a table that somebody chose.
 */
@Component({
  selector: 'df-data-explorer',
  templateUrl: './df-data-explorer.component.html',
  styleUrls: ['./df-data-explorer.component.scss'],
  standalone: true,
  imports: [
    NgIf,
    NgFor,
    MatButtonModule,
    MatIconModule,
    TranslocoModule,
    DfDatabaseProblemComponent,
    DfNoTablesComponent,
    DfErrorDetailComponent,
    DfSkeletonComponent,
    DfDataGridComponent,
  ],
})
export class DfDataExplorerComponent
  implements OnInit, OnDestroy, AfterViewInit
{
  /** null until read. */
  databases: DatabaseService[] | null = null;
  tables: TableInfo[] | null = null;
  service = '';
  /** The label of the open database, or its name until that is known. */
  serviceLabel = '';
  database: DatabaseService | null = null;
  /** Only the databases that came with the installation. */
  starter = false;
  table = '';
  filter: string | undefined;

  loading = false;
  error: AppError | null = null;
  query = '';
  shownDatabases: DatabaseService[] = [];
  shownTables: TableInfo[] = [];

  /** Opened without a place in the URL: go on to the tables of a database. */
  opening = false;

  private request?: Subscription;
  private destroy$ = new Subject<void>();
  private resizeObserver: ResizeObserver | null = null;
  private fitHeight = () => {
    const el = this.elementRef.nativeElement;
    const room = window.innerHeight - el.getBoundingClientRect().top - 24;
    el.style.height = `${Math.max(420, Math.floor(room))}px`;
  };

  constructor(
    private dataExplorerService: DataExplorerService,
    private elementRef: ElementRef<HTMLElement>,
    private ngZone: NgZone,
    private route: ActivatedRoute,
    private router: Router
  ) {}

  ngOnInit(): void {
    this.opening = !this.route.snapshot.queryParamMap.get('service');
    if (!this.opening) {
      // Names the open database, and has the list ready for the way back.
      this.dataExplorerService
        .getDatabaseServices()
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: databases => this.setDatabases(databases),
          error: () => undefined,
        });
    }
    this.route.queryParamMap.pipe(takeUntil(this.destroy$)).subscribe(q => {
      const service = q.get('service') ?? '';
      const changed = service !== this.service;
      this.service = service;
      this.table = q.get('table') ?? '';
      this.filter = q.get('filter') ?? undefined;
      this.askReaders = q.has('readers');
      this.nameService();
      if (changed) {
        this.tables = null;
        this.query = '';
      }
      if (service ? !this.tables : !this.databases) {
        this.load();
      } else if (changed) {
        this.request?.unsubscribe();
        this.loading = false;
        this.error = null;
        this.search('');
      }
    });
  }

  /** The link asks who can read the table. */
  askReaders = false;

  ngAfterViewInit(): void {
    // The rows scroll inside the grid, so the explorer takes the height that
    // is left in the window.
    this.ngZone.runOutsideAngular(() => {
      this.fitHeight();
      window.addEventListener('resize', this.fitHeight);
      const parent = this.elementRef.nativeElement.parentElement;
      if (parent) {
        this.resizeObserver = new ResizeObserver(this.fitHeight);
        this.resizeObserver.observe(parent);
      }
    });
  }

  ngOnDestroy(): void {
    forgetShown();
    this.destroy$.next();
    this.destroy$.complete();
    this.request?.unsubscribe();
    window.removeEventListener('resize', this.fitHeight);
    this.resizeObserver?.disconnect();
  }

  /** The databases, or the tables of the open one. */
  load(): void {
    this.request?.unsubscribe();
    this.loading = true;
    this.error = null;
    const failed = (err: unknown) => {
      this.error = normalizeError(err);
      this.loading = false;
      this.opening = false;
    };
    this.request = this.service
      ? this.dataExplorerService.getSchema(this.service).subscribe({
          next: tables => {
            this.tables = tables;
            this.loading = false;
            this.search(this.query);
            localStorage.setItem(LAST_KEY, this.service);
            // Rows are read when somebody chooses a table, not before.
            this.opening = false;
          },
          error: failed,
        })
      : this.dataExplorerService.getDatabaseServices().subscribe({
          next: databases => {
            this.setDatabases(databases);
            const last = localStorage.getItem(LAST_KEY);
            // One that can cost money opens when somebody chooses it.
            const free = databases.filter(d => !costsPerUse(d));
            const first =
              free.find(d => d.name === last) ??
              free.find(d => d.createdById) ??
              free[0];
            if (this.opening && first) {
              // Still loading: its tables come next.
              this.go(first.name);
            } else {
              this.opening = false;
              this.loading = false;
            }
          },
          error: failed,
        });
  }

  search(query: string): void {
    this.query = query;
    const q = query.trim().toLowerCase();
    const has = (...values: (string | undefined)[]) =>
      !q || values.some(v => (v ?? '').toLowerCase().includes(q));
    this.shownTables = (this.tables ?? []).filter(t => has(t.name, t.label));
    this.shownDatabases = (this.databases ?? []).filter(db =>
      has(db.name, db.label, db.typeLabel, db.type)
    );
  }

  open(service?: string, table?: string, filter?: string): void {
    this.opening = false;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { service, table, filter },
    });
  }

  /** Steps the page takes by itself leave no entry in the history. */
  private go(service: string): void {
    if (isLeaving(this.router)) return;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { service },
      replaceUrl: true,
    });
  }

  private setDatabases(databases: DatabaseService[]): void {
    this.databases = databases;
    this.nameService();
    this.search(this.query);
  }

  private nameService(): void {
    this.database = this.databases?.find(d => d.name === this.service) ?? null;
    this.serviceLabel = this.database?.label || this.service;
    this.starter = !!this.databases?.every(d => d.createdById === null);
  }

  /** The list has to have the new table before it is opened in it. */
  openNew(table: string): void {
    this.load();
    this.open(this.service, table);
  }

  trackByName = (_index: number, item: { name: string }): string => item.name;
}
