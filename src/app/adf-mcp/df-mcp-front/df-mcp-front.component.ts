/** The top of an agent's page: what it gets, in one sentence, and the one
 *  thing one has to find at once: to stop it. */
import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { TranslocoService, provideTranslocoScope } from '@ngneat/transloco';
import { catchError, map, of, startWith, switchMap } from 'rxjs';
import { DfRulesService } from 'src/app/shared/rules/df-rules.service';
import { costsPerUse } from 'src/app/shared/rules/charged';
import { DfSentenceComponent } from 'src/app/shared/rules/df-sentence.component';
import { Say, Word, sayOf } from 'src/app/shared/rules/say';
import { Mark, markOf } from 'src/app/shared/rules/sentence';
import { DfBackComponent } from 'src/app/shared/shell/df-back.component';
import {
  BackTo,
  DfPageNameService,
} from 'src/app/shared/shell/df-page-name.service';
import { ROUTES } from 'src/app/shared/types/routes';
import {
  adminGetsReal,
  adminReach,
  adminText,
  savedApis,
} from '../mcp-context.service';
import { headlineOf, ruleThrough } from '../mcp-headline';
import { reachOf, reachSentence } from '../mcp-reach';
import { McpEditorStore } from '../mcp-store';

@Component({
  selector: 'df-mcp-front',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgIf,
    MatButtonModule,
    RouterLink,
    DfBackComponent,
    DfSentenceComponent,
  ],
  providers: [provideTranslocoScope('rules')],
  templateUrl: './df-mcp-front.component.html',
  styleUrls: ['./df-mcp-front.component.scss'],
})
export class DfMcpFrontComponent {
  private rules = inject(DfRulesService);
  private transloco = inject(TranslocoService);

  private from = signal<McpEditorStore | null>(null);
  /** The store is no signal; the page says when something in it is new. */
  private version = signal(0);
  @Input({ required: true }) set store(store: McpEditorStore) {
    this.from.set(store);
  }
  @Input() set changed(version: number) {
    this.version.set(version);
  }
  /** "today 14:56 by you" */
  @Input() stopped = '';
  @Output() switchServer = new EventEmitter<void>();

  readonly page = inject(DfPageNameService);
  readonly above: BackTo = {
    key: 'nav.agents.header',
    path: `/${ROUTES.AGENTS}`,
  };

  private say = toSignal(
    this.transloco.langChanges$.pipe(
      startWith(this.transloco.getActiveLang()),
      switchMap(lang => this.transloco.load(`rules/${lang}`)),
      map(() => sayOf(this.transloco)),
      catchError(() => of(null))
    ),
    { initialValue: null as Say | null }
  );

  private now = computed(() => {
    this.version();
    const store = this.from();
    return store
      ? {
          store,
          label: store.service.label || store.service.name,
          on: store.service.isActive,
          system: store.isSystemMcp,
          apis: savedApis(store),
          cfg: store.savedCfg,
        }
      : null;
  });
  readonly label = computed(() => this.now()?.label ?? '');
  readonly on = computed(() => this.now()?.on ?? true);

  private who = computed(() => this.from()?.who() ?? null);

  private rule = computed(() => {
    const [now, who, book, say] = [
      this.now(),
      this.who(),
      this.rules.book(),
      this.say(),
    ];
    if (!now || !book || !say || !who?.roleId || !now.apis.length) return null;
    return headlineOf(book, who.roleId, now.apis, now.cfg, now.label, say);
  });

  /** Its headline names the tables. A database that sends a bill for each use
   *  is not asked for them. */
  private readonly names = effect(
    () => {
      const book = this.rules.book();
      for (const { name } of this.now()?.apis ?? []) {
        const api = book?.api(name);
        if (api && !costsPerUse(api))
          untracked(() => this.rules.readTables(api));
      }
    },
    { allowSignalWrites: true }
  );

  /** Which tables it does not read, where the headline names the others. */
  readonly leaves = computed(() =>
    this.on() ? (this.rule()?.leaves ?? '') : ''
  );

  /** The rules, else what the roles say; before that, its name alone. */
  readonly words = computed((): Word[] => {
    const now = this.now();
    if (!now) return [];
    if (!now.on) return [{ text: `${now.label} is stopped` }];
    if (now.system) return [{ text: `${now.label} manages this server` }];
    const rule = this.rule();
    if (rule) return rule.words;
    const [who, context] = [this.who(), this.from()?.context()];
    const reading = this.rules.state() === 'loading' || !this.say();
    if (!who || !context || (reading && who.roleId)) {
      return [{ text: now.label }];
    }
    const said = reachSentence(
      now.label,
      reachOf(now.cfg, now.apis, who.rows, context.tables, context.unasked)
    );
    return [{ text: said.replace(/\.$/, '') }];
  });

  /** Which personal data comes as it is, before anything is copied. */
  readonly values = computed(() =>
    this.on() ? (this.rule()?.values ?? '') : ''
  );

  /** What this page itself just tried comes before what the server tried. */
  readonly mark = computed((): Mark | null => {
    const [now, who, say, book] = [
      this.now(),
      this.who(),
      this.say(),
      this.rules.book(),
    ];
    if (!now?.on || now.system || !who) return null;
    // What stands there is what it had, and gets again.
    if (who.stopped) return { tone: 'no', word: 'key stopped' };
    const tried = this.from()?.tried();
    if (tried?.who === who.id) {
      const at = tried.at.toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
      });
      return tried.state === 'ok'
        ? { tone: 'on', word: `tried ${at}` }
        : {
            tone: 'no',
            word:
              tried.state === 'refused' ? `refused ${at}` : `no answer ${at}`,
          };
    }
    if (!say || !book || !who.roleId || now.apis.length !== 1) return null;
    const api = book.api(now.apis[0].name);
    const rule =
      api && ruleThrough(book, who.roleId, api, now.apis[0], now.cfg);
    // Undecided columns are in the sentence below it.
    const mark = rule ? markOf(rule, say) : null;
    return mark?.tone === 'no' ? mark : null;
  });

  /** Whoever signs in as an administrator gets more than the sentence says. */
  readonly unless = computed(() => {
    const [now, who] = [this.now(), this.who()];
    const context = this.from()?.context();
    if (!now?.on || now.system || !who?.roleId || !context) return '';
    const more =
      reachSentence('It', adminReach(now.store, context)) !==
      reachSentence(
        'It',
        reachOf(now.cfg, now.apis, who.rows, context.tables, context.unasked)
      );
    const real = !!this.rule()?.covers && adminGetsReal(now.store, context);
    return more || real ? adminText(now.store, context) : '';
  });
}
