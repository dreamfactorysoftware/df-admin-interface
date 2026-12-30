import {
  ComponentFixture,
  TestBed,
  fakeAsync,
  tick,
} from '@angular/core/testing';
import { Clipboard } from '@angular/cdk/clipboard';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfCopyComponent } from './df-copy.component';

describe('DfCopyComponent', () => {
  const copy = jest.fn().mockReturnValue(true);
  let fixture: ComponentFixture<DfCopyComponent>;
  const button = (): HTMLButtonElement =>
    fixture.nativeElement.querySelector('button');
  const word = () => button().textContent?.trim();

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfCopyComponent,
        TranslocoTestingModule.forRoot({
          langs: {
            en: {
              copy: 'Copy',
              copied: 'Copied',
              notCopied: 'Not copied',
              copyOf: 'Copy {{name}}',
            },
          },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [{ provide: Clipboard, useValue: { copy } }],
    });
    fixture = TestBed.createComponent(DfCopyComponent);
    fixture.componentRef.setInput('text', 'https://api.example.com');
    fixture.componentRef.setInput('name', 'address');
    fixture.detectChanges();
  });

  it('says for a moment that it was copied', fakeAsync(() => {
    expect(word()).toBe('Copy');
    expect(button().getAttribute('aria-label')).toBe('Copy address');
    button().click();
    fixture.detectChanges();
    expect(copy).toHaveBeenCalledWith('https://api.example.com');
    expect(word()).toBe('Copied');
    tick(2000);
    fixture.detectChanges();
    expect(word()).toBe('Copy');
  }));

  it('tells the page only when it was copied', fakeAsync(() => {
    const done = jest.fn();
    fixture.componentInstance.done.subscribe(done);
    copy.mockReturnValueOnce(false);
    button().click();
    expect(done).not.toHaveBeenCalled();
    button().click();
    expect(done).toHaveBeenCalledTimes(1);
    tick(2000);
  }));

  it('says when it was not', fakeAsync(() => {
    copy.mockReturnValueOnce(false);
    button().click();
    fixture.detectChanges();
    expect(word()).toBe('Not copied');
    tick(2000);
  }));

  it('reads a value only when it is asked for', fakeAsync(() => {
    const text = jest.fn().mockReturnValue('abc');
    fixture.componentRef.setInput('text', text);
    fixture.detectChanges();
    expect(text).not.toHaveBeenCalled();
    button().click();
    expect(copy).toHaveBeenLastCalledWith('abc');
    tick(2000);
  }));
});
