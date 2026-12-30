import {
  reads,
  realValues,
  valuesCaller,
} from '../shared/access/real-values.fixture';
import { column } from './dm-testing';
import { columnNames, maskingImpact } from './masking-impact';

const columns = [
  column({ id: 'crm.a.ssn', table: 'a', column: 'ssn' }),
  column({ id: 'crm.a.email', table: 'a', column: 'email', class: 'email' }),
  column({ id: 'crm.a.state', table: 'a', column: 'state', verdict: 'clear' }),
];
const services = [{ service: 'crm', label: 'CRM', tables: [] }];

describe('maskingImpact', () => {
  it('names what is personal and what nobody reads', () => {
    const web = valuesCaller('key', 1, {
      reads: [reads('crm', 'a', { ssn: 'real' })],
    });
    const admins = valuesCaller('admins', 'admins', {
      reads: [reads('crm', 'a', { ssn: 'real', email: 'real' })],
    });
    const found = maskingImpact(columns, services, realValues([web, admins]));
    expect(found.scanned).toBe(3);
    expect(found.databases).toBe(1);
    expect(found.columns.map(c => c.serviceLabel)).toEqual(['CRM', 'CRM']);
    // Admins can open every API anyway.
    expect(found.readers).toEqual([web]);
    expect(found.unread?.map(c => c.id)).toEqual(['crm.a.email']);
  });

  it('keeps "not known" apart from nobody', () => {
    const found = maskingImpact(columns, services, null);
    expect(found.readers).toBeNull();
    expect(found.unread).toBeNull();
    expect(maskingImpact(columns, services, realValues()).readers).toEqual([]);
  });

  it('shortens a long list of names, and says by how much', () => {
    expect(columnNames(columns, 2)).toBe('a.ssn, a.email +1');
    expect(columnNames(columns, Infinity)).toBe('a.ssn, a.email, a.state');
  });
});
