import { TestBed } from '@angular/core/testing';
import { aauthTransloco } from '../aauth-testing';
import {
  DfAaAgentMarkComponent,
  isPlaygroundAgent,
} from './df-aa-agent-mark.component';

const ISSUER = 'https://df.example.test';

describe('isPlaygroundAgent', () => {
  it('is this DreamFactory’s Playground only', () => {
    expect(isPlaygroundAgent('aauth:playground@df.example.test', ISSUER)).toBe(
      true
    );
    expect(
      isPlaygroundAgent('aauth:playground@df.example.test', `${ISSUER}:8443/`)
    ).toBe(true);
    expect(isPlaygroundAgent('AAuth:Playground@DF.example.test', ISSUER)).toBe(
      true
    );
    // The same local id from another provider is just another agent.
    expect(
      isPlaygroundAgent('aauth:playground@agent.example.test', ISSUER)
    ).toBe(false);
    expect(isPlaygroundAgent('aauth:reports@df.example.test', ISSUER)).toBe(
      false
    );
    expect(isPlaygroundAgent('aauth:playground@df.example.test', null)).toBe(
      false
    );
    expect(isPlaygroundAgent(null, ISSUER)).toBe(false);
  });
});

describe('DfAaAgentMarkComponent', () => {
  function render(inputs: Partial<DfAaAgentMarkComponent>) {
    TestBed.configureTestingModule({ imports: [aauthTransloco()] });
    const fixture = TestBed.createComponent(DfAaAgentMarkComponent);
    Object.assign(fixture.componentInstance, inputs);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('marks this DreamFactory’s own Playground agent', () => {
    const el = render({
      agentId: 'aauth:playground@df.example.test',
      issuer: ISSUER,
    });
    expect(el.querySelector('df-logo svg')).toBeTruthy();
    expect(el.querySelector('df-logo')?.getAttribute('title')).toBe(
      'This DreamFactory'
    );
    expect(el.classList).toContain('is-playground');
  });

  it('draws nothing for any other agent', () => {
    const el = render({
      agentId: 'aauth:reports@agent.example',
      issuer: ISSUER,
    });
    expect(el.children.length).toBe(0);
    expect(el.classList).not.toContain('is-playground');
  });
});
