import { Clipboard } from '@angular/cdk/clipboard';
import { AsyncPipe, NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  OnInit,
  Output,
  SimpleChanges,
  ViewChild,
  effect,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { firstValueFrom } from 'rxjs';
import { DfPresentationService } from '../services/df-presentation.service';
import { parseDfDate } from '../utilities/access-usage';
import { normalizeError } from '../utilities/app-error';
import { shareOrigin } from '../utilities/local-address';
import { maskSecretsIn } from '../utilities/mask';
import { DfAnswerCodesComponent } from './df-answer-codes.component';
import {
  DfOpenApiFilesComponent,
  NamedFile,
} from './df-openapi-files.component';
import { DfServerAddressComponent } from './df-server-address.component';
import { DfStatusCodesService } from './df-status-codes.service';
import { DfPageAddressComponent } from './df-page-address.component';
import { pageFor, signInFor } from './sample-code';
import { DfServerAddressService } from './df-server-address.service';
import {
  KEY_PLACE,
  comesApart,
  messageFrom,
  withAddress,
} from './message-text';
import { DfWebKeyStepsComponent } from './df-web-key-steps.component';
import { DfKeyLinkComponent } from '../key-link/df-key-link.component';
import { DfKeyLinksService } from '../key-link/df-key-links.service';

export type CopyTextId =
  | 'curl'
  | 'write'
  | 'javascript'
  | 'python'
  | 'web'
  | 'client'
  | 'developer';

export interface CopyText {
  id: CopyTextId;
  text: string;
  /** What the code calls, to write the same for a web page. */
  url?: string;
  /** Running it changes this table. */
  changes?: string;
  /** Another one is another text, not a newer one: the table of a test. */
  about?: string;
}

type Way = 'try' | 'send';
type Copied = 'text' | 'key' | 'link' | 'together';
const isForOthers = ({ id }: CopyText): boolean => id === 'developer';

const ASKS = '[data-testid="copy-texts-ask"] input';

/**
 * Ways to hand over a key, one at a time: what is on screen is what gets
 * copied, except that the key may be covered here and is in the copy. The button
 * stands above the text: that is long, and copying it is what people came for.
 * The address others use is asked for below, and the text goes without it, too.
 */
@Component({
  selector: 'df-copy-texts',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AsyncPipe,
    NgFor,
    NgIf,
    NgTemplateOutlet,
    MatButtonModule,
    MatButtonToggleModule,
    DfWebKeyStepsComponent,
    TranslocoPipe,
    DfAnswerCodesComponent,
    DfKeyLinkComponent,
    DfOpenApiFilesComponent,
    DfPageAddressComponent,
    DfServerAddressComponent,
  ],
  template: `
    <mat-button-toggle-group
      *ngIf="ways"
      data-testid="copy-texts-way"
      [attr.aria-label]="'giveAccess.texts.label' | transloco"
      [value]="forOthers ? 'send' : 'try'"
      (change)="chooseWay($event.value)">
      <mat-button-toggle
        *ngFor="let way of ways; trackBy: trackByWay"
        [attr.data-testid]="'copy-texts-' + way"
        [value]="way"
        >{{
          'giveAccess.texts.way.' + way + (secret ? 'Key' : '') | transloco
        }}</mat-button-toggle
      >
    </mat-button-toggle-group>
    <mat-button-toggle-group
      *ngIf="own.length > 1 && !forOthers"
      data-testid="copy-texts"
      [attr.aria-label]="'giveAccess.texts.how' | transloco"
      [value]="current?.id ?? null"
      (change)="choose($event.value)">
      <mat-button-toggle
        *ngFor="let item of own; trackBy: trackById"
        [attr.data-testid]="'copy-texts-' + item.id"
        [value]="item.id"
        >{{ 'giveAccess.texts.' + item.id | transloco }}</mat-button-toggle
      >
    </mat-button-toggle-group>
    <ng-container *ngIf="!reads && current as shown">
      <ng-container *ngIf="shown.id === 'web'">
        <mat-button-toggle-group
          data-testid="copy-texts-web"
          [attr.aria-label]="'giveAccess.texts.web' | transloco"
          [value]="web"
          (change)="chooseWeb($event.value)">
          <mat-button-toggle value="try">{{
            'giveAccess.texts.try' | transloco
          }}</mat-button-toggle>
          <mat-button-toggle value="signIn">{{
            'giveAccess.texts.signIn' | transloco
          }}</mat-button-toggle>
        </mat-button-toggle-group>
        <p
          *ngIf="web === 'try'; else steps"
          class="web"
          data-testid="copy-texts-where">
          {{ 'giveAccess.texts.where.try' | transloco }}
        </p>
        <ng-template #steps>
          <df-web-key-steps
            data-testid="copy-texts-where"
            (left)="left.emit()"></df-web-key-steps>
        </ng-template>
        <df-page-address
          [service]="serviceOf(shown.url)"
          [keyId]="web === 'try' ? keyId : null"
          [local]="web === 'try'"
          (left)="left.emit()"></df-page-address>
      </ng-container>
      <p
        *ngIf="shown.changes as table"
        class="web"
        data-testid="copy-texts-changes">
        {{ 'giveAccess.texts.changes' | transloco: { table } }}
      </p>
      <!-- A phone holds one thing to paste, so both go in one press. -->
      <button
        *ngIf="byLink && phone"
        mat-flat-button
        color="primary"
        type="button"
        class="together"
        [attr.aria-disabled]="incomplete || sending() || null"
        [attr.data-testid]="testId + '-together'"
        (click)="sendTogether()">
        {{
          (copied().has('together')
            ? 'giveAccess.copied'
            : canShare
              ? 'giveAccess.texts.shareBoth'
              : 'giveAccess.texts.copyBoth'
          ) | transloco
        }}
      </button>
      <h3 *ngIf="byLink">{{ 'giveAccess.texts.message' | transloco }}</h3>
      <p
        *ngIf="shown.id === 'developer' && lacks as what"
        class="old"
        [class.lacks]="what === 'failed'"
        data-testid="copy-texts-lacks">
        <span role="status">{{
          'giveAccess.texts.lacks.' + what | transloco
        }}</span
        ><i
          *ngIf="what === 'failed'"
          class="df-square no"
          aria-hidden="true"></i>
        <button
          *ngIf="what === 'failed'"
          mat-stroked-button
          type="button"
          (click)="again.emit()">
          {{ 'giveAccess.texts.lacks.again' | transloco }}
        </button>
      </p>
      <div class="do">
        <button
          *ngIf="primary && !(byLink && phone); else secondary"
          mat-flat-button
          color="primary"
          type="button"
          [disabled]="incomplete"
          [attr.data-testid]="testId + '-copy'"
          (click)="copy()">
          <ng-container *ngTemplateOutlet="says"></ng-container>
        </button>
        <ng-template #secondary>
          <button
            mat-stroked-button
            type="button"
            [disabled]="incomplete"
            [attr.data-testid]="testId + '-copy'"
            (click)="copy()">
            <ng-container *ngTemplateOutlet="says"></ng-container>
          </button>
        </ng-template>
        <ng-template #says>
          {{
            (copied().has('text')
              ? 'giveAccess.copied'
              : 'giveAccess.texts.copy.' + shown.id
            ) | transloco
          }}
        </ng-template>
        <button
          *ngIf="
            secret &&
            keyButton &&
            !byLink &&
            (shown.id !== 'web' || web === 'try')
          "
          mat-stroked-button
          type="button"
          [attr.data-testid]="testId + '-copy-key'"
          (click)="copyKey()">
          {{
            (copied().has('key') ? 'giveAccess.copied' : 'giveAccess.copyKey')
              | transloco
          }}
        </button>
        <button
          *ngIf="canShare && !byLink && shown.id === 'developer'"
          mat-stroked-button
          type="button"
          [disabled]="incomplete"
          [attr.data-testid]="testId + '-share'"
          (click)="share()">
          {{ 'giveAccess.texts.share' | transloco }}
        </button>
        <!-- A key with a role is not for this page. -->
        <ng-container *ngIf="shown.id !== 'web' || web === 'try'">
          <ng-container *ngTemplateOutlet="more"></ng-container>
        </ng-container>
        <df-openapi-files
          *ngIf="files.length && shown.id === 'developer'"
          [files]="files"></df-openapi-files>
        <span *ngIf="keyName" class="with">{{
          'giveAccess.texts.with' | transloco: { name: keyName }
        }}</span>
      </div>
      <p
        *ngIf="secret && shown.id === 'developer' && !byLink"
        class="note"
        data-testid="copy-texts-key">
        {{ 'giveAccess.texts.apart' | transloco }}
      </p>
      <p *ngIf="outdated()" class="old" data-testid="copy-texts-outdated">
        <span role="status">{{ 'giveAccess.texts.outdated' | transloco }}</span>
        <button mat-stroked-button type="button" (click)="copyAgain()">
          {{ 'giveAccess.texts.again' | transloco }}
        </button>
      </p>
      <!-- One for each, so the second is said, too. -->
      <span class="cdk-visually-hidden" role="status"
        ><span *ngFor="let what of copied()">{{
          'giveAccess.copied' | transloco
        }}</span></span
      >
      <p *ngIf="problem() === 'failed'" role="alert">
        {{ 'giveAccess.texts.failed' | transloco }}
      </p>
      <p *ngIf="problem() === 'notShared'" role="alert">
        {{ 'giveAccess.texts.notShared' | transloco }}
      </p>
      <pre class="df-code" [attr.data-testid]="testId">{{
        covered || (presentation.on$ | async) ? masked : shown.text
      }}</pre>
      <!-- The text has a gap for it, so it can go as it is. -->
      <df-server-address
        *ngIf="needsAddress"
        data-testid="copy-texts-ask"
        [forOthers]="true"
        [canLeave]="true"
        (waits)="keyId !== null && server.wait(keyId)"></df-server-address>
      <section
        *ngIf="byLink"
        class="part"
        aria-labelledby="copy-texts-the-key"
        data-testid="copy-texts-link">
        <h3 id="copy-texts-the-key">
          {{ 'giveAccess.texts.key' | transloco }}
          <span class="df-name">{{ keyName }}</span>
        </h3>
        <df-key-link
          [keyId]="keyId!"
          [secret]="secret"
          [shares]="!phone"
          [copied]="copied().has('link')"
          (sent)="linkSent($event)">
          <button
            mat-button
            type="button"
            [attr.data-testid]="testId + '-copy-key'"
            (click)="copyKey()">
            {{
              (copied().has('key') ? 'giveAccess.copied' : 'giveAccess.copyKey')
                | transloco
            }}
          </button>
        </df-key-link>
      </section>
      <df-server-address *ngIf="shown.id !== 'developer'"></df-server-address>
      <df-answer-codes
        *ngIf="secret && shown.id !== 'developer' && shown.id !== 'web'"
        [limited]="limited"
        data-testid="copy-texts-answers"></df-answer-codes>
    </ng-container>
    <ng-template #more><ng-content></ng-content></ng-template>
  `,
  styles: [
    `
      :host,
      .part {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--df-gap-item);
      }
      mat-button-toggle-group,
      .together {
        justify-self: start;
        max-width: 100%;
      }
      .df-code {
        max-height: 320px;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
      .do,
      .old {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--df-gap-control);
      }
      .do .mat-mdc-button {
        margin-inline: var(--df-gap-control);
      }
      h3 {
        margin: var(--df-gap-control) 0 0;
        font: var(--df-type-lead);
      }
      p {
        margin: 0;
      }
      p,
      .with {
        color: var(--df-text-2);
      }
      .with {
        overflow-wrap: anywhere;
      }
      .lacks,
      .web {
        color: var(--df-text);
      }
    `,
  ],
})
export class DfCopyTextsComponent implements OnChanges, OnInit {
  @Input({ required: true }) texts: CopyText[] = [];
  /** The same, with what to do in a web page beside the code for a server. */
  choices: CopyText[] = [];
  /** Those with the key in them, to run here. */
  own: CopyText[] = [];
  /** Null where there is only one. */
  ways: Way[] | null = null;
  /** The key in them; empty where there is none. */
  @Input({ required: true }) secret = '';
  /** Shows dots in place of the key. */
  @Input() covered = false;
  /** The OpenAPI files that go with the text for a developer. */
  @Input() files: NamedFile[] = [];
  /** Its number, to know its calls. */
  @Input() keyId: number | null = null;
  /** Copying is what the person came for. */
  @Input() primary = false;
  /** What the text for a developer cannot say yet. It leaves this page only
   *  when it is complete. */
  @Input() lacks: 'reading' | 'failed' | null = null;
  @Input() testId = 'copy-text';
  /** Off where the key has its own button on the page. */
  @Input() keyButton = true;
  /** Where keys can be chosen: which one the buttons are about. */
  @Input() keyName = '';
  /** The key has a rate limit, which has a status of its own. */
  @Input() limited = false;
  /** Off for somebody who has the address already. */
  @Input() asksAddress = true;
  /** What is missing is to be read once more. */
  @Output() again = new EventEmitter<void>();
  /** The key left this page, alone or in a text. */
  @Output() keyLeft = new EventEmitter<void>();
  /** A link leads away from here. */
  @Output() left = new EventEmitter<void>();

