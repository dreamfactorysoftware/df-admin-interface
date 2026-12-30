import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfAceEditorComponent } from './df-ace-editor.component';

describe('DfAceEditorComponent', () => {
  let fixture: ComponentFixture<DfAceEditorComponent>;
  let input: HTMLTextAreaElement;

  function create(readonly = false) {
    TestBed.configureTestingModule({
      imports: [
        DfAceEditorComponent,
        TranslocoTestingModule.forRoot({
          langs: {
            en: { codeEditor: 'Code editor', codeEditorLeave: 'Press Esc' },
          },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
    });
    fixture = TestBed.createComponent(DfAceEditorComponent);
    fixture.componentInstance.readonly = readonly;
    fixture.componentInstance.value = 'return 1;';
    fixture.detectChanges();
    input = fixture.nativeElement.querySelector('textarea');
  }

  /** True when the editor kept the key, so the browser does not move on. */
  function press(key: string, keyCode: number, shiftKey = false): boolean {
    const event = new KeyboardEvent('keydown', {
      key,
      shiftKey,
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(event, 'keyCode', { value: keyCode });
    input.dispatchEvent(event);
    return event.defaultPrevented;
  }

  const tab = (shift = false) => press('Tab', 9, shift);
  const escape = () => press('Escape', 27);

  it('indents with Tab', () => {
    create();
    expect(tab()).toBe(true);
  });

  it('lets Tab and Shift+Tab leave after Escape', () => {
    create();
    escape();
    expect(tab()).toBe(false);
    escape();
    press('Shift', 16, true);
    expect(tab(true)).toBe(false);
  });

  it('indents again after another key or a click', () => {
    create();
    escape();
    press('ArrowDown', 40);
    expect(tab()).toBe(true);
    escape();
    input.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(tab()).toBe(true);
  });

  it('says how to leave where Tab indents', () => {
    create();
    expect(input.getAttribute('aria-label')).toContain('Press Esc');
    TestBed.resetTestingModule();
    create(true);
    expect(input.getAttribute('aria-label')).toContain('Code editor');
    expect(input.getAttribute('aria-label')).not.toContain('Press Esc');
  });
});
