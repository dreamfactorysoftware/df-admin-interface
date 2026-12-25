import { Component, Input, OnInit } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { TranslocoPipe } from '@ngneat/transloco';
import { readAsText } from '../../utilities/file';
import { DfScriptsGithubDialogComponent } from '../df-scripts-github-dialog/df-scripts-github-dialog.component';
import { DfAceEditorComponent } from '../df-ace-editor/df-ace-editor.component';

/** An editor that can be filled from a local file or from GitHub. */
@Component({
  selector: 'df-file-github',
  templateUrl: './df-file-github.component.html',
  styleUrls: ['./df-file-github.component.scss'],
  standalone: true,
  imports: [
    MatButtonModule,
    MatDialogModule,
    ReactiveFormsModule,
    TranslocoPipe,
    DfAceEditorComponent,
  ],
})
export class DfFileGithubComponent implements OnInit {
  @Input({ required: true }) type: FormControl;
  @Input({ required: true }) contentText: string;
  @Input({ required: true }) content: FormControl;

  constructor(private dialog: MatDialog) {}

  ngOnInit(): void {
    this.content.setValue(this.contentText);
  }

  fileUpload(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    readAsText(file).subscribe(value => this.replaceContent(value));
    // Picking the same file again must fire another change.
    input.value = '';
  }

  githubImport() {
    this.dialog
      .open(DfScriptsGithubDialogComponent)
      .afterClosed()
      .subscribe(result => {
        if (result) this.replaceContent(fromBase64(result.data.content));
      });
  }

  private replaceContent(text: string): void {
    this.content.setValue(text);
    this.content.markAsDirty();
  }
}

/** GitHub sends UTF-8 bytes in base64; atob alone garbles accents. */
function fromBase64(text: string): string {
  const bytes = Uint8Array.from(atob(text), c => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
