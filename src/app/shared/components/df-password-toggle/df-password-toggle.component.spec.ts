import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { createTestBedConfig } from 'src/app/shared/utilities/testbed-config';
import { DfPasswordToggleComponent } from './df-password-toggle.component';

@Component({
  standalone: true,
  imports: [DfPasswordToggleComponent],
  template: `<input #pw type="password" />
    <df-password-toggle [field]="pw"></df-password-toggle>`,
})
class HostComponent {}

it('shows and hides what was typed', () => {
  TestBed.configureTestingModule(createTestBedConfig(HostComponent, [], {}));
  const fixture = TestBed.createComponent(HostComponent);
  fixture.detectChanges();
  const input = fixture.nativeElement.querySelector('input');
  const button = fixture.nativeElement.querySelector('button');
  button.click();
  fixture.detectChanges();
  expect(input.type).toBe('text');
  expect(button.getAttribute('aria-pressed')).toBe('true');
  button.click();
  expect(input.type).toBe('password');
});