  readonly presentation = inject(DfPresentationService);
  /** What was copied, each thing for itself. */
  readonly copied = signal<ReadonlySet<Copied>>(new Set());
  readonly problem = signal<'failed' | 'notShared' | null>(null);
  readonly sending = signal(false);
  @ViewChild(DfKeyLinkComponent) private keyLink?: DfKeyLinkComponent;
  /** What was copied last says something else by now. */
  readonly outdated = signal(false);
  private last?: CopyText;
  readonly phone = !!window.matchMedia?.('(pointer: coarse)').matches;
  /** Phones have an app to send it with. */
  readonly canShare = this.phone && typeof navigator.share === 'function';
  /** Until somebody chooses, the first one shows. */
  private chosen?: CopyTextId;
  current: CopyText | undefined;
  masked = '';
  private clipboard = inject(Clipboard);
  private changes = inject(ChangeDetectorRef);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private transloco = inject(TranslocoService);
  readonly server = inject(DfServerAddressService);
  private links = inject(DfKeyLinksService);
  private codes = inject(DfStatusCodesService);
  /** The address the link was copied with. */
  private linkAt = '';
  /** The addresses the texts may have been written with. */
  private written: string[] = [];

  ngOnInit(): void {
    this.server.load().subscribe();
  }

  constructor() {
    effect(
      () => {
        this.server.proposal();
        const address = this.server.address();
        // Still on the page: it is drawn after this.
        if (address && this.host.nativeElement.querySelector(ASKS)) this.goOn();
        this.server.onlyHere();
        this.links.on();
        this.codes.active();
        this.choices = this.written.length ? this.withWeb() : [];
        this.own = this.choices.filter(text => !isForOthers(text));
        this.show(this.chosen);
        // A link that was copied has the address of before.
        if (this.linkAt && this.linkAt !== this.server.origin()) {
          this.linkAt = '';
          this.copied.update(
            all =>
              new Set(
                [...all].filter(what => what !== 'link' && what !== 'together')
              )
          );
        }
        this.changes.markForCheck();
      },
      { allowSignalWrites: true }
    );
  }

