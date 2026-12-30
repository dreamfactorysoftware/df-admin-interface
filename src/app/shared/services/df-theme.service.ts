import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export type ThemeMode = 'light' | 'dark' | 'system';

const MODE_KEY = 'themeMode';
/** Written by earlier versions; still kept in step so a downgrade is clean. */
const LEGACY_DARK_KEY = 'isDarkMode';
const PHOSPHOR_KEY = 'isPhosphor';

@Injectable({
  providedIn: 'root',
})
export class DfThemeService {
  /** What the person picked. `system` follows the operating system. */
  mode$ = new BehaviorSubject<ThemeMode>('system');
  /** What is on screen: true when the resolved theme is dark. */
  darkMode$ = new BehaviorSubject<boolean>(false);
  /** The hidden third theme. Implies dark. */
  phosphor$ = new BehaviorSubject<boolean>(false);
  currentTableRowNum$ = new BehaviorSubject<number>(10);

  private readonly systemDark =
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;

  constructor() {
    this.loadInitialTheme();
    this.systemDark?.addEventListener?.('change', () => {
      if (this.mode$.value === 'system') {
        this.resolve();
      }
    });
  }

  setMode(mode: ThemeMode): void {
    this.mode$.next(mode);
    localStorage.setItem(MODE_KEY, mode);
    this.resolve();
    localStorage.setItem(LEGACY_DARK_KEY, JSON.stringify(this.darkMode$.value));
  }

  setThemeMode(isDarkMode: boolean): void {
    this.setMode(isDarkMode ? 'dark' : 'light');
  }

  setPhosphorMode(on: boolean): void {
    this.phosphor$.next(on);
    localStorage.setItem(PHOSPHOR_KEY, JSON.stringify(on));
    this.applyBodyClass();
  }

  setCurrentTableRowNum(num: number): void {
    this.currentTableRowNum$.next(num);
  }

  loadInitialTheme(): void {
    this.phosphor$.next(localStorage.getItem(PHOSPHOR_KEY) === 'true');
    const mode = localStorage.getItem(MODE_KEY) as ThemeMode | null;
    const legacy = localStorage.getItem(LEGACY_DARK_KEY);
    this.mode$.next(
      mode ??
        (legacy === 'true' ? 'dark' : legacy === 'false' ? 'light' : 'system')
    );
    this.resolve();
  }

  private resolve(): void {
    const mode = this.mode$.value;
    this.darkMode$.next(
      mode === 'dark' || (mode === 'system' && !!this.systemDark?.matches)
    );
    this.applyBodyClass();
  }

  /** The only place theme classes are set. phosphor stacks on top of dark,
   *  so dark styles apply and its tokens repaint them. index.html repeats the
   *  dark check before the app loads, to avoid a white flash. */
  private applyBodyClass(): void {
    const phosphor = this.phosphor$.value;
    document.body.classList.toggle('phosphor-theme', phosphor);
    document.body.classList.toggle(
      'dark-theme',
      this.darkMode$.value || phosphor
    );
  }
}
