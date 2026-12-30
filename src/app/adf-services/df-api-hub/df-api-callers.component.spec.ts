import { HttpClientTestingModule } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfAiAgentsService } from 'src/app/shared/access/df-ai-agents.service';
import {
  provideRealValues,
  realValues,
} from 'src/app/shared/access/real-values.fixture';
import { aCaller } from 'src/app/shared/calls/calls-testing';
import { DfApiCallersComponent } from './df-api-callers.component';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const services = require('src/assets/i18n/services/en.json');

describe('DfApiCallersComponent', () => {
  const agentLine = (keyIds: number[] | null) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [
        DfApiCallersComponent,
        HttpClientTestingModule,
        MatSnackBarModule,
        RouterTestingModule,
        TranslocoTestingModule.forRoot({
          langs: { en: { services } },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        provideRealValues(realValues([])),
        {
          provide: DfAiAgentsService,
          useValue: {
            all: () => of(keyIds && [{ kind: 'server', recordId: 9, keyIds }]),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(DfApiCallersComponent);
    const set = (name: string, value: unknown) =>
      fixture.componentRef.setInput(name, value);
    set('service', { id: 1, name: 'shop' });
    set('callers', [aCaller({ keyId: 4, name: 'Orders app' })]);
    set('agents', [{ id: 9, name: 'helper', label: 'Helper' }]);
    fixture.detectChanges();
    return fixture.nativeElement
      .querySelector('[data-testid="caller-agent-9"]')
      .textContent.replace(/\s+/g, ' ')
      .trim();
  };

  it('says with which key an AI agent gets to the API, or that none does', () => {
    expect(agentLine([4])).toBe('HelperAI agents, over MCP, Orders app');
    expect(agentLine([7])).toBe(
      'HelperAI agents, over MCP, only when somebody signs in who may call this API'
    );
    // Not known: nothing is claimed.
    expect(agentLine(null)).toBe('HelperAI agents, over MCP');
  });
});
