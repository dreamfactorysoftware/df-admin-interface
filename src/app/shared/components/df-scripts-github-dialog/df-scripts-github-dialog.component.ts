import { Component, Inject, OnInit } from '@angular/core';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatInputModule } from '@angular/material/input';
import { MatFormFieldModule } from '@angular/material/form-field';
import {
  FormBuilder,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { NgIf } from '@angular/common';
import { TranslocoPipe } from '@ngneat/transloco';
import { GITHUB_REPO_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { UntilDestroy } from '@ngneat/until-destroy';
import { isValidHttpUrl } from '../../utilities/url';

/** github.com/owner/repo/blob/branch/path/to/file.ext */
const SCRIPT_FILE = /\.(js|json|py|php|txt|ya?ml)/;

const isScriptUrl = (url: string) =>
  url.includes('github') && SCRIPT_FILE.test(url);

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-scripts-github-dialog',
  templateUrl: './df-scripts-github-dialog.component.html',
  styleUrls: ['./df-scripts-github-dialog.component.scss'],
  standalone: true,
  imports: [
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    ReactiveFormsModule,
    NgIf,
    TranslocoPipe,
  ],
})
export class DfScriptsGithubDialogComponent implements OnInit {
  isGitRepoPrivate = false;
  failed = false;
  formGroup: FormGroup;
  repoOwner: string;
  repoName: string;
  fileName: string;

  constructor(
    @Inject(GITHUB_REPO_SERVICE_TOKEN) private githubService: DfBaseCrudService,
    private formBuilder: FormBuilder,
    private dialogRef: MatDialogRef<DfScriptsGithubDialogComponent>
  ) {
    this.formGroup = formBuilder.group({
      url: ['', [Validators.required, this.urlValidator]],
    });
  }

  ngOnInit(): void {
    this.formGroup.controls['url'].valueChanges.subscribe((url: string) => {
      this.failed = false;
      if (!isValidHttpUrl(url) || !isScriptUrl(url)) return;
      const path = url.substring(url.indexOf('.com/') + 5).split('/');
      this.repoOwner = path[0];
      this.repoName = path[1];
      this.fileName = path.slice(4).join('/');
      this.githubService
        .get<{ private: boolean }>(`${this.repoOwner}/${this.repoName}`, {
          includeCacheControl: false,
        })
        .subscribe({
          next: repo => this.askForSignIn(repo.private),
          // GitHub answers 404 for a private repository.
          error: () => this.askForSignIn(true),
        });
    });
  }

  private askForSignIn(needed: boolean): void {
    this.isGitRepoPrivate = needed;
    for (const name of ['username', 'password']) {
      if (needed) {
        this.formGroup.addControl(
          name,
          this.formBuilder.control('', Validators.required)
        );
      } else {
        this.formGroup.removeControl(name);
      }
    }
  }

  urlValidator(control: FormControl) {
    return isScriptUrl(control.value ?? '') ? null : { invalidUrl: true };
  }

  onUpload() {
    this.formGroup.markAllAsTouched();
    if (this.formGroup.invalid) return;
    this.failed = false;
    this.githubService
      .getFileContent(
        `${this.repoOwner}/${this.repoName}/contents/${this.fileName}`,
        this.formGroup.value.username,
        this.formGroup.value.password
      )
      .subscribe({
        next: data => this.dialogRef.close({ data }),
        error: () => (this.failed = true),
      });
  }
}
