import { AsyncPipe, NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Output,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { DfAuthService } from 'src/app/adf-user-management/services/df-auth.service';
import { DfMailComponent } from '../components/df-mail/df-mail.component';
import { DfThemeToggleComponent } from '../components/df-theme-toggle/df-theme-toggle.component';
import { DfPresentationService } from '../services/df-presentation.service';
import { DfUserDataService } from '../services/df-user-data.service';

/** Off for everybody whose software types letters by itself (WCAG 2.1.4). */
const LETTERS = 'ui_letters';

/** What opens under the name: loaded with the first press on it. */
@Component({
  selector: 'df-account-menu',
  standalone: true,
  imports: [
    AsyncPipe,
    DfMailComponent,
    DfThemeToggleComponent,
    NgFor,
    NgIf,
    RouterLink,
    TranslocoPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-account-menu.component.html',
  styleUrls: ['./df-account-menu.component.scss'],
})
export class DfAccountMenuComponent {
  readonly user$ = inject(DfUserDataService).userData$;
  readonly presentation = inject(DfPresentationService);
  private auth = inject(DfAuthService);
  private transloco = inject(TranslocoService);
  @Output() closed = new EventEmitter<void>();

  readonly letters = signal(localStorage.getItem(LETTERS) !== 'off');
  readonly languages = this.transloco.getAvailableLangs() as string[];

  toggleLetters(): void {
    this.letters.update(on => !on);
    localStorage.setItem(LETTERS, this.letters() ? 'on' : 'off');
  }

  speak(language: string): void {
    this.transloco.setActiveLang(language);
    localStorage.setItem('language', language);
    this.closed.emit();
  }

  logout(): void {
    this.closed.emit();
    this.auth.logout();
  }
}
