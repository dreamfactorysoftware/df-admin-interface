import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, forkJoin, map, of } from 'rxjs';
import { URLS } from 'src/app/shared/constants/urls';
import { UserProfile } from 'src/app/shared/types/user';
import { silent } from 'src/app/shared/utilities/http-contexts';

/** What a person has done with the invitation; a key of userManagement. */
export function inviteState(
  user: Pick<UserProfile, 'confirmed' | 'expired'>
): 'confirmed' | 'invited' | 'expired' {
  if (user.confirmed) return 'confirmed';
  return user.expired ? 'expired' : 'invited';
}

export interface Names {
  keys: Map<number, string>;
  roles: Map<number, string>;
}

/** "Portal: Analyst" per key a person has a role for. */
export function rolesPerKey(
  user: Pick<UserProfile, 'userToAppToRoleByUserId'>,
  { keys, roles }: Names
): string[] {
  return (user.userToAppToRoleByUserId ?? []).map(({ appId, roleId }) => {
    const role = roles.get(roleId) ?? `#${roleId}`;
    const key = keys.get(appId);
    return key ? `${key}: ${role}` : role;
  });
}

type Named = { resource?: Array<{ id: number; name: string }> };

/** Keys and roles by id, for lists that only have the ids. */
@Injectable({ providedIn: 'root' })
export class NamesService {
  private http = inject(HttpClient);

  read(): Observable<Names> {
    return forkJoin([this.names(URLS.APP), this.names(URLS.ROLES)]).pipe(
      map(([keys, roles]) => ({ keys, roles }))
    );
  }

  private names(url: string): Observable<Map<number, string>> {
    return this.http
      .get<Named>(url, {
        params: { fields: 'id,name', limit: 0 },
        context: silent(),
      })
      .pipe(
        map(res => new Map((res.resource ?? []).map(r => [r.id, r.name]))),
        catchError(() => of(new Map<number, string>()))
      );
  }
}
