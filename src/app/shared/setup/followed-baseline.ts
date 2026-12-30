import {
  MaskingState,
  trueDetail,
} from 'src/app/adf-compliance/compliance-truth';
import { openByHarm, titleOf } from 'src/app/adf-compliance/compliance-words';
import {
  BaselineControl,
  BaselineDetail,
} from 'src/app/adf-compliance/compliance.types';
import { FollowedCheck } from './setup.types';

/**
 * The checks of a baseline as the Compliance page has them, in its order. Those
 * that only a person can check are in neither count.
 */
export function followedChecks(
  detail: BaselineDetail,
  state: MaskingState | null
): FollowedCheck[] {
  const { controls } = trueDetail(detail, state);
  const of = (state: BaselineControl['status']) =>
    controls.filter(c => c.status === state);
  return [
    ...openByHarm(controls),
    ...of('inactive'),
    ...of('empty'),
    ...of('pass'),
  ].map(c => ({
    id: c.id,
    title: titleOf(c),
    state: c.status as FollowedCheck['state'],
  }));
}
