/** A cheap read per API group that tells whether the API answers. */
export const healthCheckEndpoints: Record<string, string> = {
  Database: '/_schema',
  File: '/',
};
