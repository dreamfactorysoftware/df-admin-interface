import { sampleCall, SampleGrant, SampleService } from './sample-call';

const services: SampleService[] = [
  { id: 3, name: 'system', type: 'system' },
  { id: 10, name: 'claims', type: 'pgsql' },
  { id: 13, name: 'risk_score', type: 'nodejs' },
  { id: 15, name: 'data_agent', type: 'mcp' },
];
const grant = (
  serviceId: number | null,
  component: string,
  verbMask = 1,
  requestorMask = 1
): SampleGrant => ({ serviceId, component, verbMask, requestorMask });

describe('sampleCall', () => {
  it.each([
    ['_table/claims', 'claims/_table/claims?limit=5'],
    ['_table/claims/', 'claims/_table/claims?limit=5'],
    ['_table/claims/*', 'claims/_table/claims?limit=5'],
    ['_table/Appeal Letters/*', 'claims/_table/Appeal%20Letters?limit=5'],
    ['_table/*', 'claims/_table'],
    ['_schema/*', 'claims/_schema'],
    ['*', 'claims'],
    ['', 'claims'],
  ])('turns %s into a call', (component, call) => {
    expect(sampleCall([grant(10, component)], services)).toBe(call);
  });

  it('prefers rows of a table over anything else the role reaches', () => {
    expect(
      sampleCall(
        [grant(15, '*'), grant(10, '_schema/*'), grant(10, '_table/members')],
        services
      )
    ).toBe('claims/_table/members?limit=5');
  });

  it('avoids platform services when a role reaches every service', () => {
    expect(sampleCall([grant(null, '*')], services)).toBe('claims');
  });

  it('uses a platform service when the role reaches nothing else', () => {
    expect(sampleCall([grant(3, '*')], services)).toBe('system');
  });

  it('has no example for a role that cannot read over the API', () => {
    expect(sampleCall([], services)).toBeNull();
    expect(sampleCall([grant(10, '*', 2)], services)).toBeNull();
    expect(sampleCall([grant(10, '*', 1, 2)], services)).toBeNull();
    expect(sampleCall([grant(99, '*')], services)).toBeNull();
  });
});
