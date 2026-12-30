import type { Rehearsal } from '../rehearsal/rehearsal.types';
import { getsMore } from './gets-more';

const reader = (id: string, now?: string, then?: string) => ({
  kind: 'key' as const,
  id,
  name: `Key ${id}`,
  now,
  then,
});
const answer = (...readers: Array<ReturnType<typeof reader>>) =>
  ({
    callers: [
      { kind: 'key', id: '2', calls: 5 },
      { kind: 'key', id: '3', calls: 90 },
    ],
    callsDays: 7,
    canRead: {
      columns: [{ table: 'claims', column: 'born', callers: readers, more: 1 }],
      more: 0,
    },
  }) as unknown as Rehearsal;

describe('who gets more when a column is not personal', () => {
  it('names them with their calls, the busiest first', () => {
    expect(
      getsMore(
        answer(
          reader('1', 'real', 'real'),
          reader('2', 'masked', 'real'),
          reader('3', 'masked', 'real'),
          reader('4', 'masked', 'masked')
        )
      )
    ).toEqual({
      callers: [
        { name: 'Key 3', columns: ['claims.born'], opened: [], calls: 90 },
        { name: 'Key 2', columns: ['claims.born'], opened: [], calls: 5 },
      ],
      more: 1,
      days: 7,
    });
  });

  it('names nobody where the server does not say how it comes now', () => {
    expect(getsMore(answer(reader('2')))).toMatchObject({
      callers: [],
      more: 0,
    });
  });
});
