import { AsyncPipe, NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { map } from 'rxjs';
import { MatButtonModule } from '@angular/material/button';
import { injectFacts } from './everything-facts';
import { DfPresentationService } from '../shared/services/df-presentation.service';
import { DfAuthService } from 'src/app/adf-user-management/services/df-auth.service';
import { DfServerAddressService } from '../shared/access/df-server-address.service';
import { DfCopyComponent } from '../shared/components/df-copy/df-copy.component';
import { DfThemeToggleComponent } from '../shared/components/df-theme-toggle/df-theme-toggle.component';
import { DfPaywallService } from '../shared/services/df-paywall.service';
import { DfSetupService } from '../shared/setup/df-setup.service';
import { DfSetupTextService } from '../shared/setup/setup-text.service';
import { DfSystemConfigDataService } from '../shared/services/df-system-config-data.service';
import { SECTIONS } from '../shared/shell/everything-map';
import { DfMayOpenService } from '../shared/shell/may-open.service';
import { ROUTES } from '../shared/types/routes';

interface Entry {
  path: string;
  link: string;
  /** Plain words, and the name it always had. */
  words: string;
  old: string;
  locked: boolean;
}

const DECIDERS = `/${ROUTES.API_SECURITY}/${ROUTES.DECIDERS}`;
const HEALTH = `/${ROUTES.SYSTEM_SETTINGS}/${ROUTES.HEALTH}`;
const PROFILE = `/${ROUTES.PROFILE}`;
/** Which groups stand below each other. */
const COLUMNS = [['data', 'limits'], ['callers', 'happens'], ['server']];

/** Every page there is for this person, by what it is for and by its usual
 *  name. */
@Component({
  selector: 'df-everything-page',
  standalone: true,
  imports: [
    AsyncPipe,
    DfCopyComponent,
    DfThemeToggleComponent,
    MatButtonModule,
    NgFor,
    NgIf,
    RouterLink,
    TranslocoPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-everything-page.component.html',
  styleUrls: ['./df-everything-page.component.scss'],
})
export class DfEverythingPageComponent {
  private may = inject(DfMayOpenService);
  private transloco = inject(TranslocoService);
  private paywall = inject(DfPaywallService);
  readonly presentation = inject(DfPresentationService);
  readonly auth = inject(DfAuthService);
  private host: HTMLElement = inject(ElementRef).nativeElement;
  private environment = toSignal(
    inject(DfSystemConfigDataService).environment$
  );
  /** The group an old overview address stands for. */
  private group = toSignal(
    inject(ActivatedRoute).data.pipe(map(data => data['group'] as string)),
    { initialValue: '' }
  );
  readonly find = toSignal(
    inject(ActivatedRoute).queryParamMap.pipe(map(q => q.get('find') ?? '')),
    { initialValue: '' }
  );

  readonly columns = computed(() =>
    COLUMNS.map(ids =>
      ids.flatMap(id => {
        const section = SECTIONS.find(one => one.id === id);
        const entries = section ? this.entries(section.path) : [];
        return entries.length ? [{ id, entries }] : [];
      })
    )
  );
  readonly fact = injectFacts();
  /** What was looked for: the one with exactly that name, else the first. */
  readonly best = computed(() => {
    const find = this.find().trim().toLowerCase();
    if (!find) return null;
    const hits = this.columns()
      .flat()
      .flatMap(({ entries }) => entries)
      .filter(entry => this.hit(entry));
    return (
      hits.find(({ words, old }) =>
        [words, old].some(name => name.toLowerCase() === find)
      ) ??
      hits[0] ??
      null
    );
  });
  readonly title = computed(() => {
    const best = this.best();
    if (best) {
      return best.old === best.words
        ? best.words
        : this.transloco.translate('everything.found', {
            words: best.words,
            name: best.old,
          });
    }
    const find = this.find().trim();
    return find
      ? this.transloco.translate('everything.notFound', { find })
      : this.transloco.translate('nav.everything.header');
  });
  private setup = inject(DfSetupService);
  private text = inject(DfSetupTextService);
  /** There is something to say: known to administrators only. */
  readonly forAgent = computed(() => !!this.setup.state());
  readonly setupText = () => this.text.forAgent();
  readonly profile = this.entry(PROFILE, PROFILE, 'nav.profile.header');

  constructor() {
    const address = inject(DfServerAddressService);
    // The text to copy has the address others use.
    effect(() => {
      if (this.forAgent()) untracked(() => address.load().subscribe());
    });
    effect(() => {
      const group = this.group();
      if (!group || !this.columns().length) return;
      setTimeout(() => {
        const head = this.host.querySelector<HTMLElement>(`#group-${group}`);
        // The headline stays where the group is in view already.
        if ((head?.getBoundingClientRect().top ?? 0) > innerHeight * 0.75) {
          head?.scrollIntoView({ block: 'start' });
        }
        head?.focus({ preventScroll: true });
      });
    });
  }

  /** Whether the text from the address names it. */
  hit({ words, old }: Entry): boolean {
    const find = this.find().trim().toLowerCase();
    return !!find && `${words} ${old}`.toLowerCase().includes(find);
  }

  asked(id: string): boolean {
    return this.group() === id;
  }

  testId = (path: string) => `nav-${path.slice(1).replace(/\//g, '-')}`;
  byPath = (_: number, { path }: Entry) => path;
  byId = (_: number, { id }: { id: string }) => id;
  byPlace = (index: number) => index;

  private entries(group: string): Entry[] {
    const pages = this.may
      .pagesOf(group)
      .map(({ path, linkPath }) =>
        this.entry(
          path,
          linkPath ?? path,
          `nav.${path.slice(1).replace(/\//g, '.')}.nav`
        )
      );
    if (group === `/${ROUTES.SYSTEM_SETTINGS}` && this.may.mayOpen(HEALTH)) {
      pages.unshift(
        this.entry(HEALTH, HEALTH, 'nav.system-settings.health.nav')
      );
    }
    const contacts = this.environment()?.platform?.rules?.contacts;
    return group === `/${ROUTES.ADMIN_SETTINGS}` &&
      contacts &&
      this.may.mayOpen(DECIDERS)
      ? [
          ...pages,
          this.entry(DECIDERS, DECIDERS, 'nav.api-security.deciders.nav'),
        ]
      : pages;
  }

  private entry(path: string, link: string, usual: string): Entry {
    const last = path.split('/').pop() ?? '';
    const known = (key: string) => {
      const text = this.transloco.translate(key);
      return text === key ? '' : text;
    };
    const old =
      known(`everything.old.${last}`) || this.transloco.translate(usual);
    return {
      path,
      link,
      words: known(`everything.words.${last}`) || old,
      old,
      locked: this.paywall.isFeatureLocked(
        path,
        this.environment()?.platform?.license ?? 'OPEN SOURCE'
      ),
    };
  }
}
