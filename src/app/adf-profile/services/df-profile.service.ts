import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { URLS } from 'src/app/shared/constants/urls';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { SHOW_LOADING_HEADER } from 'src/app/shared/constants/http-headers';
import { toastOff } from 'src/app/shared/utilities/http-contexts';
import { tap } from 'rxjs';
import { UserProfile } from '../../shared/types/user';

@Injectable()
export class DfProfileService {
  constructor(
    private http: HttpClient,
    private userDataService: DfUserDataService
  ) {}

  get url() {
    return this.userDataService.userData?.isSysAdmin
      ? URLS.ADMIN_PROFILE
      : URLS.USER_PROFILE;
  }

  getProfile() {
    return this.http.get<UserProfile>(this.url, {
      headers: SHOW_LOADING_HEADER,
      context: toastOff(),
    });
  }

  saveProfile(profile: UserProfile) {
    return this.http
      .put<UserProfile & { sessionToken?: string }>(this.url, profile, {
        headers: SHOW_LOADING_HEADER,
        context: toastOff(),
      })
      .pipe(
        tap(({ sessionToken }) => {
          // A new email address ends the old session; the server sends the
          // next one along.
          if (sessionToken) {
            this.userDataService.token = sessionToken;
            // Who has to sign in again is asked for the new address.
            Object.assign(this.userDataService.userData ?? {}, {
              email: profile.email,
              sessionToken,
            });
          }
        })
      );
  }
}