  trackById = (_: number, { id }: CopyText) => id;
  trackByWay = (_: number, way: Way) => way;

  ngOnChanges(changes?: SimpleChanges): void {
    // What was copied is of another key.
    if (changes?.['secret'] || changes?.['keyId']) {
      this.copied.set(new Set());
      this.problem.set(null);
    }
    this.written = [shareOrigin()];
    this.choices = this.withWeb();
    this.own = this.choices.filter(text => !isForOthers(text));
    // The one that somebody came for stays first.
    this.ways =
      this.own.length && this.own.length < this.choices.length
        ? isForOthers(this.choices[0])
          ? ['send', 'try']
          : ['try', 'send']
        : null;
    this.show(this.chosen);
  }

  private withWeb(): CopyText[] {
    return this.texts.flatMap(text =>
      text.id === 'javascript' && text.url
        ? [
            text,
            {
              id: 'web',
              text: this.webText(text),
              url: text.url,
              about: text.about,
            },
          ]
        : [text]
    );
  }

  /** To run it here with the key, or to send it to others without. */
  chooseWay(way: Way): void {
    const first = way === 'send' ? this.choices.find(isForOthers) : this.own[0];
    if (first) this.choose(first.id);
  }

  /** The API in "https://api.example.com/api/v2/claims/_table/members". */
  serviceOf(url = ''): string | null {
    const [, name] = /\/api\/v2\/([^/?]+)/.exec(url) ?? [];
    return name ? decodeURIComponent(name) : null;
  }

