import { control, detail } from './compliance-testing';
import {
  countChecks,
  exportCsv,
  trueControl,
  trueDetail,
} from './compliance-truth';

const preview = { mode: 'preview' as const, columns: 40 };
const on = { mode: 'on' as const, columns: 40 };
const empty = { mode: 'on' as const, columns: 0 };

describe('checks as they hold now', () => {
  it.each([
    'masking.format',
    'access.ai',
    'access.admins_all',
    'access.grant_expiry',
    'access.roles_restricted',
    'platform.root_admin',
  ])('%s passes only while masking is on', id => {
    expect(trueControl(control({ id }), on).status).toBe('pass');
    expect(trueControl(control({ id }), preview).status).toBe('inactive');
    expect(
      trueControl(control({ id }), { mode: 'off', columns: 40 }).status
    ).toBe('inactive');
  });

  it('believes a server that looks at the mode itself', () => {
    const c = control({ id: 'access.admins_all', code: 'ok' });
    expect(trueControl(c, preview)).toBe(c);
  });

  it('a failing check stays open whatever the mode', () => {
    const c = control({ id: 'access.ai', status: 'fail' });
    expect(trueControl(c, preview)).toBe(c);
  });

  it('checks that need no masking stay as the server has them', () => {
    const c = control({ id: 'platform.https' });
    expect(trueControl(c, preview)).toBe(c);
    expect(trueControl(control({ id: 'masking.review' }), preview).status).toBe(
      'pass'
    );
  });

  it('with no column scanned there is nothing to check, passed or failed', () => {
    for (const id of ['masking.review', 'masking.classes', 'masking.format']) {
      expect(trueControl(control({ id }), empty).status).toBe('empty');
      expect(trueControl(control({ id, status: 'fail' }), empty).status).toBe(
        'empty'
      );
    }
    const never = control({ id: 'masking.scanned', status: 'fail' });
    expect(trueControl(never, empty)).toBe(never);
    expect(trueControl(control({ id: 'masking.scanned' }), empty).status).toBe(
      'empty'
    );
  });

  it('waits for masking also when the server says so itself', () => {
    const c = control({
      id: 'access.ai',
      status: 'fail',
      detail: 'Masking is prepared, but masking is in Preview: not yet.',
    });
    expect(trueControl(c, preview).status).toBe('inactive');
    expect(trueControl(c, on).status).toBe('fail');
    const coded = { ...c, detail: 'Reworded.', code: 'waits_for_masking' };
    expect(trueControl(coded, preview).status).toBe('inactive');
    const other = { ...c, code: 'all_admins' };
    expect(trueControl(other, preview).status).toBe('fail');
  });

  describe('a database without tables', () => {
    const now = Date.parse('2026-12-25T00:00:00Z');
    const scanned = (scannedAt: string | null) => ({
      scannedAt,
      unsure: false,
      empty: false,
    });
    const none = { scannedAt: null, unsure: false, empty: true };
    const at = (id: string, databases: unknown[], mode = 'on') =>
      trueControl(
        control({ id, title: 'Scanned in the last 30 days', status: 'fail' }),
        { mode, columns: 40, databases } as never,
        now
      ).status;

    it('keeps no check about scanning open by itself', () => {
      const fresh = scanned('2026-12-20T00:00:00Z');
      expect(at('masking.mode', [fresh, none])).toBe('pass');
      expect(at('masking.scanned', [fresh, none])).toBe('pass');
      expect(at('masking.mode', [none])).toBe('empty');
      expect(at('masking.mode', [fresh, none], 'preview')).toBe('fail');
    });

    it('hides no other reason', () => {
      const old = scanned('2026-10-01T00:00:00Z');
      expect(at('masking.scanned', [old, none])).toBe('fail');
      expect(at('masking.mode', [scanned(null), none])).toBe('fail');
      expect(at('masking.mode', [scanned(null)])).toBe('fail');
      expect(at('platform.https', [old, none])).toBe('fail');
    });
  });

  it('with the mode unread, nothing that needs masking passes by itself', () => {
    const d = detail({
      controls: [
        control({ id: 'masking.mode', status: 'fail' }),
        control({ id: 'access.ai' }),
      ],
    });
    expect(trueDetail(d, null).controls[1].status).toBe('inactive');
  });

  it('counts only what is true, out of everything that can be checked', () => {
    const n = countChecks(
      (['pass', 'fail', 'inactive', 'empty', 'manual', 'na'] as const).map(
        status => control({ status })
      )
    );
    expect([n.pass, n.checked, n.manual]).toEqual([1, 4, 1]);
  });

  it('writes a CSV any spreadsheet opens as text', () => {
    const csv = exportCsv(
      detail({
        frameworks: ['A', 'B'],
        controls: [
          control({ title: 'Say "no", twice', detail: '=1+1', refs: ['x'] }),
        ],
      }),
      {
        instance: 'df.example',
        preparedBy: 'Ada',
        mode: 'on',
        at: 'now',
        inactive: '',
        empty: '',
        note: c => (c.status === 'pass' ? '2 columns left out.' : null),
        cleared: null,
      },
      'Not a certification.'
    );
    const [head, row, end] = csv.split('\n');
    expect(head.split(',').slice(-3)).toEqual([
      'instance',
      'prepared_by',
      'masking_mode',
    ]);
    expect(row).toBe(
      `hipaa,HIPAA,masking.mode,"Say ""no"", twice",pass,'=1+1 2 columns left out.,x,now,A; B,Not a certification.,df.example,Ada,on`
    );
    expect(end).toBe('');
  });
});
