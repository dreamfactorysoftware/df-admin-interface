import { draftIn, endpointPath } from './endpoint-draft';

describe('an endpoint handed to the API builder', () => {
  it('proposes a path from the name of the table', () => {
    expect(endpointPath('Appeal Letters')).toBe('/appeal-letters');
    expect(endpointPath('plan_rates')).toBe('/plan_rates');
    expect(endpointPath('表')).toBe('/rows');
  });

  it('is read from the navigation only when it is one', () => {
    const endpoint = { service: 'crm', table: 'a', fields: [], related: [] };
    expect(draftIn({ endpoint })).toBe(endpoint);
    expect(draftIn({ endpoint: { service: 'crm' } })).toBeNull();
    expect(draftIn(null)).toBeNull();
  });
});
