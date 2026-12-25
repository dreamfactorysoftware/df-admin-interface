export type LimitTableRowData = {
  id: number;
  name: string;
  limitType: string;
  /** What the limit counts: verb, service with endpoint, role and user. */
  target: string;
  limitRate: string;
  limitCounter: string;
  active: boolean;
};

export const LIMIT_TYPES = [
  { value: 'instance', label: 'limits.limitTypes.instance' },
  { value: 'instance.user', label: 'limits.limitTypes.user' },
  { value: 'instance.each_user', label: 'limits.limitTypes.eachUser' },
  { value: 'instance.service', label: 'limits.limitTypes.service' },
  { value: 'instance.role', label: 'limits.limitTypes.role' },
  { value: 'instance.user.service', label: 'limits.limitTypes.serviceByUser' },
  {
    value: 'instance.each_user.service',
    label: 'limits.limitTypes.serviceByEachUser',
  },
  { value: 'instance.service.endpoint', label: 'limits.limitTypes.endpoint' },
  {
    value: 'instance.user.service.endpoint',
    label: 'limits.limitTypes.endpointByUser',
  },
  {
    value: 'instance.each_user.service.endpoint',
    label: 'limits.limitTypes.endpointByEachUser',
  },
];

/** What the list shows of each limit; the route and a refresh both need it. */
export const LIMIT_RELATIONS =
  'service_by_service_id,role_by_role_id,user_by_user_id,limit_cache_by_limit_id';