  /** Also from outside, to lead to one of them. */
  choose(id: CopyTextId): void {
    this.chosen = id;
    this.show(id);
    this.changes.markForCheck();
  }

  /** First on this computer, with the key in the page; then for others. */
  web: 'signIn' | 'try' = 'try';

  private webText({ url = '' }: CopyText): string {
    const codes = this.codes.active();
    return this.web === 'signIn'
      ? signInFor(url, codes)
      : pageFor(url, this.secret, codes);
  }

  chooseWeb(way: 'signIn' | 'try'): void {
    this.web = way;
    this.ngOnChanges();
    this.changes.markForCheck();
  }

  get forOthers(): boolean {
    return !!this.current && isForOthers(this.current);
  }

  private get hasLink(): boolean {
    return !!this.secret && this.keyId !== null && this.links.on();
  }

  /** The key goes by a link of its own, beside the message. */
  get byLink(): boolean {
    return this.forOthers && this.hasLink;
  }

  /** The message or the link has an address in it. */
  get needsAddress(): boolean {
    return this.forOthers && (this.asksAddress || this.hasLink);
  }

  /** Whether others can open it is not known yet. */
  get reads(): boolean {
    return this.needsAddress && !this.server.loaded() && !this.server.address();
  }

  /** The question that had the focus is gone; the next step takes it. */
  private goOn(): void {
    setTimeout(() =>
      this.host.nativeElement
        .querySelector<HTMLElement>('.together, .do button')
        ?.focus()
    );
  }

