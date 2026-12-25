import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Clipboard } from '@angular/cdk/clipboard';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfSetupService } from '../../setup/df-setup.service';
import { DfSetupTextService } from '../../setup/setup-text.service';
import { DfCelebrationDialogComponent } from './df-celebration-dialog.component';

describe('DfCelebrationDialogComponent', () => {
  const state = signal<unknown>(null);
  const dialogRef = { close: jest.fn(), disableClose: false };
  const clipboard = { copy: jest.fn() };

  const create = () => {
    const fixture = TestBed.createComponent(DfCelebrationDialogComponent);
    fixture.detectChanges();
    return fixture;
  };
  const port = (portState: string, path = '/x') => ({
    state: portState,
    link: { path },
  });

  beforeEach(() => {
    jest.clearAllMocks();
    state.set(null);
    TestBed.configureTestingModule({
      imports: [
        DfCelebrationDialogComponent,
        RouterTestingModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        { provide: MatDialogRef, useValue: dialogRef },
        {
          provide: MAT_DIALOG_DATA,
          useValue: { serviceName: 'crm', apiKey: 'k1', isFirstTime: true },
        },
        { provide: Clipboard, useValue: clipboard },
        { provide: DfSetupService, useValue: { state } },
        {
          provide: DfSetupTextService,
          useValue: {
            name: (id: string) => id,
            action: ({ id }: { id: string }) => `do ${id}`,
          },
        },
      ],
    });
  });

  it('copies a call with the new key', () => {
    create().componentInstance.copyCall();
    expect(clipboard.copy).toHaveBeenCalledWith(
      `curl '${window.location.origin}/api/v2/crm/_table' \\\n  -H 'X-DreamFactory-API-Key: k1'`
    );
  });

  it('lists the protection steps of this API once the setup state has it', () => {
    const fixture = create();
    const step = (id: string) =>
      fixture.nativeElement.querySelector(`[data-testid="api-ready-${id}"]`);
    expect(step('limit')).toBeNull();

    state.set({
      rows: [
        {
          name: 'crm',
          ports: {
            role: port('ok'),
            key: port('ok'),
            limit: port('open', '/limits/create'),
            mask: port('idle'),
          },
        },
      ],
    });
    fixture.detectChanges();
    expect(step('role').querySelector('a')).toBeNull();
    expect(step('limit').querySelector('a').textContent.trim()).toBe(
      'do limit'
    );
    expect(step('limit').querySelector('a').getAttribute('href')).toBe(
      '/limits/create'
    );
    expect(step('mask')).toBeNull();
  });

  it('goes to the API docs or Home', () => {
    const navigate = jest
      .spyOn(TestBed.inject(Router), 'navigate')
      .mockResolvedValue(true);
    const component = create().componentInstance;
    component.goToApiDocs();
    expect(navigate).toHaveBeenCalledWith(['/api-connections/api-docs', 'crm']);
    component.skipToHome();
    expect(navigate).toHaveBeenLastCalledWith(['/home']);
    expect(dialogRef.close).toHaveBeenCalledTimes(2);
  });
});
