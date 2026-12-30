import {
  countChecks,
  trueDetail,
} from 'src/app/adf-compliance/compliance-truth';
import {
  BaselineControl,
  BaselineDetail,
} from 'src/app/adf-compliance/compliance.types';
import { followedChecks } from './followed-baseline';

const control = (
  id: string,
  status: BaselineControl['status'],
  title = id
): BaselineControl => ({
  id,
  title,
  status,
  refs: [],
  detail: null,
  fix: { kind: 'none', route: null },
});
const detail = {
  id: 'hipaa',
  controls: [
    control('platform.session_ttl', 'fail'),
    control('access.ai', 'pass'),
    control('masking.review', 'pass'),
    control('masking.scanned', 'fail', 'Scanned in the last 30 days'),
    control('platform.audit', 'fail'),
    control('manual.baa', 'manual'),
  ],
} as unknown as BaselineDetail;
describe('followedChecks', () => {
  it('has the order and the count of the Compliance page', () => {
    const checks = followedChecks(detail, {
      mode: 'preview',
      columns: 5,
    });
    expect(checks.map(c => [c.id, c.state])).toEqual([
      ['platform.audit', 'fail'],
      ['masking.scanned', 'fail'],
      ['platform.session_ttl', 'fail'],
      ['access.ai', 'inactive'],
      ['masking.review', 'pass'],
    ]);
    const page = countChecks(
      trueDetail(detail, { mode: 'preview', columns: 5 }).controls
    );
    expect(checks).toHaveLength(page.checked);
    expect(checks.filter(c => c.state === 'pass')).toHaveLength(page.pass);
  });

  it('does not hold a database without tables against it', () => {
    const claims = {
      scannedAt: new Date().toISOString(),
      unsure: false,
      empty: false,
    };
    const state = (empty: boolean | null) =>
      followedChecks(detail, {
        mode: 'on',
        columns: 5,
        databases:
          empty === null
            ? null
            : [claims, { scannedAt: null, unsure: false, empty }],
      }).find(c => c.id === 'masking.scanned')?.state;
    expect(state(true)).toBe('pass');
    expect(state(false)).toBe('fail');
    expect(state(null)).toBe('fail');
  });
});
