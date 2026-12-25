import { parseDfDate } from '../utilities/access-usage';
import { AppFact, SETUP_NAV, SetupFacts } from './setup.logic';
import {
  ApiRow,
  AwayStep,
  Goal,
  GoalId,
  GoalState,
  GoalStep,
  ROW_STEPS,
  RowStep,
  SetupId,
  SetupItem,
  SetupLink,
  SetupState,
  StepId,
} from './setup.types';

/** Step -> when it comes back, in milliseconds. */
export type LaterChoices = Partial<Record<StepId, number | 'never'>>;

const GOALS: Record<GoalId, StepId[]> = {
  live: ['api', 'access', 'call'],
  protected: ['limit', 'scan', 'mask', 'baseline'],
  agents: ['mcp', 'catalog', 'agentCall'],
  team: ['admin', 'alert', 'sso'],
};
/** The "not needed" mark that takes a step away for everyone. */
const MARKS: Partial<Record<StepId, SetupId>> = {
  access: 'key',
  call: 'call',
  limit: 'limit',
  scan: 'mask',
  mask: 'mask',
  baseline: 'baseline',
  mcp: 'mcp',
  catalog: 'catalog',
  admin: 'admin',
  alert: 'alert',
  sso: 'sso',
};
/** A refusal older than this no longer asks for anyone. */
const REFUSED_MS = 7 * 86_400_000;

/** Four short goals, from the same facts as every other setup light. */
export function deriveGoals(
  state: SetupState,
  facts: SetupFacts,
  dismissed: ReadonlySet<string>,
  later: LaterChoices,
  now: number
): GoalState {
  const away: AwayStep[] = [];
  const goals: Goal[] = [];
  for (const id of Object.keys(GOALS) as GoalId[]) {
    const steps: GoalStep[] = [];
    let waiting = false;
    for (const stepId of GOALS[id]) {
      const step = findStep(stepId, state, facts);
      if (!step) continue;
      const until = later[stepId];
      const mark = MARKS[stepId];
      if (step.done) {
        steps.push(step);
      } else if (mark && dismissed.has(mark)) {
        away.push({ ...step, until: 'everyone' });
      } else if (until === 'never' || (until && until > now)) {
        away.push({ ...step, until });
        waiting ||= until !== 'never';
      } else {
        steps.push(step);
      }
    }
    const done = steps.filter(step => step.done).length;
    // Nothing left to do now, but a step comes back: neither open nor done.
    if (done < steps.length || (done && !waiting)) {
      goals.push({ id, steps, done, finished: done === steps.length });
    }
  }
  const isNext = (step: GoalStep) => !step.done;
  const current =
    goals.find(goal => goal.steps.some(step => step.urgent)) ??
    goals.find(goal => !goal.finished);
  const next =
    current?.steps.find(step => step.urgent) ?? current?.steps.find(isNext);
  return { goals, current, next, away };
}

/** undefined = this license, this person or this instance has no such step. */
function findStep(
  id: StepId,
  state: SetupState,
  facts: SetupFacts
): GoalStep | undefined {
  if ((ROW_STEPS as readonly string[]).includes(id)) {
    return state.rows.length || id === 'access' || id === 'call'
      ? apiStep(id as RowStep, state)
      : undefined;
  }
  if (id === 'agentCall') {
    if (facts.agentCalls == null || !facts.mcp) return undefined;
    const server = facts.mcp[0];
    return {
      id,
      done: facts.agentCalls > 0,
      link: {
        path: server
          ? `${SETUP_NAV.mcp}/${server.id}`
          : `${SETUP_NAV.mcp}/create`,
      },
    };
  }
  const item = state.items.find(i => i.id === id);
  if (!item || item.locked) return undefined;
  const link =
    id === 'catalog' && item.state !== 'ok' && databaseOf(state)
      ? { path: `${SETUP_NAV.catalog}/${databaseOf(state)}` }
      : item.link;
  return { id, done: item.state === 'ok', link };
}

const databaseOf = (state: SetupState) =>
  state.rows.find(row => row.link.includes('/database/'))?.name;

function apiStep(id: RowStep, state: SetupState): GoalStep | undefined {
  const { rows } = state;
  const done = rows.filter(row => row.steps[id] === 'done');
  const open = rows.filter(row => row.steps[id] === 'open');
  if (!done.length && !open.length) return marked(id, state);
  const called = open.filter(row => row.keys.length > 0);
  if (id === 'mask') {
    const count = sum(open, row => row.personal?.columns);
    return {
      ...stepFor(id, open[0] ?? done[0]),
      api: open.length === 1 ? open[0].label : undefined,
      done: !open.length,
      count,
      urgent: open.some(row => row.personal?.readable),
      // The switch is for the whole instance, on the same page.
      link: { path: SETUP_NAV.mask },
    };
  }
  if (id === 'scan') {
    return { ...stepFor(id, open[0] ?? done[0]), done: !open.length };
  }
  if (id === 'limit') {
    // What nobody can call does not need one yet.
    const row = called[0] ?? (done.length ? undefined : open[0]);
    return { ...stepFor(id, row ?? done[0]), done: !row };
  }
  // The others count once they work for one API.
  const row = done[0] ?? (id === 'call' ? called[0] : undefined) ?? open[0];
  return { ...stepFor(id, row), done: done.length > 0 };
}

