import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnInit,
  Output,
  SimpleChanges,
} from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { Subscription } from 'rxjs';
import { DfErrorDetailComponent } from 'src/app/shared/components/df-error-detail/df-error-detail.component';
import {
  ServiceHealth,
  ServiceHealthLevel,
  ServiceHealthRule,
} from 'src/app/shared/types/service';
import { AppError } from 'src/app/shared/utilities/app-error';
import {
  DfServiceProbeService,
  ProbeState,
} from '../df-manage-services/df-service-probe.service';
import { DfServiceHealthService } from '../df-manage-services/df-service-health.service';

/**
 * What is wrong with this service, on the page where it can be fixed: does its
 * connection answer (asked here, since nothing re-checks one after creation),
 * and can any role reach it. A type that has no connection check, or a service
 * without findings, takes no room.
 */
@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-service-health-panel',
  templateUrl: './df-service-health-panel.component.html',
  styleUrls: ['./df-service-health-panel.component.scss'],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, NgFor, RouterLink, TranslocoPipe, DfErrorDetailComponent],
})
export class DfServiceHealthPanelComponent implements OnInit, OnChanges {
  /** Service being edited. No id (create flow) renders nothing. */
  @Input() serviceId?: number | null;
  @Input() serviceName = '';
  /** Route group ('Database', 'File', ...); selects the probe endpoint. */
  @Input() serviceGroup?: string | null;
  /** One that costs money for each use is not asked by itself. */
  @Input() serviceType = '';
  /** One that is switched off cannot answer, so it is not asked. */
  @Input() active = true;
  /** Opt-in flag; only set when the service explicitly carries it. */
  @Input() deprecated?: boolean;
  /** The page already shows whether a role reaches this service. */
  @Input() connectionOnly = false;
  /** The page shows by itself that the connection works. */
  @Input() findingsOnly = false;
  @Output() probed = new EventEmitter<ProbeState | 'idle'>(true);

  health?: ServiceHealth;
  /** 'idle' only until an id arrives; every other state comes from the shared
   * probe service, which the Services list uses too. */
  probe: ProbeState | 'idle' = 'idle';
  /** Kept as the normalized AppError, not a string, so df-error-detail can
   * offer the status, the request and the (DSN-scrubbed) raw body. */
  probeError: AppError | null = null;

  constructor(
    private healthService: DfServiceHealthService,
    private probeService: DfServiceProbeService,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.score();
    this.runProbe();
  }

  ngOnChanges(changes: SimpleChanges): void {
    // The details page fills serviceData in after its resolver settles, so the
    // inputs can arrive later than the first render.
    if (changes['serviceId'] || changes['deprecated'] || changes['active']) {
      this.score();
    }
    if (
      changes['serviceId'] ||
      changes['serviceName'] ||
      changes['active'] ||
      changes['serviceGroup']
    ) {
      this.runProbe();
    }
  }

  /** Worst of the two signals. A failed connection outranks anything derived. */
  get level(): ServiceHealthLevel {
    if (this.probe === 'failed') {
      return 'danger';
    }
    return this.health?.level ?? 'success';
  }

  get rules(): ServiceHealthRule[] {
    const rules = this.health?.rules ?? [];
    return this.connectionOnly ? rules.filter(r => r.id !== 'noAccess') : rules;
  }

  /** True while there is something to fix rather than one line. */
  get hasFindings(): boolean {
    return this.probe === 'failed' || !!this.rules.length;
  }

  trackRule = (_: number, rule: ServiceHealthRule) => rule.id;

  /** Ask again, after the settings changed. */
  recheck(): void {
    this.probeService.refresh(this.serviceName);
    this.runProbe();
  }

  private score(): void {
    if (!this.serviceId) {
      this.health = undefined;
      return;
    }
    const id = this.serviceId;
    this.healthService
      .getContext()
      .pipe(untilDestroyed(this))
      .subscribe(context => {
        // Guard against a context that resolves after the input changed again.
        if (this.serviceId !== id) {
          return;
        }
        this.health = this.healthService.derive(
          {
            id,
            name: this.serviceName,
            active: this.active,
            deprecated: this.deprecated,
          } as any,
          context
        );
        this.cdr.markForCheck();
      });
  }

  private asked?: Subscription;

  private runProbe(): void {
    this.asked?.unsubscribe();
    if (!this.serviceId || !this.serviceName || !this.active) {
      this.probe = 'idle';
      return;
    }
    const name = this.serviceName;
    this.probeError = null;
    this.asked = this.probeService
      .probe(name, this.serviceGroup, this.serviceType)
      .pipe(untilDestroyed(this))
      .subscribe(result => {
        // Guard against a verdict that lands after the inputs moved on.
        if (this.serviceName !== name) {
          return;
        }
        this.probe = result.state;
        this.probeError = result.error ?? null;
        this.probed.emit(result.state);
        this.cdr.markForCheck();
      });
  }
}
