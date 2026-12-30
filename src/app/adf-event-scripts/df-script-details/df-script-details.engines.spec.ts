/**
 * The script type select offers the engines the instance runs
 * (system/script_type, which leaves out engines turned off with
 * DF_SCRIPTING_DISABLE). An existing script keeps its type, and a save the
 * server refuses because the engine is off explains what to do.
 */
import { HttpErrorResponse } from '@angular/common/http';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { Observable, of, throwError } from 'rxjs';
import {
  EVENTS_SERVICE_TOKEN,
  EVENT_SCRIPT_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';
import { DfScriptEnginesService } from 'src/app/shared/services/df-script-engines.service';
import { ScriptObject } from 'src/app/shared/types/scripts';
import { DfScriptDetailsComponent } from './df-script-details.component';

// Labels as the app shows them; the real constant translates at import.
jest.mock('src/app/shared/constants/scripts', () => ({
  SCRIPT_TYPES: [
    { label: 'Node.js', value: 'nodejs', extension: 'js' },
    { label: 'PHP', value: 'php', extension: 'php' },
    { label: 'Python', value: 'python', extension: 'py' },
    { label: 'Python3', value: 'python3', extension: 'py' },
  ],
}));

// The editors are not under test here (ace needs a real browser).
jest.mock(
  'src/app/shared/components/df-script-editor/df-script-editor.component',
  () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const core = require('@angular/core');
    class DfScriptEditorComponent {}
    [
      'isScript',
      'cache',
      'scmRepository',
      'scmReference',
      'type',
      'storageServiceId',
      'storagePath',
      'content',
    ].forEach(name => core.Input()(DfScriptEditorComponent.prototype, name));
    core.Component({
      selector: 'df-script-editor',
      standalone: true,
      template: '',
    })(DfScriptEditorComponent);
    return { DfScriptEditorComponent };
  }
);
// eslint-disable-next-line @typescript-eslint/no-var-requires
const rootEn = require('src/assets/i18n/en.json');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const scriptsEn = require('src/assets/i18n/scripts/en.json');

const PHP_SCRIPT: ScriptObject = {
  name: 'files.get.post_process',
  type: 'php',
  content: "echo 'marker';",
  isActive: true,
  allowEventModification: false,
};

const refusal = (message: string) =>
  new HttpErrorResponse({
    status: 503,
    error: { error: { code: 503, context: null, message } },
  });

