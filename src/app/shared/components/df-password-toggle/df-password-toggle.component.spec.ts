import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfPasswordToggleComponent } from './df-password-toggle.component';

@Component({
  standalone: true,
  imports: [DfPasswordToggleComponent],
  template: `<input #pw type="password" />
    <df-password-toggle [field]="pw"></df-password-toggle>`,
})
class HostComponent {}

it('shows and hides what was typed', () => {
  TestBed.configureTestingModule({
    imports: [
      HostComponent,
      TranslocoTestingModule.forRoot({
        langs: {
          en: {
            show: 'Show',
            hide: 'Hide',
            showPassword: 'Show password',
            hidePassword: 'Hide password',
          },
        },
        translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        preloadLangs: true,
      }),
    ],
  });
  const fixture = TestBed.createComponent(HostComponent);
  fixture.detectChanges();
  const input = fixture.nativeElement.querySelector('input');
  const button = fixture.nativeElement.querySelector('button');
  expect(button.textContent.trim()).toBe('Show');
  button.click();
  fixture.detectChanges();
  expect(input.type).toBe('text');
  expect(button.textContent.trim()).toBe('Hide');
  expect(button.getAttribute('aria-label')).toBe('Hide password');
  button.click();
  expect(input.type).toBe('password');
});