  linkSent(how: 'copied' | 'shared'): void {
    if (how === 'copied') {
      this.linkAt = this.server.origin();
      this.note('link', true);
    }
    this.handedOver();
  }

  private note(what: Copied, done: boolean): void {
    this.problem.set(done ? null : 'failed');
    this.copied.update(all => {
      const now = new Set(all);
      if (done) now.add(what);
      else now.delete(what);
      return now;
    });
  }

  /** The message with the link to the key, by whatever app somebody has. */
  async sendTogether(): Promise<void> {
    const { current, keyLink, keyId, secret } = this;
    if (!current || !keyLink || keyId === null) return;
    if (this.incomplete || this.sending()) return;
    this.sending.set(true);
    try {
      const made =
        keyLink.link() ??
        (await firstValueFrom(
          this.links.make(keyId, keyLink.time(), keyLink.about())
        ));
      if (keyId !== this.keyId || secret !== this.secret) return;
      keyLink.link.set(made);
      keyLink.wrong.set('');
      const text = this.withLink(
        current.text,
        this.links.addressOf(made.token),
        parseDfDate(made.expiresAt)
      );
      if (this.canShare) {
        if (!(await this.shareText(text))) return;
        keyLink.leaves('shared');
      } else {
        const done = this.clipboard.copy(text);
        this.linkAt = this.server.origin();
        this.note('together', done);
        if (!done) return;
        keyLink.leaves('copied');
      }
      this.handedOver();
    } catch (error) {
      keyLink.wrong.set(normalizeError(error).message);
    } finally {
      this.sending.set(false);
    }
  }

  private withLink(text: string, address: string, until: Date | null): string {
    const line = this.transloco.translate<string>(
      'giveAccess.texts.behindLink',
      {
        address,
        place: KEY_PLACE,
        until: until?.toLocaleString(this.transloco.getActiveLang() || 'en', {
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
          timeZoneName: 'short',
        }),
      }
    );
    const apart = comesApart(this.t);
    return text.includes(apart)
      ? text.replace(apart, () => line)
      : `${text}\n${line}`;
  }

  /** The key left this page. */
  private handedOver(): void {
    this.keyLeft.emit();
    if (this.forOthers && this.keyId !== null && !this.server.onlyHere()) {
      this.server.wait(this.keyId, false);
    }
  }

  get incomplete(): boolean {
    return this.current?.id === 'developer' && !!this.lacks;
  }

  copy(): void {
    if (!this.current || this.incomplete) return;
    const done = this.clipboard.copy(this.current.text);
    this.note('text', done);
    if (done) this.sent(this.current);
  }

  copyKey(): void {
    const done = this.clipboard.copy(this.secret);
    this.note('key', done);
    if (done) this.handedOver();
  }

  async share(): Promise<void> {
    const { current } = this;
    if (current && (await this.shareText(current.text))) this.sent(current);
  }

  private async shareText(text: string): Promise<boolean> {
    this.problem.set(null);
    try {
      await navigator.share({ text });
      return true;
    } catch (error) {
      // Closing the list of apps is an answer, too.
      if ((error as DOMException)?.name !== 'AbortError') {
        this.problem.set('notShared');
      }
      return false;
    }
  }

  copyAgain(): void {
    if (this.last) this.choose(this.last.id);
    this.copy();
  }

  private sent(text: CopyText): void {
    this.last = text;
    this.outdated.set(false);
    if (this.secret && text.text.includes(this.secret)) this.keyLeft.emit();
  }

  private show(id?: CopyTextId): void {
    const before = this.current?.text;
    const text = this.choices.find(text => text.id === id) ?? this.choices[0];
    this.current = text && { ...text, text: this.finished(text) };
    // "Copied" is about the text that is shown.
    if (this.current?.text !== before) {
      this.problem.set(null);
      this.copied.update(
        all =>
          new Set([...all].filter(what => what === 'key' || what === 'link'))
      );
    }
    const { last } = this;
    const now =
      last &&
      this.choices.find(
        ({ id, about }) => id === last.id && about === last.about
      );
    this.outdated.set(!!now && this.finished(now) !== last.text);
    this.masked = maskSecretsIn(this.current?.text ?? '', [this.secret]);
  }

  private finished({ id, text }: CopyText): string {
    return id === 'developer'
      ? messageFrom(
          text,
          { secret: this.secret, written: this.written },
          this.server,
          this.t
        )
      : withAddress(text, this.written, this.server, this.t);
  }

  private t = (key: string, params?: Record<string, unknown>): string =>
    this.transloco.translate(key, params);
}
