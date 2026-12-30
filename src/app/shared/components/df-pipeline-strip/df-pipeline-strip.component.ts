import { CommonModule } from '@angular/common';
import {
  Component,
  Inject,
  Input,
  OnChanges,
  OnDestroy,
  SimpleChanges,
} from '@angular/core';
import { RouterModule } from '@angular/router';
import { TranslocoModule } from '@ngneat/transloco';
import { forkJoin, of, Subject } from 'rxjs';
import { catchError, map, takeUntil } from 'rxjs/operators';
import { DfEmptyStateComponent } from 'src/app/shared/components/df-empty-state/df-empty-state.component';
import { DfSkeletonComponent } from 'src/app/shared/components/df-skeleton/df-skeleton.component';
import {
  APP_SERVICE_TOKEN,
  LIMIT_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';
import { ROUTES } from 'src/app/shared/types/routes';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import {
  DfScopeService,
  ScopeMatrixRoleRow,
  SCOPE_VERBS,
} from 'src/app/shared/services/df-scope.service';
import { GenericListResponse } from 'src/app/shared/types/generic-http';
import { LimitType } from 'src/app/shared/types/limit';
import { AppType } from 'src/app/shared/types/apps';

export type PipelineNodeKind = 'key' | 'role' | 'rate' | 'filter' | 'handler';

export interface PipelineNode {
  kind: PipelineNodeKind;
  /** ok = in force, open = missing, idle = optional or not readable. */
  light: 'ok' | 'open' | 'idle';
  detailKey: string;
  detailParams?: Record<string, string | number>;
  link: string[];
  /** When it is missing: where to create it. */
  addLink?: string[];
}

/** What a request to one API passes on its way to the data, read from the
 *  roles, limits and keys that exist. */
@Component({
  selector: 'df-pipeline-strip',
  standalone: true,
  templateUrl: './df-pipeline-strip.component.html',
  styleUrls: ['./df-pipeline-strip.component.scss'],
  imports: [
    CommonModule,
    RouterModule,
    TranslocoModule,
    DfEmptyStateComponent,
    DfSkeletonComponent,
  ],
})
export class DfPipelineStripComponent implements OnChanges, OnDestroy {
  /** The service whose request chain to derive and render. */
  @Input() serviceId?: number | null;

  @Input() serviceName?: string;
  @Input() serviceType?: string;

  nodes: PipelineNode[] = [];
  loading = false;
  errored = false;

  private destroy$ = new Subject<void>();

  constructor(
    private scope: DfScopeService,
    @Inject(LIMIT_SERVICE_TOKEN) private limitService: DfBaseCrudService,
    @Inject(APP_SERVICE_TOKEN) private appService: DfBaseCrudService
  ) {}

  ngOnChanges(changes: SimpleChanges): void {
    if ('serviceId' in changes || 'serviceName' in changes) {
      this.load();
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  trackByKind(_: number, node: PipelineNode): string {
    return node.kind;
  }

  load(): void {
    const id = this.serviceId;
    this.nodes = [];
    this.errored = false;
    if (id === null || id === undefined) {
      return;
    }
    this.loading = true;

    forkJoin({
      matrix: this.scope.matrixForService(id),
      limits: this.limitService
        .getAll<GenericListResponse<LimitType>>({
          limit: 0,
          sort: 'name',
          showSpinner: false,
          errorHandling: 'silent',
        })
        .pipe(
          map(res => res.resource ?? []),
          catchError(() => of(null))
        ),
      apps: this.appService
        .getAll<GenericListResponse<AppType>>({
          limit: 0,
          showSpinner: false,
          errorHandling: 'silent',
        })
        .pipe(
          map(res => res.resource ?? []),
          catchError(() => of(null))
        ),
    })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: ({ matrix, limits, apps }) => {
          this.loading = false;
          this.nodes = this.buildNodes(id, matrix.roles, limits, apps);
        },
        error: () => {
          this.loading = false;
          this.errored = true;
        },
      });
  }

  /** limits and apps are null when they could not be read. */
  private buildNodes(
    serviceId: number,
    roles: ScopeMatrixRoleRow[],
    limits: LimitType[] | null,
    apps: AppType[] | null
  ): PipelineNode[] {
    const granting = roles.filter(r =>
      SCOPE_VERBS.some(v => r.verbs[v] !== 'none')
    );
    const filtered = roles.filter(r =>
      SCOPE_VERBS.some(v => r.verbs[v] === 'filtered')
    );
    const keys = apps?.filter(app => app.isActive !== false);
    const everyone = limits?.find(l => appliesTo(l, serviceId));
    // Every key calls with a role, so a limit on one of them counts here too.
    const role = granting.find(({ roleId }) =>
      limits?.some(l => limitsRole(l, roleId))
    );
    const limit =
      everyone ?? limits?.find(l => role && limitsRole(l, role.roleId));

    const keysPath = ['/', ROUTES.API_CONNECTIONS, ROUTES.API_KEYS];
    const rolesPath = ['/', ROUTES.API_CONNECTIONS, ROUTES.ROLE_BASED_ACCESS];
    const limitsPath = ['/', ROUTES.API_SECURITY, ROUTES.RATE_LIMITING];
    const docsPath = ['/', ROUTES.API_CONNECTIONS, ROUTES.API_DOCS];

    const node = (
      kind: PipelineNodeKind,
      found: boolean | null,
      link: string[],
      detailParams?: Record<string, string | number>,
      addLink?: string[]
    ): PipelineNode => ({
      kind,
      light: found ? 'ok' : found === null || !addLink ? 'idle' : 'open',
      detailKey:
        found === null
          ? 'unknown'
          : `nodes.${kind}.${found ? 'detail' : 'empty'}`,
      detailParams,
      link,
      addLink: found === false ? addLink : undefined,
    });

    return [
      node(
        'key',
        keys ? keys.length > 0 : null,
        keysPath,
        { count: keys?.length ?? 0 },
        [...keysPath, ROUTES.CREATE]
      ),
      node(
        'role',
        granting.length > 0,
        granting.length === 1
          ? [...rolesPath, String(granting[0].roleId)]
          : rolesPath,
        { count: granting.length },
        [...rolesPath, ROUTES.CREATE]
      ),
      {
        ...node(
          'rate',
          limits ? !!limit : null,
          limit ? [...limitsPath, String(limit.id)] : limitsPath,
          limit
            ? {
                rate: limit.rate,
                period: limit.period,
                role: role?.roleName ?? '',
              }
            : undefined,
          [...limitsPath, ROUTES.CREATE]
        ),
        ...(limit && !everyone ? { detailKey: 'nodes.rate.role' } : {}),
      },
      // Rows and fields are narrowed inside a role.
      node('filter', filtered.length > 0, rolesPath, {
        count: filtered.length,
      }),
      node(
        'handler',
        true,
        this.serviceName ? [...docsPath, this.serviceName] : docsPath,
        { type: this.serviceType ?? '' }
      ),
    ];
  }
}

function limitsRole(limit: LimitType, roleId: number): boolean {
  return (
    limit.isActive !== false &&
    limit.type === 'instance.role' &&
    limit.roleId === roleId
  );
}

/** A limit for the whole instance or for this API. Limits for one user say
 *  nothing about everyone else's requests. */
function appliesTo(limit: LimitType, serviceId: number): boolean {
  if (limit.isActive === false) return false;
  return (
    limit.type === 'instance' ||
    limit.type === 'instance.each_user' ||
    (/^instance\.(each_user\.)?service$/.test(limit.type) &&
      limit.serviceId === serviceId)
  );
}
