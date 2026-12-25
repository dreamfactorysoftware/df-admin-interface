import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  OnInit,
  ViewChild,
  inject,
} from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { A11yModule } from '@angular/cdk/a11y';
import { OverlayRef } from '@angular/cdk/overlay';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { DfAuthService } from 'src/app/adf-user-management/services/df-auth.service';
import {
  ActionRegistryService,
  PaletteGroup,
  PaletteItem,
} from '../../services/action-registry.service';
import { AppUpdateService } from '../../services/app-update.service';
import { DfPresentationService } from '../../services/df-presentation.service';
import { DfThemeService, ThemeMode } from '../../services/df-theme.service';
import { Nav } from '../../types/nav';
import { ROUTES } from '../../types/routes';
import { PaletteCommand, mergeResults, navEntries } from './palette-index';

/** Cmd/Ctrl-K: every sidebar page, the APIs, roles and keys of this instance,
 *  and the actions that have no page. */
@UntilDestroy()
@Component({
  selector: 'df-command-palette',
  templateUrl: './df-command-palette.component.html',
  styleUrls: ['./df-command-palette.component.scss'],
  standalone: true,
  imports: [
    A11yModule,
    ReactiveFormsModule,
    NgFor,
    NgIf,
    MatIconModule,
    TranslocoPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DfCommandPaletteComponent implements OnInit {
  private registry = inject(ActionRegistryService);
  private router = inject(Router);
  private transloco = inject(TranslocoService);
  private theme = inject(DfThemeService);
  private presentation = inject(DfPresentationService);
  private update = inject(AppUpdateService);
  private auth = inject(DfAuthService);
  private cdr = inject(ChangeDetectorRef);

  /** Set by the opener right after the portal attaches. */
  overlayRef?: OverlayRef;
  /** Page in view when the palette opened; decides the suggestions. */
  currentUrl = '/';
  nav: readonly Nav[] = [];

  @ViewChild('searchInput', { static: true })
  searchInput!: ElementRef<HTMLInputElement>;
  @ViewChild('list') list?: ElementRef<HTMLElement>;

  search = new FormControl('', { nonNullable: true });
  groups: PaletteGroup[] = [];
  active?: PaletteItem;

  private flat: PaletteItem[] = [];
  private pages: PaletteItem[] = [];
  private commands: PaletteCommand[] = [];

  ngOnInit(): void {
    this.pages = navEntries(this.nav, key => this.transloco.translate(key));
    this.commands = this.buildCommands();
    this.render();
    // An API created a moment ago is found too; until then the last list.
    this.registry
      .refresh()
      .pipe(untilDestroyed(this))
      .subscribe(() => this.render(true));
    this.search.valueChanges
      .pipe(untilDestroyed(this))
      .subscribe(() => this.render());
    queueMicrotask(() => this.searchInput.nativeElement.focus());
  }

  private render(keepActive = false): void {
    const query = this.search.value.trim().toLowerCase();
    this.groups = query
      ? mergeResults(
          this.registry.query(query),
          this.pages,
          this.commands,
          query
        )
      : this.registry.emptyState(this.currentUrl).map(group => ({
          ...group,
          items: group.items.map(item => this.asInSidebar(item)),
        }));
    this.flat = this.groups.flatMap(group => group.items);
    const same = keepActive && this.flat.find(i => i.id === this.active?.id);
    this.active = same || this.flat[0];
    this.cdr.markForCheck();
  }

  /** A page picked earlier may have another name by now. */
  private asInSidebar(item: PaletteItem): PaletteItem {
    const page =
      item.kind === 'doc' && this.pages.find(p => p.path === item.path);
    return page
      ? { ...item, label: page.label, sublabel: page.sublabel }
      : item;
  }

  private buildCommands(): PaletteCommand[] {
    const t = (key: string) => this.transloco.translate(key);
    const command = (id: string, run: () => void, label?: string) => ({
      id: `command.${id}`,
      kind: 'action' as const,
      label: label ?? t(`commandPalette.commands.${id}`),
      path: '',
      keywords: t(`commandPalette.keywords.${id}`),
      run,
    });
    const modes: ThemeMode[] = ['light', 'dark', 'system'];
    return [
      command('cleanReload', () => void this.update.clearAndReload()),
      ...modes.map(mode => ({
        ...command(
          'theme',
          () => {
            this.theme.setPhosphorMode(false);
            this.theme.setMode(mode);
          },
          `${t('theme.label')}: ${t(`theme.${mode}`)}`
        ),
        id: `command.theme.${mode}`,
      })),
      command(
        'presentation',
        () => this.presentation.toggle(),
        t('presentation.toggle')
      ),
      {
        ...command('profile', () => undefined, t('nav.profile.header')),
        path: `/${ROUTES.PROFILE}`,
        run: undefined,
      },
      command('logout', () => this.auth.logout(), t('nav.logout.header')),
    ];
  }

  onKeydown(event: KeyboardEvent): void {
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        event.preventDefault();
        this.move(event.key === 'ArrowDown' ? 1 : -1);
        break;
      case 'Enter':
        if (this.active && event.target === this.searchInput.nativeElement) {
          event.preventDefault();
          this.run(this.active);
        }
        break;
      case 'Escape':
        event.preventDefault();
        this.close();
        break;
    }
  }

  private move(step: 1 | -1): void {
    const count = this.flat.length;
    if (!count) return;
    const at = this.active ? this.flat.indexOf(this.active) : -1;
    this.active = this.flat[(at + step + count) % count];
    this.list?.nativeElement
      .querySelector(`[id="${this.optionId(this.active)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }

  run(item: PaletteCommand): void {
    this.close();
    if (item.run) {
      item.run();
      return;
    }
    this.registry.pushRecent(item);
    this.router.navigateByUrl(item.path);
  }

  close(): void {
    this.overlayRef?.dispose();
  }

  optionId(item: PaletteItem): string {
    return `palette-${item.id}`;
  }

  trackByGroup = (_: number, group: PaletteGroup) => group.labelKey;
  trackByItem = (_: number, item: PaletteItem) => item.id;
}
