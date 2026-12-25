import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DfPageHeaderComponent } from './df-page-header.component';

@Component({
  standalone: true,
  imports: [DfPageHeaderComponent],
  template: `
    <df-page-header title="Roles">
      <button pageHeaderActions data-testid="host-action">Add role</button>
      <nav pageHeaderTabs data-testid="host-tabs"></nav>
    </df-page-header>
  `,
})
class HostComponent {}

describe('DfPageHeaderComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let el: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HostComponent] });
    fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    el = fixture.nativeElement;
  });

  it('leaves the title to the shell and only names the group with it', () => {
    expect(el.querySelector('h1')).toBeNull();
    expect(el.textContent).not.toContain('Roles');
    expect(el.querySelector('[role="group"]')?.getAttribute('aria-label')).toBe(
      'Roles'
    );
  });

  it('projects actions and tabs', () => {
    expect(
      el.querySelector('.page-header__actions [data-testid="host-action"]')
    ).toBeTruthy();
    expect(
      el.querySelector('.page-header__tabs [data-testid="host-tabs"]')
    ).toBeTruthy();
  });
});
