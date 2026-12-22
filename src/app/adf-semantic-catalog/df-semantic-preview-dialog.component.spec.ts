import { Clipboard } from '@angular/cdk/clipboard';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { Observable, Subject, of, throwError } from 'rxjs';
import { DfSemanticPreviewDialogComponent } from './df-semantic-preview-dialog.component';
import { SemanticPreviewBlock } from './semantic-catalog';
import { SemanticCatalogApiService } from './semantic-catalog-api.service';
import { translocoEn } from './semantic-i18n.testing';

describe('DfSemanticPreviewDialogComponent', () => {
  let fixture: ComponentFixture<DfSemanticPreviewDialogComponent>;
  let preview: jest.Mock;
  const clipboard = { copy: jest.fn(() => true) };

  function setup(answer: Observable<SemanticPreviewBlock | null>) {
    preview = jest.fn(() => answer);
    clipboard.copy.mockClear();
    TestBed.configureTestingModule({
      imports: [
        DfSemanticPreviewDialogComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot(translocoEn),
      ],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: { service: 'my claims' } },
        { provide: MatDialogRef, useValue: {} },
        { provide: SemanticCatalogApiService, useValue: { preview } },
        { provide: Clipboard, useValue: clipboard },
      ],
    });
    fixture = TestBed.createComponent(DfSemanticPreviewDialogComponent);
    fixture.detectChanges();
  }

  const q = (id: string) =>
    fixture.nativeElement.querySelector(
      `[data-testid="${id}"]`
    ) as HTMLElement | null;
  const URL = 'http://localhost/api/v2/my%20claims/_spec?model=semantics';

  it('shows the block as it is sent, and copies it', () => {
    const block = { guidance: 'Follow these.', metrics: [] };
    setup(of(block));
    expect(preview).toHaveBeenCalledWith('my claims');
    const json = q('semantic-json-block')!.textContent!;
    expect(JSON.parse(json)).toEqual({ semantics: block });
    q('semantic-json-copy')!.click();
    fixture.detectChanges();
    expect(clipboard.copy).toHaveBeenCalledWith(json);
    expect(q('semantic-json-copy')!.textContent).toContain('Copied');
    expect(q('semantic-json-copy-request')!.textContent).toContain('Copy');
  });

  it('gives the request that returns it', () => {
    setup(of({ guidance: 'x' }));
    expect(q('semantic-json-request')!.textContent).toContain(`GET ${URL}`);
    q('semantic-json-copy-request')!.click();
    expect(clipboard.copy).toHaveBeenCalledWith(URL);
  });

  it('says when nothing is approved yet', () => {
    setup(of(null));
    expect(q('semantic-json')!.textContent).toContain('Nothing approved yet');
    expect(q('semantic-json-block')).toBeNull();
    expect(q('semantic-json-request')).not.toBeNull();
  });

  it('shows that it is loading, then why it failed, and retries', () => {
    const answer = new Subject<SemanticPreviewBlock | null>();
    setup(answer);
    expect(fixture.nativeElement.querySelector('df-skeleton')).not.toBeNull();
    answer.error({ raw: { error: { message: 'boom' } } });
    fixture.detectChanges();
    const alert = fixture.nativeElement.querySelector('[role="alert"]');
    expect(alert.textContent).toContain('boom');
    preview.mockReturnValue(of({ guidance: 'x' }));
    alert.querySelector('button').click();
    fixture.detectChanges();
    expect(q('semantic-json-block')).not.toBeNull();
  });
});
