import { Clipboard } from '@angular/cdk/clipboard';
import { NgComponentOutlet, NgFor, NgIf } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  OnChanges,
  OnInit,
  Output,
  SimpleChanges,
  Type,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { TranslocoPipe, provideTranslocoScope } from '@ngneat/transloco';
import {
  EMPTY,
  Observable,
  catchError,
  exhaustMap,
  filter,
  finalize,
  fromEvent,
  map,
  merge,
  of,
  switchMap,
  take,
  timer,
} from 'rxjs';
import { DfServerAddressService } from '../access/df-server-address.service';
import { inText } from '../calls/when';
import { DfPeopleService } from '../rules/people.service';
import { parseDfDate } from '../utilities/access-usage';
import { normalizeError } from '../utilities/app-error';
import {
  DfKeyLinksService,
  LINK_TIMES,
  LinkAbout,
  LinkTime,
  MOST_WHOM,
  NewKeyLink,
} from './df-key-links.service';

/** How often to look whether a link that left was opened. */
const LOOK_MS = 10_000;

/**
 * Hands a key over by a link that shows it once, to one person. The address is
 * on this page only; it goes when the page or the key does. The page around it
 * asks for the address others use; here stands that a link lacks it.
 */
@Component({
  selector: 'df-key-link',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [provideTranslocoScope('keyPage')],
  imports: [
    NgFor,
    NgIf,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    NgComponentOutlet,
    TranslocoPipe,
  ],
  template: `
    <!-- For one person: said before there is a link. -->
    <p *ngIf="!link() && !opened()" data-testid="key-link-what">
      {{ 'keyLink.what' | transloco }}
    </p>
    <code *ngIf="link()" data-testid="key-link-address">{{ address() }}</code>
    <div *ngIf="!link() && (names() || mails())" class="row">
      <mat-form-field
        *ngIf="names()"
        class="whom"
        appearance="outline"
        subscriptSizing="dynamic">
        <mat-label>{{ 'keyLink.whom' | transloco }}</mat-label>
        <input
          #name
          matInput
          autocomplete="off"
          data-testid="key-link-for"
          [attr.maxlength]="longest"
          [value]="whom()"
          (input)="whom.set(name.value)" />
      </mat-form-field>
      <mat-form-field
        *ngIf="mails()"
        class="whom"
        appearance="outline"
        subscriptSizing="dynamic">
        <mat-label>{{ 'keyLink.mail' | transloco }}</mat-label>
        <input
          #to
          matInput
          type="email"
          autocomplete="off"
          data-testid="key-link-mail"
          [value]="mail()"
          (input)="mail.set(to.value)" />
      </mat-form-field>
    </div>
    <label *ngIf="!link() && page()" class="rows"
      ><input
        type="checkbox"
        data-testid="key-link-rows"
        [checked]="rows()"
        (change)="rows.set(!rows())" />{{ 'keyPage.make.rows' | transloco }}
    </label>
    <!-- What showing rows can cost. -->
    <ng-container *ngIf="!link() && page() && rows()"
      ><ng-content select="[costs]"></ng-content
    ></ng-container>
    <div class="row">
      <mat-form-field
        *ngIf="!link()"
        appearance="outline"
        subscriptSizing="dynamic">
        <mat-label>{{ 'keyLink.time' | transloco }}</mat-label>
        <mat-select
          data-testid="key-link-time"
          [value]="time()"
          (selectionChange)="time.set($event.value)">
          <mat-select-trigger>{{
            'keyLink.times.' + time() | transloco
          }}</mat-select-trigger>
          <mat-option *ngFor="let item of times" [value]="item">{{
            'keyLink.times.' + item | transloco
          }}</mat-option>
        </mat-select>
      </mat-form-field>
      <!-- One button for both, so the focus stays when the link is there. -->
      <button
        *ngIf="primary && !out(); else secondary"
        mat-flat-button
        color="primary"
        type="button"
        [attr.data-testid]="link() ? 'key-link-copy' : 'key-link-make'"
        [attr.aria-disabled]="busy() || null"
        (click)="link() ? copy() : make()">
        {{ says() | transloco }}
      </button>
      <ng-template #secondary>
        <button
          mat-stroked-button
          type="button"
          [attr.data-testid]="link() ? 'key-link-copy' : 'key-link-make'"
          [attr.aria-disabled]="busy() || null"
          (click)="link() ? copy() : make()">
          {{ says() | transloco }}
        </button>
      </ng-template>
      <button
        *ngIf="link() && canShare && shares"
        mat-stroked-button
        type="button"
        data-testid="key-link-share"
        (click)="share()">
        {{ 'keyLink.share' | transloco }}
      </button>
      <button
        *ngIf="link() || opened()"
        mat-button
        type="button"
        data-testid="key-link-more"
        [attr.aria-disabled]="busy() || null"
        (click)="another()">
        {{ 'keyLink.more' | transloco }}
      </button>
      <button
        *ngIf="!link() && page()"
        mat-button
        type="button"
        data-testid="key-link-preview"
        [attr.aria-expanded]="!!preview()"
        (click)="togglePreview()">
        {{
          (preview() ? 'keyLink.previewHide' : 'keyLink.preview') | transloco
        }}
      </button>
      <ng-content></ng-content>
    </div>
    <p
      *ngIf="link() && server.onlyHere()"
      class="wrong"
      data-testid="key-link-only-here">
      {{ 'keyLink.onlyHere' | transloco: { page: here } }}
    </p>
    <ng-container *ngIf="!link() && preview() as shown">
      <ng-container
        *ngComponentOutlet="
          shown;
          inputs: { keyId, rows: rows() }
        "></ng-container
    ></ng-container>
    <p role="status" data-testid="key-link-says">
      <ng-container *ngIf="opened() as at; else closed">{{
        'keyLink.opened' | transloco: { at }
      }}</ng-container>
      <ng-template #closed>{{
        (link() ? 'keyLink.' + (out() ?? (mailed() ? 'mailed' : 'made')) : '')
          | transloco: { until: until(), mail: mailed() }
      }}</ng-template>
      &ngsp;<ng-container *ngIf="link() && kept() as name">{{
        'keyLink.for' | transloco: { name }
      }}</ng-container>
    </p>
    <p *ngIf="wrong() as text" role="alert" class="wrong">
      {{ text | transloco }}<i class="df-square no" aria-hidden="true"></i>
    </p>
  `,
  styles: [
    `
      :host {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--df-gap-control);
      }
      .row {
        display: flex;
        flex-wrap: wrap;
        /* The label of the field stands above the line of the buttons. */
        align-items: flex-end;
        gap: var(--df-gap-control);
      }
      mat-form-field {
        width: var(--df-field-s);
      }
      .whom {
        flex: 1 1 var(--df-field-s);
        max-width: var(--df-field-l);
      }
      code {
        overflow-wrap: anywhere;
      }
      p {
        margin: 0;
        color: var(--df-text-2);
      }
      .rows {
        display: flex;
        align-items: center;
        gap: var(--df-gap-control);
      }
      .wrong {
        color: var(--df-text);
      }
    `,
  ],
})
export class DfKeyLinkComponent implements OnChanges, OnInit {
  @Input({ required: true }) keyId!: number;
  /** What the link was made for: with another one it is of no use. */
  @Input() secret = '';
  /** Handing over is what the person came for. */
  @Input() primary = false;
  /** False beside a button that shares more than the link. */
  @Input() shares = true;
  /** Who is known to get it. */
  @Input() set person(person: { name: string; email: string } | null) {
    this.whom.set(person?.name ?? '');
    this.mail.set(person?.email ?? '');
  }
  /** The link is what was copied last. */
  @Input() copied = false;
  /** It left this page. */
  @Output() sent = new EventEmitter<'copied' | 'shared'>();
  /** The address of the link on this page; empty while there is none. */
  @Output() made = new EventEmitter<string>();

