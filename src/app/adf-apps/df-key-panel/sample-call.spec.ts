import {
  sampleCall,
  SampleGrant,
  SampleService,
  onlyRead,
  readsUnseen,
  writeCall,
} from './sample-call';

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

describe('writeCall', () => {
  it('names a table the key may add to, and nothing else', () => {
    expect(writeCall([grant(10, '_table/claims', 3)], services)).toBe(
      'claims/_table/claims'
    );
    expect(writeCall([grant(10, '_table/claims')], services)).toBeNull();
    expect(writeCall([grant(10, '_table/*', 3)], services)).toBeNull();
  });
});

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

describe('onlyRead', () => {
  const row = (component: string, verbMask: number) => ({
    service: 'claims',
    component,
    verbMask,
    requestorMask: 1,
  });

  it('is a table that can be read and changed in no way', () => {
    const rows = [
      row('_table/claims/*', 3),
      row('_table/payers/*', 17),
      row('_table/members/*', 1),
    ] as never;
    const tables = ['vault', 'claims', 'payers', 'members'];
    expect(onlyRead(rows, 'claims', tables)).toBe('members');
    expect(onlyRead(rows, 'claims', ['vault', 'claims', 'payers'])).toBeNull();
  });
});

describe('readsUnseen', () => {
  it('is a right to read in an API that is not in the list', () => {
    expect(readsUnseen([grant(7, '_table/*')], services)).toBe(true);
    expect(readsUnseen([grant(10, '_table/*')], services)).toBe(false);
    expect(readsUnseen([grant(7, '_table/*', 2)], services)).toBe(false);
    expect(readsUnseen([grant(7, '_table/*', 1, 2)], services)).toBe(false);
    expect(readsUnseen([], services)).toBe(false);
  });

  it('takes a right to every API as one where none is in the list', () => {
    expect(readsUnseen([grant(null, '*')], [])).toBe(true);
    expect(readsUnseen([grant(null, '*')], services)).toBe(false);
  });
});