/** Nothing open or done because everyone's mark covers all of it. */
function marked(id: RowStep, state: SetupState): GoalStep | undefined {
  const mark = MARKS[id];
  const item: SetupItem | undefined = state.items.find(i => i.id === mark);
  return item?.dismissed && state.rows.length
    ? { id, done: false, link: item.link }
    : undefined;
}

function stepFor(id: RowStep, row: ApiRow): Omit<GoalStep, 'done'> {
  const count = id === 'scan' ? row.personal?.review : row.personal?.columns;
  return {
    id,
    api: row.label,
    ...(id === 'scan' || id === 'mask' ? { count } : {}),
    link: linkOf(id, row),
  };
}

function linkOf(id: RowStep, row: ApiRow): SetupLink {
  switch (id) {
    case 'access':
      return { path: row.link, query: { access: 1 } };
    case 'call':
      return { path: row.link };
    case 'limit':
      return row.ports.limit.link;
    case 'scan':
      return {
        path: SETUP_NAV.mask,
        query: row.personal?.review
          ? { service: row.name, filter: 'review' }
          : { service: row.name },
      };
    case 'mask':
      return row.ports.mask.link;
    case 'mcp':
      return row.ports.mcp.link;
  }
}

/** The next step on one API. A first call is not a chore, so it is left out. */
export function nextFor(
  row: ApiRow,
  isAway: (id: StepId) => boolean
): GoalStep | undefined {
  const id = ROW_STEPS.find(
    step => step !== 'call' && row.steps[step] === 'open' && !isAway(step)
  );
  return id && { ...stepFor(id, row), done: false };
}

export interface FinishedStep {
  id: StepId;
  /** The API it was finished on. */
  apiId?: number;
  api?: string;
}

/** What went from open to done between two readings. */
export function finishedBetween(
  before: { state: SetupState; goals: GoalState },
  after: { state: SetupState; goals: GoalState }
): FinishedStep | undefined {
  // A new API opens steps rather than finishing one; its own page leads on.
  if (before.state.rows.length !== after.state.rows.length) return undefined;
  for (const row of after.state.rows) {
    const old = before.state.rows.find(r => r.id === row.id);
    const id = ROW_STEPS.find(
      step => old?.steps[step] === 'open' && row.steps[step] === 'done'
    );
    if (id) return { id, apiId: row.id, api: row.label };
  }
  const steps = (state: GoalState) => [
    ...state.goals.flatMap(goal => goal.steps),
    ...state.away,
  ];
  const old = steps(before.goals);
  const step = steps(after.goals).find(
    ({ id, done }) => done && old.some(o => o.id === id && !o.done)
  );
  return step && { id: step.id };
}

/**
 * Keys refused lately, where neither the key nor its role was edited since: a
 * running one that lacks access, or a stopped one that somebody still uses.
 */
export function refusedKeys(facts: SetupFacts, now: number): AppFact[] {
  const time = (at?: string | null) => parseDfDate(at)?.getTime() ?? 0;
  return (facts.apps ?? []).filter(app => {
    // The keys the interface itself uses have no role.
    if (!app.roleId) return false;
    const usage = facts.usage?.find(row => row.subjectId === app.id);
    const denied = time(usage?.lastDeniedAt);
    const role = facts.roles?.find(r => r.id === app.roleId);
    return (
      now - denied < REFUSED_MS &&
      denied > time(app.lastModifiedDate) &&
      (app.isActive === false || denied > time(role?.lastModifiedDate))
    );
  });
}

/** Sidebar path -> number of things there that need a person now. */
export function needsByPath(
  state: SetupState,
  facts: SetupFacts,
  dismissed: ReadonlySet<string>,
  now: number
): Map<string, number> {
  const needs = new Map<string, number>();
  const refused = refusedKeys(facts, now).length;
  if (refused) needs.set(SETUP_NAV.key, refused);
  const readable = dismissed.has('mask')
    ? 0
    : sum(state.rows, row =>
        row.steps.mask === 'open' ? row.personal?.readable : 0
      );
  if (readable) needs.set(SETUP_NAV.mask, readable);
  return needs;
}

/** Sidebar path -> 1 for what this instance could use and does not. */
export function newByPath(
  state: SetupState,
  isAway: (id: StepId) => boolean
): Map<string, number> {
  const paths = new Map<string, number>();
  // Before the first API none of it has anything to work on.
  if (!state.rows.length) return paths;
  for (const item of state.items) {
    const unused = item.of === undefined ? true : !item.done;
    const steps = (Object.keys(MARKS) as StepId[]).filter(
      step => MARKS[step] === item.id
    );
    if (
      item.state === 'open' &&
      unused &&
      item.id !== 'call' &&
      !(steps.length && steps.every(isAway))
    ) {
      paths.set(SETUP_NAV[item.id], 1);
    }
  }
  return paths;
}

function sum<T>(list: T[], of: (item: T) => number | undefined): number {
  return list.reduce((total, item) => total + (of(item) ?? 0), 0);
}

/** The shared "not needed" mark behind a step. */
export function markOf(id: StepId): SetupId | undefined {
  return MARKS[id];
}