describe('DfScriptDetailsComponent script engines', () => {
  let fixture: ComponentFixture<DfScriptDetailsComponent>;
  let component: DfScriptDetailsComponent;
  let available: jest.Mock<Observable<string[] | null>>;
  let eventScripts: { update: jest.Mock; create: jest.Mock };
  let router: { navigate: jest.Mock };

  function setup(
    route: { type: 'create' | 'edit'; data: unknown },
    engines: string[] | null
  ): void {
    available = jest.fn(() => of(engines));
    eventScripts = {
      update: jest.fn(() => of({})),
      create: jest.fn(() => of({})),
    };
    router = { navigate: jest.fn() };
    TestBed.configureTestingModule({
      imports: [
        DfScriptDetailsComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({
          langs: { en: rootEn, 'scripts/en': scriptsEn },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        { provide: ActivatedRoute, useValue: { data: of(route) } },
        { provide: Router, useValue: router },
        { provide: EVENT_SCRIPT_SERVICE_TOKEN, useValue: eventScripts },
        {
          provide: EVENTS_SERVICE_TOKEN,
          useValue: { getAll: jest.fn(() => of({})) },
        },
        { provide: DfScriptEnginesService, useValue: { available } },
      ],
    });
    fixture = TestBed.createComponent(DfScriptDetailsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  const text = (testId: string): string | null =>
    (fixture.nativeElement as HTMLElement)
      .querySelector(`[data-testid="${testId}"]`)
      ?.textContent?.replace(/\s+/g, ' ')
      .trim() || null;

  /** Opens the script type select and reads its options. */
  function typeOptions(): Array<{ text: string; disabled: boolean }> {
    const trigger = (fixture.nativeElement as HTMLElement).querySelector(
      'mat-select[formControlName="type"] .mat-mdc-select-trigger'
    ) as HTMLElement;
    trigger.click();
    fixture.detectChanges();
    return Array.from(
      document.querySelectorAll('.cdk-overlay-container mat-option')
    ).map(option => ({
      text: (option.textContent ?? '').replace(/\s+/g, ' ').trim(),
      disabled: option.getAttribute('aria-disabled') === 'true',
    }));
  }

  afterEach(() => TestBed.resetTestingModule());

  describe('creating', () => {
    it('offers only the engines the instance runs', () => {
      setup({ type: 'create', data: { resource: [] } }, ['nodejs', 'python3']);
      expect(typeOptions()).toEqual([
        { text: 'Node.js', disabled: false },
        { text: 'Python3', disabled: false },
      ]);
      expect(component.scriptForm.controls['type'].value).toBe('nodejs');
      expect(text('script-engine-off')).toBeNull();
    });

    it('picks the first available type when Node.js is turned off', () => {
      setup({ type: 'create', data: { resource: [] } }, ['php', 'python3']);
      expect(component.scriptForm.controls['type'].value).toBe('php');
    });

    it('says scripting is off and leaves no type to pick', () => {
      setup({ type: 'create', data: { resource: [] } }, []);
      expect(typeOptions()).toEqual([]);
      expect(component.scriptForm.controls['type'].value).toBe('');
      expect(component.scriptForm.valid).toBe(false);
      expect(text('script-engine-off')).toContain(
        'Scripting is turned off on this instance (DF_SCRIPTING_DISABLE). While an event script is active, API calls that trigger it answer 503.'
      );
    });

    it('offers every type when the list of engines cannot be read', () => {
      setup({ type: 'create', data: { resource: [] } }, null);
      expect(typeOptions().map(o => o.text)).toEqual([
        'Node.js',
        'PHP',
        'Python',
        'Python3',
      ]);
      expect(text('script-engine-off')).toBeNull();
    });
  });

  describe('choosing the event', () => {
    const EVENTS = {
      claims: {
        'claims._table.{table_name}': {
          type: 'api',
          endpoints: ['claims._table.{table_name}.get.pre_process'],
          parameter: { table_name: ['member', 'claim'] },
        },
        claims: { type: 'api', endpoints: ['claims.get.pre_process'] },
      },
    };
    beforeEach(() => {
      setup({ type: 'create', data: { resource: ['claims'] } }, null);
      jest
        .spyOn(TestBed.inject(EVENTS_SERVICE_TOKEN), 'getAll')
        .mockReturnValue(of(EVENTS));
      component.selectedServiceItem = 'claims';
      component.selectedServiceItemEvent();
      component.selectedEventItem = 'claims._table.{table_name}';
      component.selectedEventItemEvent();
      component.selectedRouteItem =
        'claims._table.{table_name}.get.pre_process';
      component.selectedRoute();
    });

    it('is for every table until one is chosen, and again after', () => {
      expect(component.completeScriptName).toBe(
        'claims._table.{table_name}.get.pre_process'
      );
      component.selectTable = 'member';
      component.selectedRoute();
      expect(component.completeScriptName).toBe(
        'claims._table.member.get.pre_process'
      );
      component.selectTable = '';
      component.selectedRoute();
      expect(component.completeScriptName).toContain('{table_name}');
    });

    it('starts again when the endpoint changes, and asks before saving', () => {
      component.selectedEventItem = 'claims';
      component.selectedEventItemEvent();
      expect(component.completeScriptName).toBe('');
      fixture.detectChanges();
      fixture.nativeElement
        .querySelector('form')
        .dispatchEvent(new Event('submit'));
      fixture.detectChanges();
      expect(eventScripts.create).not.toHaveBeenCalled();
      const errors = Array.from(
        fixture.nativeElement.querySelectorAll('mat-error')
      ).map(error => (error as HTMLElement).textContent);
      expect(errors).toEqual(['Choose when it runs']);
    });

    it('opens the new script', () => {
      component.submit();
      expect(router.navigate).toHaveBeenCalledWith(
        ['../', 'claims._table.{table_name}.get.pre_process'],
        expect.anything()
      );
    });
  });

  describe('editing a script whose engine is turned off', () => {
    beforeEach(() =>
      setup({ type: 'edit', data: { ...PHP_SCRIPT } }, ['nodejs', 'python3'])
    );

    it('keeps its type, marked as turned off, and offers no other off engine', () => {
      expect(component.scriptForm.controls['type'].value).toBe('php');
      expect(typeOptions()).toEqual([
        { text: 'Node.js', disabled: false },
        { text: 'Python3', disabled: false },
        { text: 'PHP (turned off)', disabled: true },
      ]);
    });

    it('explains that calls triggering the active script answer 503 and how to keep it', () => {
      expect(text('script-engine-off')).toContain(
        'The PHP script engine is turned off on this instance (DF_SCRIPTING_DISABLE). While this script is active, API calls that trigger it answer 503.'
      );
      expect(text('script-engine-off')).toContain(
        'Save it with Active switched off'
      );
    });

    it('saves the script switched off', () => {
      component.scriptForm.controls['isActive'].setValue(false);
      component.submit();
      expect(eventScripts.update).toHaveBeenCalledWith(
        PHP_SCRIPT.name,
        expect.objectContaining({ type: 'php', isActive: false }),
        expect.anything()
      );
      // Saved in place: the page stays open for the next change.
      expect(router.navigate).not.toHaveBeenCalled();
      expect(component.saveRefused).toBeNull();
    });

    it('shows why a save was refused and asks for the engines again', () => {
      eventScripts.update.mockReturnValue(
        throwError(() =>
          refusal('Scripting with php is disabled for this instance.')
        )
      );
      component.submit();
      fixture.detectChanges();
      expect(router.navigate).not.toHaveBeenCalled();
      expect(component.saveRefused).toEqual({ engine: 'php' });
      expect(text('script-save-refused')).toContain(
        'Not saved: the PHP script engine is turned off on this instance (DF_SCRIPTING_DISABLE). Switch Active off to save this script'
      );
      expect(available).toHaveBeenCalledTimes(2);
    });
  });

  it('shows the refusal for every engine', () => {
    setup({ type: 'edit', data: { ...PHP_SCRIPT } }, null);
    eventScripts.update.mockReturnValue(
      throwError(() => refusal('All scripting is disabled for this instance.'))
    );
    component.submit();
    fixture.detectChanges();
    expect(text('script-save-refused')).toContain(
      'Not saved: scripting is turned off on this instance (DF_SCRIPTING_DISABLE).'
    );
  });

  it('leaves other errors to the error toast', () => {
    setup({ type: 'edit', data: { ...PHP_SCRIPT } }, ['php']);
    eventScripts.update.mockReturnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 500,
            error: { error: { code: 500, message: 'Database error.' } },
          })
      )
    );
    component.submit();
    fixture.detectChanges();
    expect(component.saveRefused).toBeNull();
    expect(text('script-save-refused')).toBeNull();
    expect(text('script-engine-off')).toBeNull();
  });
});
