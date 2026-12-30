import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfAiAgentsService } from '../shared/access/df-ai-agents.service';
import type { ToolCall } from '../shared/calls/calls.types';
import { DfAgentSwitchComponent } from '../shared/calls/df-agent-switch.component';
import { DfCallsService } from '../shared/calls/df-calls.service';
import { DfAgentDoingsComponent } from './df-agent-doings.component';

const call = (extra: Partial<ToolCall> = {}): ToolCall => ({
  id: 1,
  at: new Date(2026, 11, 28, 9, 12, 5),
  traceId: 't-1',
  console: false,
  tool: 'get_table_data',
  server: 'desk',
  appId: 4,
  caller: 'Desk agent',
  roleId: 1,
  role: null,
  client: null,
  outcome: 'ok',
  error: null,
  durationMs: 41,
  calls: [
    {
      service: 'lending',
      table: 'loan',
      verb: 'GET',
      status: 200,
      outcome: 'ok',
      rows: 3,
      query: 'filter=state = ?',
    },
  ],
  ...extra,
});

describe('DfAgentDoingsComponent', () => {
  let fixture: ComponentFixture<DfAgentDoingsComponent>;
  const text = () =>
    (fixture.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ') ??
    '';

  function show(rows: ToolCall[], filter = {}) {
    const tools = jest.fn(() =>
      of({ rows, before: null, totals: { real: { all: rows.length } } })
    );
    TestBed.overrideComponent(DfAgentDoingsComponent, {
      remove: { imports: [DfAgentSwitchComponent] },
    });
    TestBed.configureTestingModule({
      imports: [
        DfAgentDoingsComponent,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        provideRouter([]),
        { provide: DfCallsService, useValue: { tools } },
        {
          provide: DfAiAgentsService,
          useValue: { all: () => of([{ server: 'desk', name: 'Front desk' }]) },
        },
      ],
    });
    TestBed.overrideComponent(DfAgentDoingsComponent, {
      set: { schemas: [NO_ERRORS_SCHEMA] },
    });
    fixture = TestBed.createComponent(DfAgentDoingsComponent);
    const counted = jest.fn();
    fixture.componentInstance.counted.subscribe(counted);
    fixture.componentRef.setInput('filter', filter);
    fixture.detectChanges();
    fixture.detectChanges();
    return { tools, counted };
  }

  it('lists what agents did like the page of an agent does', () => {
    const { counted } = show([call(), call({ id: 2, client: 'Claude' })]);
    expect(text()).toContain('get_table_data');
    expect(text()).toContain('state = ?');
    expect(text()).toContain('Front desk, from Claude');
    expect(counted).toHaveBeenCalledWith({
      tools: 2,
      calls: 2,
      moreTools: false,
      moreCalls: false,
    });
  });

  it('keeps to the table the page is about', () => {
    const { counted } = show([call(), call({ id: 2, calls: [] })], {
      service: 'lending',
      table: 'loan',
    });
    expect(counted).toHaveBeenCalledWith(
      expect.objectContaining({ tools: 1, calls: 1 })
    );
  });

  it('draws nothing where no agent did anything', () => {
    show([]);
    expect(text().trim()).toBe('');
  });
});
