import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { BehaviorSubject } from 'rxjs';
import { DfAiAliasesComponent } from '../adf-ai-budgets/df-ai-aliases.component';
import { SemanticAvailabilityService } from '../adf-semantic-catalog/semantic-availability.service';
import { DfAiSetupComponent } from './df-ai-setup.component';

describe('DfAiSetupComponent cards', () => {
  let fixture: ComponentFixture<DfAiSetupComponent>;
  const available$ = new BehaviorSubject(false);

  beforeEach(() => {
    available$.next(false);
    TestBed.configureTestingModule({
      imports: [DfAiSetupComponent, RouterTestingModule],
      providers: [
        { provide: SemanticAvailabilityService, useValue: { available$ } },
      ],
    });
    // It loads model aliases of its own and is not under test.
    TestBed.overrideComponent(DfAiSetupComponent, {
      remove: { imports: [DfAiAliasesComponent] },
    }).overrideTemplate(
      DfAiSetupComponent,
      '<df-section-landing [groups]="(groups$ | async) ?? []"></df-section-landing>'
    );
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
});
