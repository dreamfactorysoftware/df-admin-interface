import { LiveAnnouncer } from '@angular/cdk/a11y';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { Subject, of, throwError } from 'rxjs';
import * as catalog from './semantic-catalog';
import { DfSemanticImportDialogComponent } from './df-semantic-import-dialog.component';
import { SemanticImportReport } from './semantic-catalog';
import { SemanticCatalogApiService } from './semantic-catalog-api.service';
import { translocoEn } from './semantic-i18n.testing';

const doc = (n: number) =>
  JSON.stringify({
    entries: Array.from({ length: n }, (_, i) => ({
      kind: 'term',
      name: `t${i}`,
      definition: { meaning: 'm' },
    })),
  });

const report = (over: Partial<SemanticImportReport> = {}) => ({
  created: 0,
  updated: 0,
  unchanged: 0,
  approved: 0,
  failed: [],
  ...over,
});

describe('DfSemanticImportDialogComponent', () => {
  let fixture: ComponentFixture<DfSemanticImportDialogComponent>;
  let dialog: DfSemanticImportDialogComponent;
  let api: { import: jest.Mock };
  let close: jest.Mock;
  const keys = new Subject<{ key: string }>();
  const backdrop = new Subject<unknown>();

  beforeEach(() => {
    api = { import: jest.fn() };
    close = jest.fn();
    TestBed.configureTestingModule({
      imports: [
        DfSemanticImportDialogComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot(translocoEn),
      ],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: { service: 'db' } },
        {
          provide: MatDialogRef,
          useValue: {
            close,
            backdropClick: () => backdrop,
            keydownEvents: () => keys,
          },
        },
        { provide: SemanticCatalogApiService, useValue: api },
        {
          provide: LiveAnnouncer,
          useValue: { announce: () => Promise.resolve() },
        },
      ],
    });
    fixture = TestBed.createComponent(DfSemanticImportDialogComponent);
    dialog = fixture.componentInstance;
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
  });

  afterEach(() => fixture.nativeElement.remove());

  const q = <T extends HTMLElement = HTMLElement>(id: string): T | null =>
    fixture.nativeElement.querySelector(
      `[data-testid="semantic-import-${id}"]`
    );
  const text = (id: string) => q(id)?.textContent?.replace(/\s+/g, ' ').trim();
  const runButton = () => q<HTMLButtonElement>('run')!;
  const paste = (json: string) => {
    const field = q<HTMLTextAreaElement>('json')!;
    field.value = json;
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const click = (id: string) => {
    q(id)!.click();
    fixture.detectChanges();
  };
  const fileEvent = (file: File) =>
    ({ target: { files: [file], value: 'x' } }) as unknown as Event;
  /** FileReader answers in a later task. */
  const settled = async () => {
    await new Promise(done => setTimeout(done, 150));
    fixture.detectChanges();
  };
  /** jsdom has no DataTransfer. */
  const drag = (type: string, file?: File) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, {
      dataTransfer: {
        types: file ? ['Files'] : ['text/plain'],
        files: file ? [file] : [],
      },
    });
    q('json')!.dispatchEvent(event);
    fixture.detectChanges();
    return event;
  };

  it('the button counts what it will import', () => {
    expect(text('run')).toBe('Import');
    expect(runButton().disabled).toBe(true);
    paste(doc(12));
    expect(text('run')).toBe('Import 12');
    expect(runButton().disabled).toBe(false);
    paste(doc(0));
    expect(text('run')).toBe('Import');
    expect(runButton().disabled).toBe(true);
  });

  it('parses the document once per change, not on every change detection', () => {
    const parse = jest.spyOn(catalog, 'parseExportDoc');
    paste(doc(1));
    const calls = parse.mock.calls.length;
    fixture.detectChanges();
    fixture.detectChanges();
    expect(parse.mock.calls.length).toBe(calls);
    parse.mockRestore();
  });

  it('takes a chosen or a dropped file', async () => {
    dialog.onFile(fileEvent(new File([doc(3)], 'catalog.json')));
    await settled();
    expect(text('file-name')).toBe('catalog.json');
    expect(text('run')).toBe('Import 3');

    const dropped = new File([doc(4)], 'other.json');
    expect(drag('dragover', dropped).defaultPrevented).toBe(true);
    expect(dialog.dragging).toBe(true);
    expect(drag('drop', dropped).defaultPrevented).toBe(true);
    await settled();
    expect(dialog.dragging).toBe(false);
    expect(text('file-name')).toBe('other.json');
    expect(text('run')).toBe('Import 4');

    // Edited text is no longer that file.
    paste(doc(1));
    expect(text('file-name')).toBe('');
  });

  it('leaves dragged text to the field, and an abandoned drag to nobody', () => {
    expect(drag('dragover').defaultPrevented).toBe(false);
    expect(drag('drop').defaultPrevented).toBe(false);
    expect(dialog.dragging).toBe(false);
    drag('dragover', new File(['{}'], 'a.json'));
    dialog.onDragLeave({
      currentTarget: fixture.nativeElement,
      relatedTarget: q('json'),
    } as unknown as DragEvent);
    expect(dialog.dragging).toBe(true);
    dialog.onDragLeave({
      currentTarget: fixture.nativeElement,
      relatedTarget: document.body,
    } as unknown as DragEvent);
    expect(dialog.dragging).toBe(false);
  });

  it('refuses a file over 5 MB before reading it, and drops the text before it', () => {
    paste(doc(2));
    const big = new File(['x'], 'huge.json');
    Object.defineProperty(big, 'size', { value: 5 * 1024 * 1024 + 1 });
    dialog.onFile(fileEvent(big));
    fixture.detectChanges();
    expect(text('error')).toBe('The file is larger than 5 MB.');
    expect(dialog.json).toBe('');
    expect(runButton().disabled).toBe(true);
  });

  it('reports a file that cannot be read', async () => {
    const reader = {
      readAsText() {
        setTimeout(() => (reader as any).onerror(new Error('gone')));
      },
    } as any;
    const spy = jest
      .spyOn(window as any, 'FileReader')
      .mockImplementation(() => reader);
    dialog.onFile(fileEvent(new File(['{}'], 'broken.json')));
    await settled();
    expect(text('error')).toBe('Could not read broken.json.');
    spy.mockRestore();
  });

  it('a file that is no export says so at once; typed text when it is submitted', async () => {
    dialog.onFile(fileEvent(new File(['hello'], 'notes.json')));
    await settled();
    expect(text('error')).toBe('This is not a catalog export.');
    paste('not json');
    expect(q('error')).toBeNull();
    click('run');
    expect(text('error')).toBe('This is not a catalog export.');
    expect(api.import).not.toHaveBeenCalled();
    paste(doc(1));
    expect(q('error')).toBeNull();
  });

  it('closes by itself with the report when everything went in', () => {
    const r = report({ created: 2, approved: 2 });
    api.import.mockReturnValue(of(r));
    paste(doc(2));
    dialog.approve = false;
    click('run');
    expect(api.import).toHaveBeenCalledWith('db', JSON.parse(doc(2)), false);
    expect(close).toHaveBeenCalledWith(r);
  });

  it('stays to list what failed, apart from what is only not approved', () => {
    const r = report({
      created: 2,
      failed: [
        { kind: 'term', name: '', reason: 'name is required' },
        {
          kind: 'metric',
          name: 'late',
          reason: 'not approved: column orders.x does not exist',
        },
      ],
    });
    api.import.mockReturnValue(of(r));
    paste(doc(3));
    click('run');
    expect(close).not.toHaveBeenCalled();
    const groups = Array.from(
      fixture.nativeElement.querySelectorAll(
        '[data-testid="semantic-import-failed"]'
      )
    ).map(g => (g as HTMLElement).textContent?.replace(/\s+/g, ' ').trim());
    expect(groups[0]).toMatch(
      /^Not imported 1 ?\(unnamed\) ?name is required$/
    );
    expect(groups[1]).toMatch(
      /^Not approved 1 ?late ?column orders\.x does not exist$/
    );
    expect(text('result')).toContain('2 added, 0 updated, 0 approved');
    expect(document.activeElement).toBe(q('close'));

    keys.next({ key: 'a' });
    expect(close).not.toHaveBeenCalled();
    keys.next({ key: 'Escape' });
    expect(close).toHaveBeenLastCalledWith(r);
    backdrop.next(null);
    click('close');
    expect(close.mock.calls).toEqual([[r], [r], [r]]);
  });

  it('cannot be closed half way', () => {
    const pending = new Subject<SemanticImportReport>();
    api.import.mockReturnValue(pending);
    paste(doc(1));
    click('run');
    expect(runButton().disabled).toBe(true);
    expect(q<HTMLButtonElement>('close')!.disabled).toBe(true);
    keys.next({ key: 'Escape' });
    backdrop.next(null);
    expect(close).not.toHaveBeenCalled();
    const r = report({ unchanged: 1 });
    pending.next(r);
    expect(close).toHaveBeenCalledWith(r);
  });

  it('a refused import keeps the text and can be tried again', () => {
    api.import.mockReturnValue(
      throwError(() => ({ raw: { error: { message: 'no write access' } } }))
    );
    paste(doc(2));
    click('run');
    expect(text('error')).toBe('no write access');
    expect(text('run')).toBe('Import 2');
    expect(runButton().disabled).toBe(false);
    expect(document.activeElement).toBe(runButton());
    click('close');
    expect(close).toHaveBeenCalledWith(undefined);
  });

  it('an answer after the page was left disturbs nothing', () => {
    const pending = new Subject<SemanticImportReport>();
    api.import.mockReturnValue(pending);
    paste(doc(1));
    click('run');
    fixture.destroy();
    pending.next(report({ failed: [{ name: 'a', reason: 'b' } as any] }));
    expect(close).not.toHaveBeenCalled();
  });
});
