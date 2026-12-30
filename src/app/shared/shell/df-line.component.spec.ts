import { HttpClientTestingModule } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import {
  ComponentFixture,
  TestBed,
  fakeAsync,
  tick,
} from '@angular/core/testing';
import { Router, RouterOutlet } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfLineComponent } from './df-line.component';
import { DfLineService } from './df-line.service';

@Component({ standalone: true, template: '<h1>Changes</h1><input />' })
class PageComponent {}

@Component({
  standalone: true,
  imports: [DfLineComponent, RouterOutlet],
  template: `<df-line></df-line>
    <main id="main" tabindex="-1"><router-outlet></router-outlet></main>`,
})
class HostComponent {}

describe('the line on top', () => {
  let fixture: ComponentFixture<HostComponent>;
  const input = () =>
    fixture.nativeElement.querySelector('[data-testid=line]') as HTMLElement;
  const line = () =>
    fixture.debugElement.children[0].componentInstance as DfLineComponent;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        HostComponent,
        HttpClientTestingModule,
        RouterTestingModule.withRoutes([
          { path: '**', component: PageComponent },
        ]),
        TranslocoTestingModule.forRoot({
          langs: { en: { close: 'Close' } },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
    });
    fixture = TestBed.createComponent(HostComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
  });
  afterEach(() => (fixture.nativeElement as HTMLElement).remove());

  it('closes after a choice and leads to the headline of the page', fakeAsync(() => {
    line().open.set(true);
    // Not through a click: what opens below is loaded on its own.
    (line() as unknown as { leave(): void }).leave();
    expect(line().open()).toBe(false);
    // The line does not keep the focus, which would open it again.
    expect(document.activeElement?.id).toBe('main');
    void TestBed.inject(Router).navigateByUrl('/changes');
    tick();
    fixture.detectChanges();
    tick(200);
    expect(document.activeElement?.tagName).toBe('H1');
    expect(line().open()).toBe(false);
    tick(6_000);
  }));

  it('leaves the focus with a field that a page gives it to', fakeAsync(() => {
    line().open.set(true);
    (line() as unknown as { leave(): void }).leave();
    void TestBed.inject(Router).navigateByUrl('/changes');
    tick();
    fixture.detectChanges();
    fixture.nativeElement.querySelector('main input').focus();
    tick(6_000);
    expect(document.activeElement?.tagName).toBe('INPUT');
  }));

  it('has a word to close it, for whoever has no Esc', () => {
    line().open.set(true);
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('df-line button').textContent
    ).toContain('Close');
  });

  it('keeps the password behind the bar while somebody types on', () => {
    const service = TestBed.inject(DfLineService);
    line().open.set(true);
    line().typed('mysql://shop:s3cret@db1');
    expect((input() as HTMLInputElement).value).not.toContain('s3cret');
    line().typed(`${(input() as HTMLInputElement).value}/shop`);
    expect(service.text()).toBe('mysql://shop:s3cret@db1/shop');
  });
});
