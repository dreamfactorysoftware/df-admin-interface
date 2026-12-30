import { Clipboard } from '@angular/cdk/clipboard';
import { Location, NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { Meta } from '@angular/platform-browser';
import { ActivatedRoute } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { developerText } from '../adf-apps/df-key-panel/developer-text';
import { sampleCall } from '../adf-apps/df-key-panel/sample-call';
import { inText } from '../shared/calls/when';
import { curlFor } from '../shared/access/give-access.logic';
import { API_KEY_HEADER } from '../shared/constants/http-headers';
import { BASE_URL } from '../shared/constants/urls';
import { DfNamedComponent } from '../shared/components/df-named/df-named.component';
import { DfArrivesComponent } from '../shared/access/df-arrives.component';
import { barWidth } from '../shared/access/what-arrives';
import { DfMarkComponent } from '../shared/rules/df-mark.component';
import { timeText } from '../shared/rules/sentence';
import { DfUserDataService } from '../shared/services/df-user-data.service';
import { ROUTES } from '../shared/types/routes';
import { parseDfDate } from '../shared/utilities/access-usage';
import { saveRawAsFile } from '../shared/utilities/file';
import { maskSecretsIn } from '../shared/utilities/mask';
import { DfLinkFrameComponent } from './df-link-frame.component';
import { NoKey, openKey } from './open-key';
import { OpenedKey, accessOf } from './opened-key';
import { Said, fileName, headline, samplesOf, wasTried } from './receiver';

/** Lines of a table before the rest is asked for. */
const MOST_FIELDS = 14;
const PERIODS = ['minute', 'hour', 'day', '7-day', '30-day'];

/**
 * Where a link leads that shows a key once. For people without an account:
 * nothing around it, nothing to sign in to. What the key may do stands first,
 * with a few rows as it gets them; the key itself waits for a press, as others
 * may look at the screen. It is on this page only.
 */
@Component({
  selector: 'df-key-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    MatButtonModule,
    TranslocoPipe,
    DfArrivesComponent,
    DfLinkFrameComponent,
    DfMarkComponent,
    DfNamedComponent,
  ],
  templateUrl: './df-key-page.component.html',
  styleUrls: ['./df-key-page.component.scss'],
})
export class DfKeyPageComponent {
  private clipboard = inject(Clipboard);
  private location = inject(Location);
  private transloco = inject(TranslocoService);
  private user = inject(DfUserDataService);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private token = '';

  readonly busy = signal(false);
  readonly key = signal<OpenedKey | null>(null);
  readonly wrong = signal<NoKey | null>(null);
  readonly copied = signal<ReadonlySet<'key' | 'text'>>(new Set());
  readonly notCopied = signal(false);
  /** The key stands on the screen. */
  readonly shown = signal(false);
  readonly saved = signal(false);
  readonly openedAt = signal('');
  /** Tables whose lines are all shown. */
  readonly whole = signal<ReadonlySet<string>>(new Set());
  readonly most = MOST_FIELDS;
  /** Another try can help. */
  readonly again = signal(false);
  private waiting?: ReturnType<typeof setTimeout>;

  readonly wrongText = computed(() => {
    const wrong = this.wrong();
    if (!wrong) return '';
    const at = parseDfDate(wrong.at);
    return this.transloco.translate(`keyPage.wrong.${wrong.why}`, {
      at: at ? inText(at) : '',
      by: wrong.by ?? this.transloco.translate('keyPage.someone'),
      seconds: wrong.seconds,
    });
  });

  private say = ({ key, params }: Said): string =>
    this.transloco.translate(`keyPage.${key}`, params);

  /** "You read claims and members and change nothing" */
  readonly headline = computed(() => {
    const key = this.key();
    const said = key && headline(key);
    return said ? this.say(said) : '';
  });
  readonly tried = computed(() => {
    const key = this.key();
    return !!key && wasTried(key);
  });
  readonly samples = computed(() => {
    const key = this.key();
    return key
      ? samplesOf(key).map(sample => ({
          ...sample,
          notes: sample.notes.map(this.say),
        }))
      : [];
  });
  readonly limits = computed(() =>
    (this.key()?.limits ?? [])
      .filter(({ per }) => PERIODS.includes(per))
      .map(({ calls, per }) =>
        this.say({
          key: `limit.${per}`,
          params: { calls: calls.toLocaleString('en-US') },
        })
      )
      .join(' ')
  );
  /** Up to the name of the API, where there is only one. */
  readonly address = computed(() => {
    const names = new Set(this.key()?.can.map(({ service }) => service) ?? []);
    const [only] = names;
    return `${window.location.origin}${BASE_URL}${names.size === 1 && only ? `/${only}` : ''}`;
  });
  readonly file = computed(() => {
    const key = this.key();
    return key?.openapi ? fileName(key.name) : '';
  });

