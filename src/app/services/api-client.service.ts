import { HttpClient, HttpHeaders, HttpResponse } from '@angular/common/http';
import { Injectable, InjectionToken, inject } from '@angular/core';
import { Observable, timeout } from 'rxjs';
import { ApiRequest } from './workspace.store';

export interface ApiTransportRequest {
  method: ApiRequest['method'];
  url: string;
  headers: HttpHeaders;
  body: string | null;
}

export interface ApiTransport {
  send(request: ApiTransportRequest): Observable<HttpResponse<string>>;
}

@Injectable({ providedIn: 'root' })
export class BrowserApiTransport implements ApiTransport {
  private readonly http = inject(HttpClient);

  send(request: ApiTransportRequest): Observable<HttpResponse<string>> {
    return this.http.request(request.method, request.url, {
      body: request.body,
      headers: request.headers,
      observe: 'response',
      responseType: 'text',
    });
  }
}

export const API_TRANSPORT = new InjectionToken<ApiTransport>('API_TRANSPORT', {
  providedIn: 'root',
  factory: () => inject(BrowserApiTransport),
});

@Injectable({ providedIn: 'root' })
export class ApiClientService {
  private readonly transport = inject(API_TRANSPORT);

  send(request: ApiTransportRequest): Observable<HttpResponse<string>> {
    return this.transport.send(request).pipe(timeout(30_000));
  }
}