  private links = inject(DfKeyLinksService);
  private people = inject(DfPeopleService);
  readonly server = inject(DfServerAddressService);
  private clipboard = inject(Clipboard);
  private destroyRef = inject(DestroyRef);

  readonly here = window.location.origin;
  readonly times = LINK_TIMES;
  readonly time = signal<LinkTime>('24h');
  readonly page = this.links.page;
  readonly names = this.links.names;
  /** By mail it goes to people the server keeps. */
  readonly mails = computed(
    () => this.links.mails() && this.people.available()
  );
  readonly longest = MOST_WHOM;
  readonly whom = signal('');
  readonly mail = signal('');
  /** For whom the link on this page is, and where it was mailed to. */
  readonly kept = signal('');
  readonly mailed = signal('');
  readonly preview = signal<Type<unknown> | null>(null);
  /** They go to whoever opens the link, so only when somebody says so. */
  readonly rows = signal(false);
  readonly busy = signal(false);
  readonly wrong = signal('');
  readonly link = signal<NewKeyLink | null>(null);
  readonly address = computed(() => {
    const link = this.link();
    return link ? this.links.addressOf(link.token) : '';
  });
  readonly until = computed(() => {
    const at = parseDfDate(this.link()?.expiresAt);
    return at ? inText(at) : '';
  });
  private sentAt = signal<{ how: 'copied' | 'shared'; address: string } | null>(
    null
  );
  /** How this link left the page: with another address it is another link. */
  readonly out = computed(() => {
    const sent = this.sentAt();
    return sent?.address === this.address() ? sent.how : null;
  });
  /** When somebody opened it; empty before. */
  readonly opened = signal('');
  readonly canShare = typeof navigator.share === 'function';

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['keyId'] || changes['secret']) {
      this.rows.set(false);
      this.put(null);
      this.opened.set('');
    }
  }

  ngOnInit(): void {
    this.server.load().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
  }

  constructor() {
    merge(timer(LOOK_MS, LOOK_MS), fromEvent(window, 'focus'))
      .pipe(
        filter(() => !!this.out() && !this.opened() && !document.hidden),
        exhaustMap(() =>
          this.links.list(this.keyId).pipe(catchError(() => EMPTY))
        ),
        takeUntilDestroyed()
      )
      .subscribe(links => {
        const mine = links.find(({ id }) => id === this.link()?.id);
        const at = parseDfDate(mine?.openedAt);
        if (!at) return;
        // It is used up, so there is nothing left to copy.
        this.opened.set(inText(at));
        this.put(null);
        this.links.changed$.next(this.keyId);
      });
  }

  leaves(how: 'copied' | 'shared'): void {
    this.sentAt.set({ how, address: this.address() });
  }

  says(): string {
    if (!this.link()) return 'keyLink.make';
    return this.copied ? 'giveAccess.copied' : 'keyLink.copy';
  }

  /** The next one is for somebody else, so what tells them apart is asked for
   *  again. Where nothing is, it is made at once. */
  another(): void {
    this.whom.set('');
    this.mail.set('');
    this.opened.set('');
    if (this.names() || this.mails()) this.put(null);
    else this.make();
  }

  /** What the page of the link shows, without the key. */
  async togglePreview(): Promise<void> {
    if (this.preview()) return this.preview.set(null);
    const { DfLinkPreviewComponent } =
      await import('./df-link-preview.component');
    this.preview.set(DfLinkPreviewComponent);
  }

  /** What a link that is made now has besides. */
  about(): LinkAbout {
    return { rows: this.rows(), forWhom: this.whom() };
  }

  make(): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.wrong.set('');
    const { keyId, secret } = this;
    const mail = this.mails() ? this.mail().trim() : '';
    const person$: Observable<{ id: number; name: string } | null> = mail
      ? this.contact(mail)
      : of(null);
    person$
      .pipe(
        switchMap(person =>
          this.links
            .make(keyId, this.time(), {
              ...this.about(),
              // Sent to somebody, it is for this person.
              forWhom: this.whom().trim() || person?.name || '',
              ...(person && { mailTo: [person.id] }),
            })
            .pipe(map(link => ({ link, person })))
        ),
        finalize(() => this.busy.set(false)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: ({ link, person }) => {
          if (keyId !== this.keyId || secret !== this.secret) return;
          this.opened.set('');
          this.put(link, person?.name);
          this.mailed.set(link.mailed?.length ? mail : '');
          if (person && !link.mailed?.length) {
            this.wrong.set('keyLink.notMailed');
          }
        },
        error: (err: HttpErrorResponse) =>
          this.wrong.set(normalizeError(err).message),
      });
  }

  private put(link: NewKeyLink | null, name = ''): void {
    const before = this.link();
    this.link.set(link);
    this.kept.set(link ? this.whom().trim() || name : '');
    this.mailed.set('');
    if (link || before) this.made.emit(this.address());
  }

  /** Mail goes to people the server knows. */
  private contact(email: string): Observable<{ id: number; name: string }> {
    return this.people.all().pipe(
      take(1),
      switchMap(all => {
        const known = all.find(
          one => one.email?.toLowerCase() === email.toLowerCase()
        );
        return known
          ? of(known)
          : this.people.add({
              name: this.whom().trim() || email.split('@')[0],
              email,
            });
      })
    );
  }

  copy(): void {
    const done = this.clipboard.copy(this.address());
    this.wrong.set(done ? '' : 'giveAccess.texts.failed');
    if (!done) return;
    this.leaves('copied');
    this.sent.emit('copied');
  }

  /** The address alone: what goes with it is a message of its own. */
  async share(): Promise<void> {
    this.wrong.set('');
    try {
      await navigator.share({ url: this.address() });
      this.leaves('shared');
      this.sent.emit('shared');
    } catch (err) {
      // Closing the list of apps is an answer, too.
      if ((err as DOMException)?.name !== 'AbortError') {
        this.wrong.set('giveAccess.texts.notShared');
      }
    }
  }
}
