import { Component, inject } from '@angular/core';
import { AsyncPipe, NgFor } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { DfThemeService, ThemeMode } from '../../services/df-theme.service';

/** Theme picker row for the account menu: light, dark, system, terminal. */
@Component({
  selector: 'df-theme-toggle',
  templateUrl: './df-theme-toggle.component.html',
  styleUrls: ['./df-theme-toggle.component.scss'],
  standalone: true,
  imports: [AsyncPipe, NgFor, MatIconModule, TranslocoPipe],
})
export class DfThemeToggleComponent {
  readonly themeService = inject(DfThemeService);
  private readonly transloco = inject(TranslocoService);
  readonly modes: Array<{ mode: ThemeMode; icon: string }> = [
    { mode: 'light', icon: 'light_mode' },
    { mode: 'dark', icon: 'dark_mode' },
    { mode: 'system', icon: 'contrast' },
  ];

  pick(mode: ThemeMode) {
    if (this.themeService.phosphor$.value) {
      this.themeService.setPhosphorMode(false);
    }
    this.themeService.setMode(mode);
  }

  togglePhosphor() {
    const turningOn = !this.themeService.phosphor$.value;
    this.themeService.setPhosphorMode(turningOn);
    // Boot ceremony fires ONLY on the live toggle-ON action, never on
    // load (loadInitialTheme applies the class silently). Toggle-off is
    // silent by design.
    if (turningOn) {
      this.playBootSequence();
    }
  }

  /**
   * Spawns a lightweight full-screen phosphor boot overlay: CRT flicker,
   * then "SHALL WE PLAY A GAME?" types out in VT323, then the overlay fades
   * and the themed UI shows through. All styling lives in _phosphor.scss
   * (.phosphor-boot*) and rides phosphor tokens. Skippable on any
   * click/keypress; honors prefers-reduced-motion.
   */
  private playBootSequence(): void {
    if (
      typeof document === 'undefined' ||
      document.querySelector('.phosphor-boot')
    ) {
      return;
    }
    const reduce =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const resolved = this.transloco.translate('phosphor.boot');
    const text =
      resolved && resolved !== 'phosphor.boot'
        ? resolved
        : 'SHALL WE PLAY A GAME?';

    const overlay = document.createElement('div');
    overlay.className = 'phosphor-boot';
    const scanline = document.createElement('div');
    scanline.className = 'phosphor-boot__scanline';
    const line = document.createElement('div');
    line.className = 'phosphor-boot__line';
    line.textContent = text;
    // Drive the type-out length from the resolved string so the animation
    // matches whatever phosphor.boot resolves to.
    line.style.setProperty('--boot-w', `${text.length}ch`);
    if (!reduce) {
      line.style.animation =
        `phosphor-boot-type 0.9s steps(${text.length}, end) 0.4s forwards, ` +
        `phosphor-boot-caret 0.6s step-end 0.4s 4`;
    }
    overlay.appendChild(scanline);
    overlay.appendChild(line);
    document.body.appendChild(overlay);

    let torndown = false;
    const skip = () => teardown();
    const teardown = () => {
      if (torndown) {
        return;
      }
      torndown = true;
      window.removeEventListener('click', skip, true);
      window.removeEventListener('keydown', skip, true);
      overlay.classList.add('phosphor-boot--out');
      window.setTimeout(() => overlay.remove(), 320);
    };

    // Attach skip listeners on the next frame so the very click that
    // toggled phosphor does not instantly dismiss the ceremony.
    const attach = () => {
      if (torndown) {
        return;
      }
      window.addEventListener('click', skip, true);
      window.addEventListener('keydown', skip, true);
    };
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(attach);
    } else {
      window.setTimeout(attach, 0);
    }

    // Auto-finish: reduced motion clears fast, full sequence after the
    // flicker + type-out settles (~1.4s).
    window.setTimeout(teardown, reduce ? 450 : 1500);
  }
}
