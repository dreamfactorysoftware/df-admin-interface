import { Clipboard } from '@angular/cdk/clipboard';
import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfRequestTextComponent } from './df-request-text.component';

it('shows the text that it copies, and says when it is another one', () => {
  const copy = jest.fn(() => true);
  TestBed.configureTestingModule({
    imports: [
      DfRequestTextComponent,
      TranslocoTestingModule.forRoot({ langs: { en: {} } }),
    ],
    providers: [{ provide: Clipboard, useValue: { copy } }],
  });
  const fixture = TestBed.createComponent(DfRequestTextComponent);
  fixture.componentRef.setInput('text', 'Can you send me the host?');
  fixture.detectChanges();
  const el: HTMLElement = fixture.nativeElement;
  expect(el.textContent).toContain('Can you send me the host?');
  el.querySelector('button')?.click();
  expect(copy).toHaveBeenCalledWith('Can you send me the host?');
  expect(fixture.componentInstance.copied()).toBe(true);
  fixture.componentRef.setInput('text', 'And the port?');
  expect(fixture.componentInstance.copied()).toBeNull();
});
