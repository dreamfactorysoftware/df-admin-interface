import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  ViewContainerRef,
  inject,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import {
  MatSlideToggleChange,
  MatSlideToggleModule,
} from '@angular/material/slide-toggle';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { Observable, map, of, switchMap } from 'rxjs';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { ROUTES } from 'src/app/shared/types/routes';
import { confirmSemantic } from './df-semantic-confirm-dialog.component';
import {
  SemanticMcpServer,
  Translate,
  exposesService,
  overviewTotals,
  serverMessage,
} from './semantic-catalog';
import { SemanticCatalogApiService } from './semantic-catalog-api.service';

/** More servers than this are folded behind "Show all". */
const FOLD_ABOVE = 3;
/** Names spelled out when a switch reaches other databases. */
const NAMES_SHOWN = 5;

/**
 * Who gets this catalog: one switch per MCP server that serves the database,
 * or the way to a first server.
 */
@Component({
  selector: 'df-semantic-switches',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgIf,
    NgFor,
    RouterLink,
    MatButtonModule,
    MatDialogModule,
    MatSlideToggleModule,
    TranslocoPipe,
  ],
  templateUrl: './df-semantic-switches.component.html',
  styleUrls: ['./df-semantic-switches.component.scss'],
})
export class DfSemanticSwitchesComponent implements OnChanges {
  @Input({ required: true }) service = '';
  /** The running MCP servers that serve this database. */
  @Input({ required: true }) servers: SemanticMcpServer[] = [];
  /** A server's switch was saved. */
  @Output() switched = new EventEmitter<{ id: number; on: boolean }>();

  private api = inject(SemanticCatalogApiService);
  private cdr = inject(ChangeDetectorRef);
  private dialog = inject(MatDialog);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private snackbar = inject(DfSnackbarService);
  private transloco = inject(TranslocoService);
  private viewContainerRef = inject(ViewContainerRef);

  readonly mcpLink = `/${ROUTES.AI}/${ROUTES.AI_MCP}`;
  showAll = false;
  private saving = new Set<number>();

  private readonly t: Translate = (key, params) =>
    this.transloco.translate(`semanticCatalog.${key}`, params);

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['service']) this.showAll = false;
  }

  get shown(): SemanticMcpServer[] {
    return this.showAll ? this.servers : this.servers.slice(0, FOLD_ABOVE);
  }

  trackById = (_: number, s: SemanticMcpServer) => s.id;

  /** The button goes away, so focus moves on to the first switch it added. */
  unfold() {
    this.showAll = true;
    this.cdr.detectChanges();
    const switches =
      this.host.nativeElement.querySelectorAll<HTMLElement>('[role="switch"]');
    switches[FOLD_ABOVE]?.focus();
  }

  flip(server: SemanticMcpServer, event: MatSlideToggleChange) {
    const on = event.checked;
    const revert = () => (event.source.checked = !on);
    // The toggle stays enabled (a disabled one loses keyboard focus), so a
    // second flip before the first is saved is put back instead.
    if (this.saving.has(server.id)) {
      revert();
      return;
    }
    this.saving.add(server.id);
    this.agreed(server, on)
      .pipe(
        switchMap(ok =>
          ok
            ? this.api.setSemanticCatalog(server.id, on).pipe(map(() => true))
            : of(false)
        )
      )
      .subscribe({
        next: saved => {
          this.saving.delete(server.id);
          if (!saved) {
            revert();
            return;
          }
          this.switched.emit({ id: server.id, on });
          this.snackbar.openSnackBar(
            this.t(on ? 'switch.onToast' : 'switch.offToast', {
              server: server.label,
            }),
            'success'
          );
        },
        error: err => {
          this.saving.delete(server.id);
          revert();
          this.snackbar.openSnackBar(serverMessage(err, this.t), 'error');
        },
      });
  }

  /**
   * One switch covers every database the server serves. Ask only when that
   * changes what agents get from others, and name them. The counts are read
   * now: they may have changed since the page opened.
   */
  private agreed(server: SemanticMcpServer, on: boolean): Observable<boolean> {
    const here = this.service.toLowerCase();
    if (server.exposes?.every(name => name === here)) return of(true);
    return this.api.overview().pipe(
      switchMap(rows => {
        const others = rows
          .filter(
            r =>
              r.service.toLowerCase() !== here &&
              exposesService(server, r.service) &&
              overviewTotals(r).approved > 0
          )
          .map(r => r.label || r.service);
        if (!others.length) return of(true);
        if (this.dialog.openDialogs.length) return of(false);
        const way = on ? 'on' : 'off';
        return confirmSemantic(this.dialog, this.viewContainerRef, {
          title: this.t(`switch.${way}Title`, { server: server.label }),
          message: this.t(`switch.${way}Also`, {
            server: server.label,
            names: this.listed(others),
          }),
          confirm: this.t(`switch.${way}Confirm`),
        });
      })
    );
  }

  private listed(names: string[]): string {
    const rest = names.length - NAMES_SHOWN;
    return new Intl.ListFormat(this.transloco.getActiveLang(), {
      type: 'conjunction',
    }).format(
      rest > 1
        ? [
            ...names.slice(0, NAMES_SHOWN),
            this.t('switch.more', { count: rest }),
          ]
        : names
    );
  }
}
