import { HttpClientTestingModule } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { firstValueFrom, of } from 'rxjs';
import { McpServerSwitchService } from 'src/app/adf-mcp/mcp-server-switch.service';
import type { AiAgent } from '../access/ai-agents';
import { DfStopAgentService } from './df-stop-agent.service';

describe('DfStopAgentService', () => {
  const set = jest.fn(() => of(true));
  const agent = {
    kind: 'server',
    recordId: 5,
    name: 'Data agent',
    server: 'data_agent',
  } as AiAgent;

  it('stops and starts a server with the question of its own page', async () => {
    TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        MatSnackBarModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        provideRouter([]),
        { provide: McpServerSwitchService, useValue: { set } },
      ],
    });
    const service = TestBed.inject(DfStopAgentService);
    const server = { id: 5, name: 'data_agent', label: 'Data agent' };
    await firstValueFrom(service.stop(agent));
    expect(set).toHaveBeenLastCalledWith(server, false);
    await firstValueFrom(service.start(agent));
    expect(set).toHaveBeenLastCalledWith(server, true);
  });
});
