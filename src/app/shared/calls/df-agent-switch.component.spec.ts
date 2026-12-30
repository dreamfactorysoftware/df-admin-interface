import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import type { AiAgent } from '../access/ai-agents';
import { DfAgentSwitchComponent } from './df-agent-switch.component';
import { DfLastStopService } from './df-last-stop.service';
import { DfStopAgentService } from './df-stop-agent.service';

const AGENT = {
  id: 'server:5',
  kind: 'server',
  recordId: 5,
  name: 'Desk',
  active: true,
} as AiAgent;

describe('DfAgentSwitchComponent', () => {
  const service = {
    stop: jest.fn(() => of(undefined)),
    start: jest.fn(() => of(undefined)),
  };
  const words = jest.fn(() => of('today 17:10 by you, with 1 key'));
  let fixture: ComponentFixture<DfAgentSwitchComponent>;

  const show = (inputs: Partial<DfAgentSwitchComponent>) => {
    Object.entries(inputs).forEach(([name, value]) =>
      fixture.componentRef.setInput(name, value)
    );
    fixture.detectChanges();
  };
  const find = (id: string) =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      `[data-testid="${id}"]`
    );

  beforeEach(() => {
    jest.clearAllMocks();
    TestBed.configureTestingModule({
      imports: [DfAgentSwitchComponent],
      providers: [
        { provide: DfStopAgentService, useValue: service },
        { provide: DfLastStopService, useValue: { words } },
      ],
    });
    fixture = TestBed.createComponent(DfAgentSwitchComponent);
  });

  it('stops the agent, then says so in the same place and starts it again', () => {
    const switched = jest.fn();
    fixture.componentInstance.switched.subscribe(switched);
    show({ agent: AGENT });
    expect(find('agent-stopped')).toBeNull();
    expect(find('agent-stop')?.textContent?.trim()).toBe('Stop Desk');
    find('agent-stop')?.click();
    expect(service.stop).toHaveBeenCalledWith(AGENT);
    expect(switched).toHaveBeenCalledTimes(1);

    const stopped = { ...AGENT, active: false };
    show({ agent: stopped });
    expect(find('agent-stopped')?.textContent).toBe(
      'Stopped today 17:10 by you, with 1 key.'
    );
    expect(find('agent-stop')).toBeNull();
    find('agent-start-again')?.click();
    expect(service.start).toHaveBeenCalledWith(stopped);

    // The list of agents is read again: the log is not.
    show({ agent: { ...stopped } });
    expect(words).toHaveBeenCalledTimes(1);
  });

  it('waits while something beside it is being done', () => {
    show({ agent: AGENT, busy: true, quiet: true, short: true });
    expect(find('agent-stop')?.textContent?.trim()).toBe('Stop agent');
    find('agent-stop')?.click();
    expect(service.stop).not.toHaveBeenCalled();
  });
});
