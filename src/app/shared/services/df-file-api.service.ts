import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, map, of, startWith } from 'rxjs';
import { BASE_URL } from '../constants/urls';
import { GenericListResponse } from '../types/generic-http';
import { normalizeError } from '../utilities/app-error';
import { silent, toastOff } from '../utilities/http-contexts';

export interface FileService {
  id: number;
  name: string;
  label: string;
  type: string;
}

type FileServices = Pick<GenericListResponse<FileService>, 'resource'>;

/** Present on every install; stands in until the list arrives or if it is
 *  not readable. */
const DEFAULT_SERVICES: FileServices = {
  resource: [
    { id: 0, name: 'files', label: 'Local File Storage', type: 'local_file' },
  ],
};

/** The local file services, for picking or placing a file on the server. The
 *  dialog that uses this shows the errors itself. */
@Injectable({ providedIn: 'root' })
export class FileApiService {
  private http = inject(HttpClient);

  getFileServices(): Observable<FileServices> {
    return this.http
      .get<FileServices>(`${BASE_URL}/system/service`, {
        params: { filter: 'type=local_file', fields: 'id,name,label,type' },
        context: silent(),
      })
      .pipe(
        map(res => {
          // Log folders are no place for a key file.
          const resource = (res.resource ?? []).filter(
            service => !/log/i.test(`${service.name} ${service.label}`)
          );
          return resource.length ? { resource } : DEFAULT_SERVICES;
        }),
        catchError(() => of(DEFAULT_SERVICES)),
        startWith(DEFAULT_SERVICES)
      );
  }

  /** `error` is a translation key or the server's own sentence. */
  listFiles(serviceName: string, path = ''): Observable<any> {
    return this.http
      .get(`${BASE_URL}/${serviceName}/${path}`, {
        params: {
          include_properties: 'content_type',
          fields: 'name,path,type,content_type,last_modified,size',
        },
        context: toastOff(),
      })
      .pipe(
        catchError(error =>
          of({ resource: [], error: normalizeError(error).message })
        )
      );
  }

  uploadFile(serviceName: string, file: File, path = ''): Observable<any> {
    const folder = path && path.replace(/\/?$/, '/');
    const body = new FormData();
    body.append('files', file);
    return this.http.post(
      `${BASE_URL}/${serviceName}/${folder}${encodeURIComponent(file.name)}`,
      body,
      { context: toastOff() }
    );
  }

  createDirectory(
    serviceName: string,
    path: string,
    name: string
  ): Observable<any> {
    return this.http.post(
      `${BASE_URL}/${serviceName}/${path}`,
      { resource: [{ name, type: 'folder' }] },
      { context: toastOff() }
    );
  }
}