  readonly text = computed(() => {
    const key = this.key();
    if (!key) return '';
    const baseUrl = `${window.location.origin}${BASE_URL}`;
    const access = accessOf(key);
    const ids = key.can.map(({ service }) => service);
    const call = sampleCall(
      access.rows.map(row => ({
        ...row,
        serviceId: row.service === null ? null : ids.indexOf(row.service) + 1,
      })),
      key.can.flatMap(({ service, type }) =>
        service === null
          ? []
          : [{ id: ids.indexOf(service) + 1, name: service, type: type ?? '' }]
      )
    );
    return developerText(
      {
        name: key.name,
        apiKey: key.api_key,
        baseUrl,
        access,
        active: key.active,
        codes: null,
        command: call
          ? curlFor(`${baseUrl}/${call}`, API_KEY_HEADER, key.api_key)
          : '',
      },
      (name, params) => this.transloco.translate(name, params)
    );
  });
  /** The key stands above it once already. */
  readonly shownText = computed(() =>
    maskSecretsIn(this.text(), [this.key()?.api_key ?? ''])
  );

  constructor() {
    const meta = inject(Meta);
    const tag = meta.addTag({ name: 'referrer', content: 'no-referrer' }, true);
    inject(DestroyRef).onDestroy(() => {
      if (tag) meta.removeTagElement(tag);
      clearTimeout(this.waiting);
    });
    inject(ActivatedRoute)
      .paramMap.pipe(takeUntilDestroyed())
      .subscribe(params => {
        this.token = params.get('token') ?? '';
        clearTimeout(this.waiting);
        this.key.set(null);
        this.shown.set(false);
        this.saved.set(false);
        this.copied.set(new Set());
        this.again.set(!!this.token);
        this.wrong.set(this.token ? null : { why: 'empty' });
      });
  }

  /** The press that uses the link up. */
  async show(): Promise<void> {
    if (this.busy() || !this.token) return;
    const { token } = this;
    this.busy.set(true);
    this.wrong.set(null);
    const answer = await openKey(token, this.user.token || null);
    this.busy.set(false);
    // Another link was opened in the meantime.
    if (token !== this.token) return;
    if ('api_key' in answer) {
      this.openedAt.set(timeText(new Date().toISOString()));
      this.key.set(answer);
    } else {
      this.wrong.set(answer);
      const { why, seconds = 0 } = answer;
      this.again.set(why === 'lost');
      if (why === 'wait') {
        this.waiting = setTimeout(() => this.again.set(true), seconds * 1000);
      }
      if (why === 'wait' || why === 'lost') return;
    }
    // It is used up, and has no place in the history of the browser.
    this.token = '';
    this.location.replaceState(`/${ROUTES.KEY_LINK}`);
    // The button is gone.
    setTimeout(() =>
      this.host.nativeElement.querySelector<HTMLElement>('h1')?.focus()
    );
  }

  copy(what: 'key' | 'text'): void {
    const text = what === 'key' ? this.key()?.api_key : this.text();
    const done = !!text && this.clipboard.copy(text);
    this.notCopied.set(!done);
    if (done) this.copied.update(all => new Set([...all, what]));
  }

  /** The file names the server only by a path, and it is opened elsewhere. */
  save(): void {
    const { openapi } = this.key() ?? {};
    if (!openapi) return;
    const file = {
      ...openapi,
      servers: [{ url: `${window.location.origin}${BASE_URL}` }],
    };
    saveRawAsFile(JSON.stringify(file, null, 2), this.file(), 'json');
    this.saved.set(true);
  }

  showAll(table: string): void {
    this.whole.update(all => new Set([...all, table]));
  }

  /** Nobody can open the page again, so leaving without the key asks once. */
  @HostListener('window:beforeunload', ['$event'])
  leaving(event: BeforeUnloadEvent): void {
    if (this.key() && !this.shown() && !this.copied().size) {
      event.preventDefault();
      event.returnValue = true;
    }
  }

  readonly barWidth = barWidth;
  byIndex = (index: number): number => index;
}
