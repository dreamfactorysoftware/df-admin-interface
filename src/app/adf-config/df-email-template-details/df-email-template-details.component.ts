import { TextFieldModule } from '@angular/cdk/text-field';
import { NgIf } from '@angular/common';
import { Component, Inject, OnInit } from '@angular/core';
import {
  FormBuilder,
  FormGroup,
  Validators,
  ReactiveFormsModule,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { UntilDestroy } from '@ngneat/until-destroy';
import { DfAlertComponent } from 'src/app/shared/components/df-alert/df-alert.component';
import { DfDisclosureComponent } from 'src/app/shared/components/df-disclosure/df-disclosure.component';
import { EMAIL_TEMPLATES_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { HasUnsavedChanges } from 'src/app/shared/guards/unsaved-changes.guard';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import {
  EmailTemplate,
  EmailTemplatePayload,
} from '../../shared/types/email-templates';
import { fieldError, showSaveErrors } from '../form-errors';

/** Fields kept behind the disclosure; it opens when one of them is set. */
const MORE_FIELDS = [
  'senderName',
  'senderEmail',
  'replyToName',
  'replyToEmail',
  'cc',
  'bcc',
  'attachment',
];

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-email-template-details',
  templateUrl: './df-email-template-details.component.html',
  styleUrls: ['./df-email-template-details.component.scss'],
  standalone: true,
  imports: [
    DfAlertComponent,
    DfDisclosureComponent,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    NgIf,
    ReactiveFormsModule,
    TextFieldModule,
    TranslocoPipe,
  ],
})
export class DfEmailTemplateDetailsComponent
  implements OnInit, HasUnsavedChanges
{
  emailTemplateForm: FormGroup;
  editApp: EmailTemplate;
  alertMsg = '';
  showMore = false;

  constructor(
    @Inject(EMAIL_TEMPLATES_SERVICE_TOKEN)
    private crudService: DfBaseCrudService,
    private fb: FormBuilder,
    private router: Router,
    private activatedRoute: ActivatedRoute,
    private snackbarService: DfSnackbarService
  ) {
    this.emailTemplateForm = this.fb.group({
      name: ['', Validators.required],
      description: [''],
      to: [''],
      cc: [''],
      bcc: [''],
      subject: [''],
      attachment: [''],
      body: [''],
      senderName: [''],
      senderEmail: [''],
      replyToName: [''],
      replyToEmail: [''],
      id: [null],
    });
  }

  ngOnInit() {
    this.activatedRoute.data.subscribe(({ data }) => {
      this.editApp = data;
    });
    if (this.editApp) {
      this.snackbarService.setSnackbarLastEle(this.editApp.name, true);
      this.emailTemplateForm.patchValue({
        name: this.editApp.name,
        description: this.editApp.description,
        to: this.editApp.to,
        cc: this.editApp.cc,
        bcc: this.editApp.bcc,
        subject: this.editApp.subject,
        attachment: this.editApp.attachment,
        body: this.editApp.bodyHtml,
        senderName: this.editApp.fromName,
        senderEmail: this.editApp.fromEmail,
        replyToName: this.editApp.replyToName,
        replyToEmail: this.editApp.replyToEmail,
        id: this.editApp.id,
      });
      this.showMore = MORE_FIELDS.some(
        name => this.emailTemplateForm.value[name]
      );
    }
  }

  hasUnsavedChanges(): boolean {
    return this.emailTemplateForm.dirty;
  }

  errorOf = (name: string) => fieldError(this.emailTemplateForm.controls[name]);

  goBack() {
    this.router.navigate(['../'], { relativeTo: this.activatedRoute });
  }

  onSubmit() {
    if (this.emailTemplateForm.invalid) {
      this.emailTemplateForm.markAllAsTouched();
      return;
    }
    this.alertMsg = '';

    const payload: EmailTemplatePayload = {
      name: this.emailTemplateForm.value.name,
      description: this.emailTemplateForm.value.description,
      to: this.emailTemplateForm.value.to,
      cc: this.emailTemplateForm.value.cc,
      bcc: this.emailTemplateForm.value.bcc,
      subject: this.emailTemplateForm.value.subject,
      attachment: this.emailTemplateForm.value.attachment,
      bodyHtml: this.emailTemplateForm.value.body,
      fromName: this.emailTemplateForm.value.senderName,
      fromEmail: this.emailTemplateForm.value.senderEmail,
      replyToName: this.emailTemplateForm.value.replyToName,
      replyToEmail: this.emailTemplateForm.value.replyToEmail,
    };

    const id = this.emailTemplateForm.value.id;
    const save$ = id
      ? this.crudService.update(id, payload, {
          errorHandling: 'toast-off',
          snackbarSuccess: 'emailTemplates.alerts.updateSuccess',
        })
      : this.crudService.create(
          { resource: [payload] },
          {
            errorHandling: 'toast-off',
            snackbarSuccess: 'emailTemplates.alerts.createSuccess',
          }
        );
    save$.subscribe({
      next: () => {
        this.emailTemplateForm.markAsPristine();
        this.goBack();
      },
      error: err => {
        this.alertMsg = showSaveErrors(this.emailTemplateForm, err);
        // A message at a hidden field would not be seen.
        this.showMore ||= MORE_FIELDS.some(
          name => this.emailTemplateForm.controls[name].invalid
        );
      },
    });
  }
}
