/**
 * The keys every install comes with; the admin interface itself uses one. A
 * key that was made together with its role has no creator either.
 */
export function isBuiltIn(key: {
  roleId?: number | null;
  createdById?: number | null;
}): boolean {
  return key.roleId == null && key.createdById == null;
}
