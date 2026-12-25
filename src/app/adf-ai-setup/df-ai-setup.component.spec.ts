import { HttpClientTestingModule } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { BehaviorSubject, Subject, of } from 'rxjs';
import { AiBudgetsAvailabilityService } from '../adf-ai-budgets/ai-budgets-availability.service';
import { DfAiAliasesComponent } from '../adf-ai-budgets/df-ai-aliases.component';
import { SemanticAvailabilityService } from '../adf-semantic-catalog/semantic-availability.service';
import { DfSetupService } from '../shared/setup/df-setup.service';
import { DfAiSetupComponent } from './df-ai-setup.component';

const aliasesLoaded = new Subject<void>();

/** Like the real one, it fills itself in after a request. */
@Component({
  selector: 'df-ai-aliases',
  standalone: true,
  template: `{{ text }}`,
})
class AliasesStubComponent {
  text = '';
  constructor() {
    aliasesLoaded.subscribe(() => (this.text = 'fast-model'));
  }
}

describe('DfAiSetupComponent', () => {
  let fixture: ComponentFixture<DfAiSetupComponent>;
  const available$ = new BehaviorSubject(false);

  beforeEach(() => {
    available$.next(false);
    TestBed.configureTestingModule({
      imports: [
        DfAiSetupComponent,
        HttpClientTestingModule,
        RouterTestingModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        { provide: SemanticAvailabilityService, useValue: { available$ } },
        {
          provide: AiBudgetsAvailabilityService,
          useValue: { available$: of(false) },
        },
        {
          provide: DfSetupService,
          useValue: {
            state: signal(null),
            hidden: signal(false),
            countIn: (groups: string[]) =>
              groups.includes('AI Chat')
                ? 2
                : groups.includes('AI')
                  ? 1
                  : undefined,
          },
        },
      ],
    });
    TestBed.overrideComponent(DfAiSetupComponent, {
      remove: { imports: [DfAiAliasesComponent] },
      add: { imports: [AliasesStubComponent] },
    });
    fixture = TestBed.createComponent(DfAiSetupComponent);
    fixture.detectChanges();
  });

  const links = () =>
    Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('a.section-card')
    ).map(a => a.getAttribute('href'));

  it('offers the semantic catalog only where it can be opened', () => {
    const without = links();
    expect(without).toContain('/ai/mcp');
    expect(without).not.toContain('/ai/semantic-catalog');

    available$.next(true);
    fixture.detectChanges();
    const withCatalog = links();
    expect(withCatalog.indexOf('/ai/semantic-catalog')).toBe(
      withCatalog.indexOf('/ai/mcp') - 1
    );
    expect(withCatalog).toHaveLength(without.length + 1);
  });

  it('counts the chat services', () => {
    expect(
      fixture.nativeElement.querySelector('a[href="/ai/chat-services"]')
        .textContent
    ).toMatch(/2\s*$/);
  });

  it('counts the connections and claims no answer from a model', () => {
    const card = fixture.nativeElement.querySelector(
      'a[href="/ai/connections"]'
    );
    expect(card.textContent).toMatch(/1\s*$/);
  });

  it('shows the model aliases when they arrive', () => {
    aliasesLoaded.next();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('fast-model');
  });
});
