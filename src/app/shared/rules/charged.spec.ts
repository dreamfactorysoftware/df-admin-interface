import { costsPerUse } from './charged';

describe('costsPerUse', () => {
  it('believes the server', () => {
    expect(costsPerUse({ type: 'pgsql', charged: true })).toBe(true);
    expect(costsPerUse({ type: 'snowflake', charged: false })).toBe(false);
  });

  it('knows the kinds where the server says nothing', () => {
    for (const type of ['snowflake', 'bigquery', 'aws_dynamodb', 'trino']) {
      expect(costsPerUse({ type })).toBe(true);
    }
    expect(costsPerUse({ type: 'pgsql' })).toBe(false);
  });
});
