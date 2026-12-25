import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslocoService } from '@ngneat/transloco';
import { DfBreakpointService } from 'src/app/shared/services/df-breakpoint.service';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import { DfProfileComponent } from './df-profile.component';
import { DfProfileService } from '../services/df-profile.service';
import { UserProfile } from 'src/app/shared/types/user';
import { DfPasswordService } from 'src/app/adf-user-management/services/df-password.service';
import { HttpTestingController } from '@angular/common/http/testing';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { of } from 'rxjs';
import { createTestBedConfig } from 'src/app/shared/utilities/testbed-config';

const mockProfile: Partial<UserProfile> = {
  username: 'whenlin',
  firstName: 'dev',
  lastName: 'guy',
  name: 'test-user',
  email: 'test@test.com',
  phone: '1212121313',
  securityQuestion: '',
  defaultAppId: 1,
  oauthProvider: '',
  adldap: '',
};

describe('DfProfileComponent', () => {
  let component: DfProfileComponent;
  let fixture: ComponentFixture<DfProfileComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule(
      createTestBedConfig(
        DfProfileComponent,
        [
          DfSystemConfigDataService,
          DfBreakpointService,
          DfProfileService,
          DfPasswordService,
          TranslocoService,
        ],
        {
          data: { ...mockProfile },
        }
      )
    );

    fixture = TestBed.createComponent(DfProfileComponent);
    component = fixture.componentInstance;
    component.ngOnInit();
    fixture.detectChanges();
  });

  afterEach(() => {
    jest.clearAllMocks();
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('user profile is updated given the form input is valid and the save button was clicked', () => {
    const profileSpy = jest.spyOn(DfProfileService.prototype, 'saveProfile');

    component.profileForm.patchValue({
      profileDetailsGroup: {
        name: 'asparagus',
      },
    });

    component.profileForm.markAsDirty();

    component.updateProfile();

    expect(profileSpy).toHaveBeenCalled();
  });

  it('user profile is not updated given the form input is invalid and the save button was clicked', () => {
    const profileSpy = jest.spyOn(DfProfileService.prototype, 'saveProfile');

    component.profileForm.patchValue({
      profileDetailsGroup: {
        name: '',
        email: '',
      },
    });

    component.profileForm.markAsDirty();

    component.updateProfile();

    expect(profileSpy).not.toHaveBeenCalled();
  });

  it('The current password input is not visible by default', () => {
    expect(component.profileForm.get('currentPassword')).toBeFalsy();
  });

  it('The current password input is visible when the email is changed', () => {
    component.profileForm.patchValue({
      profileDetailsGroup: {
        email: '',
      },
    });

    expect(component.profileForm.get('currentPassword')).toBeTruthy();
  });

  it('security question is updated given the form input is valid and the save button was clicked', () => {
    const profileSpy = jest.spyOn(DfProfileService.prototype, 'saveProfile');

    component.securityQuestionForm.patchValue({
      securityQuestion: 'What is your favorite drink?',
      securityAnswer: 'water',
    });

    component.securityQuestionForm.markAsDirty();

    component.updateSecurityQuestion();

    expect(profileSpy).toHaveBeenCalled();
  });

  it('password is updated given the form input is valid and the save button was clicked', () => {
    const passwordServiceSpy = jest.spyOn(
      DfPasswordService.prototype,
      'updatePassword'
    );

    component.updatePasswordForm.patchValue({
      oldPassword: 'password',
      newPassword: 'sixteen-chars-pw',
      confirmPassword: 'sixteen-chars-pw',
    });

    component.updatePasswordForm.markAsDirty();

    component.updatePassword();

    expect(passwordServiceSpy).toHaveBeenCalled();
  });

  it('password is not updated given the form input is invalid and the save button was clicked', () => {
    const passwordServiceSpy = jest.spyOn(
      DfPasswordService.prototype,
      'updatePassword'
    );
    component.updatePasswordForm.patchValue({
      oldPassword: 'password',
      newPassword: 'password1',
      confirmPassword: 'password2',
    });

    component.updatePasswordForm.markAsDirty();

    component.updatePassword();

    expect(passwordServiceSpy).not.toHaveBeenCalled();
  });

  it('keeps the session when a new email address renews it', () => {
    component.profileForm.patchValue({
      profileDetailsGroup: { email: 'new@test.com' },
      currentPassword: 'password',
    });
    component.updateProfile();
    const request = TestBed.inject(HttpTestingController).expectOne(
      ({ method }) => method === 'PUT'
    );
    expect(request.request.body.currentPassword).toBe('password');
    request.flush({ success: true, sessionToken: 'next' });
    expect(TestBed.inject(DfUserDataService).token).toBe('next');
    expect(component.profileForm.contains('currentPassword')).toBe(false);
  });

  it('asks for an answer when only the question is filled in', () => {
    const save = jest.spyOn(DfProfileService.prototype, 'saveProfile');
    component.securityQuestionForm.patchValue({ securityQuestion: 'Drink?' });
    component.updateSecurityQuestion();
    expect(save).not.toHaveBeenCalled();
    expect(
      component.securityQuestionForm.get('securityAnswer')?.hasError('required')
    ).toBe(true);
  });

  it('does not accept a confirmation that no longer matches', () => {
    component.updatePasswordForm.patchValue({
      oldPassword: 'password',
      newPassword: 'sixteen-chars-pw',
      confirmPassword: 'sixteen-chars-pw',
    });
    component.updatePasswordForm.patchValue({
      newPassword: 'another-sixteen-chars-pw',
    });
    expect(component.updatePasswordForm.valid).toBe(false);
  });

  it('counts input in any of its forms as unsaved until it is saved', () => {
    expect(component.hasUnsavedChanges()).toBe(false);
    component.updatePasswordForm.get('oldPassword')?.markAsDirty();
    expect(component.hasUnsavedChanges()).toBe(true);
    component.updatePasswordForm.reset();
    component.profileForm.markAsDirty();
    expect(component.hasUnsavedChanges()).toBe(true);
    jest
      .spyOn(DfProfileService.prototype, 'saveProfile')
      .mockReturnValueOnce(of({ success: true }) as never);
    component.updateProfile();
    expect(component.hasUnsavedChanges()).toBe(false);
  });
});
