import {
  AfterViewInit,
  Component,
  ElementRef,
  Input,
  ViewChild,
  ViewEncapsulation,
} from '@angular/core';
import SwaggerUI from 'swagger-ui';

/**
 * Swagger UI and its stylesheet, in a chunk of their own. Loaded only when
 * someone opens the raw spec.
 */
@Component({
  selector: 'df-swagger-embed',
  standalone: true,
  template: '<div #host class="swagger-ui"></div>',
  styleUrls: [
    '../../../../node_modules/swagger-ui/dist/swagger-ui.css',
    './swagger-theme.scss',
  ],
  encapsulation: ViewEncapsulation.None,
})
export class DfSwaggerEmbedComponent implements AfterViewInit {
  @Input() options: Omit<SwaggerUI.SwaggerUIOptions, 'domNode'>;
  @ViewChild('host') host: ElementRef<HTMLElement>;

  ngAfterViewInit(): void {
    SwaggerUI({ ...this.options, domNode: this.host.nativeElement });
  }
}
