import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { ChangeDetectorRef, Component, DestroyRef, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription, TimeoutError, timeout } from 'rxjs';
import { DownloadComponent } from '../download/download.component';

type RequestMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';
type RequestSection = 'params' | 'headers' | 'body' | 'auth';
type Theme = 'light' | 'dark';

type PairGroup = FormGroup<{
  key: FormControl<string>;
  value: FormControl<string>;
}>;

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink, DownloadComponent],
  templateUrl: './home.component.html',
})
export class HomeComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private activeRequest?: Subscription;
  private requestStartedAt = 0;

  readonly methods: RequestMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
  readonly currentYear = new Date().getFullYear();
  readonly requestForm = new FormGroup({
    method: new FormControl<RequestMethod>('GET', { nonNullable: true }),
    url: new FormControl('https://catfact.ninja/fact', { nonNullable: true }),
    contentType: new FormControl('application/json', { nonNullable: true }),
    body: new FormControl('{\n  "title": "Hello from Inflow",\n  "body": "A clean request workspace.",\n  "userId": 1\n}', { nonNullable: true }),
    authorizationEnabled: new FormControl(false, { nonNullable: true }),
    authorization: new FormControl('', { nonNullable: true }),
    parameters: new FormArray<PairGroup>([]),
    headers: new FormArray<PairGroup>([])
  });

  activeSection: RequestSection = 'params';
  responseSection: 'body' | 'headers' = 'body';
  theme: Theme = 'light';
  requestState: 'idle' | 'loading' | 'success' | 'error' = 'idle';
  responseStatus: number | null = null;
  responseStatusText = '';
  responseDuration: number | null = null;
  responseSize: number | null = null;
  responseContentType = '';
  responseBody = '';
  responseHeaders: Array<{ name: string; value: string }> = [];
  errorMessage = '';
  copyFeedback = '';

  get parameters(): FormArray<PairGroup> {
    return this.requestForm.controls.parameters;
  }

  get headers(): FormArray<PairGroup> {
    return this.requestForm.controls.headers;
  }

  get isSuccessfulResponse(): boolean {
    return this.responseStatus !== null && this.responseStatus >= 200 && this.responseStatus < 300;
  }

  get canSendBody(): boolean {
    return !['GET', 'HEAD'].includes(this.requestForm.controls.method.value);
  }

  ngOnInit(): void {
    const savedTheme = localStorage.getItem('inflow-theme');
    this.theme = savedTheme === 'dark' ? 'dark' : 'light';
    this.applyTheme();
    this.syncBodyControls();
    this.syncAuthorizationControl();
    this.requestForm.controls.method.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.syncBodyControls());
    this.requestForm.controls.contentType.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.syncBodyControls());
    this.requestForm.controls.authorizationEnabled.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.syncAuthorizationControl());
    this.addParameter();
    this.addHeader();
  }

  createPair(): PairGroup {
    return new FormGroup({
      key: new FormControl('', { nonNullable: true }),
      value: new FormControl('', { nonNullable: true })
    });
  }

  addParameter(): void {
    this.parameters.push(this.createPair());
  }

  removeParameter(index: number): void {
    this.parameters.removeAt(index);
  }

  deleteAllParameters(): void {
    this.parameters.clear();
  }

  addHeader(): void {
    this.headers.push(this.createPair());
  }

  removeHeader(index: number): void {
    this.headers.removeAt(index);
  }

  deleteAllHeaders(): void {
    this.headers.clear();
  }

  setSection(section: RequestSection): void {
    this.activeSection = section;
  }

  setResponseSection(section: 'body' | 'headers'): void {
    this.responseSection = section;
  }

  toggleTheme(): void {
    this.theme = this.theme === 'light' ? 'dark' : 'light';
    this.applyTheme();
  }

  private applyTheme(): void {
    document.documentElement.dataset['theme'] = this.theme;
    localStorage.setItem('inflow-theme', this.theme);
  }

  private syncBodyControls(): void {
    const canConfigureBody = this.canSendBody;
    const contentType = this.requestForm.controls.contentType;
    const body = this.requestForm.controls.body;

    if (canConfigureBody) {
      contentType.enable({ emitEvent: false });
    } else {
      contentType.disable({ emitEvent: false });
    }

    if (canConfigureBody && contentType.value !== 'none') {
      body.enable({ emitEvent: false });
    } else {
      body.disable({ emitEvent: false });
    }
  }

  private syncAuthorizationControl(): void {
    const authorization = this.requestForm.controls.authorization;
    if (this.requestForm.controls.authorizationEnabled.value) {
      authorization.enable({ emitEvent: false });
    } else {
      authorization.disable({ emitEvent: false });
    }
  }

  onSendRequest(): void {
    this.activeRequest?.unsubscribe();
    this.errorMessage = '';
    this.copyFeedback = '';
    this.responseBody = '';
    this.responseHeaders = [];
    this.responseStatus = null;
    this.responseStatusText = '';
    this.responseDuration = null;
    this.responseSize = null;
    this.responseContentType = '';

    const form = this.requestForm.getRawValue();
    let url: URL;
    try {
      url = new URL(form.url.trim());
    } catch {
      this.failBeforeRequest('Enter a valid request URL.');
      return;
    }

    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      this.failBeforeRequest('Only HTTP and HTTPS URLs are supported.');
      return;
    }

    for (const parameter of form.parameters) {
      if (parameter.key.trim()) {
        url.searchParams.append(parameter.key.trim(), parameter.value);
      }
    }

    let headers = new HttpHeaders();
    for (const header of form.headers) {
      const key = header.key.trim();
      if (!key) {
        continue;
      }
      if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(key) || /[\r\n]/.test(header.value)) {
        this.failBeforeRequest('Check the header name and value for invalid characters.');
        return;
      }
      headers = headers.append(key, header.value);
    }

    if (form.authorizationEnabled && form.authorization.trim()) {
      if (/[\r\n]/.test(form.authorization)) {
        this.failBeforeRequest('The authorization value cannot contain line breaks.');
        return;
      }
      headers = headers.set('Authorization', form.authorization.trim());
    }

    const bodyText = form.body.trim();
    let requestBody: string | null = null;
    if (this.canSendBody && bodyText && form.contentType !== 'none') {
      if (form.contentType.includes('json')) {
        try {
          requestBody = JSON.stringify(JSON.parse(bodyText));
        } catch {
          this.failBeforeRequest('The request body is not valid JSON. Fix it before sending.');
          this.activeSection = 'body';
          return;
        }
      } else {
        requestBody = form.body;
      }

      if (!headers.has('Content-Type')) {
        headers = headers.set('Content-Type', form.contentType);
      }
    }

    this.requestState = 'loading';
    this.requestStartedAt = performance.now();
    this.activeRequest = this.http.request(form.method, url.toString(), {
      body: requestBody,
      headers,
      observe: 'response',
      priority: 'high',
      responseType: 'text'
    }).pipe(timeout({ first: 30000 })).subscribe({
      next: (response) => {
        this.responseStatus = response.status;
        this.responseStatusText = response.statusText;
        this.responseContentType = response.headers.get('content-type') ?? '';
        this.responseHeaders = this.readHeaders(response.headers);
        this.responseBody = this.formatBody(response.body ?? '', this.responseContentType);
        this.finishRequest();
        this.requestState = 'success';
        this.changeDetector.markForCheck();
      },
      error: (error: unknown) => this.handleRequestError(error),
      complete: () => {
        this.activeRequest = undefined;
      }
    });
  }

  cancelRequest(): void {
    if (!this.activeRequest) {
      return;
    }
    this.activeRequest.unsubscribe();
    this.activeRequest = undefined;
    this.requestState = 'idle';
    this.errorMessage = 'Request cancelled.';
  }

  async copyResponse(): Promise<void> {
    if (!this.responseBody) {
      return;
    }
    if (!navigator.clipboard) {
      this.copyFeedback = 'Clipboard unavailable';
      return;
    }
    try {
      await navigator.clipboard.writeText(this.responseBody);
      this.copyFeedback = 'Copied';
    } catch {
      this.copyFeedback = 'Could not copy';
    }
    this.changeDetector.markForCheck();
  }

  private failBeforeRequest(message: string): void {
    this.requestState = 'error';
    this.errorMessage = message;
  }

  private handleRequestError(error: unknown): void {
    if (error instanceof HttpErrorResponse) {
      this.responseStatus = error.status || null;
      this.responseStatusText = error.statusText;
      this.responseContentType = error.headers.get('content-type') ?? '';
      this.responseHeaders = this.readHeaders(error.headers);
      this.responseBody = this.formatBody(error.error, this.responseContentType);
      this.errorMessage = error.status === 0
        ? 'Could not reach this endpoint. It may be offline or may not allow requests from this site (CORS).'
        : `The server returned ${error.status}${error.statusText ? ` ${error.statusText}` : ''}.`;
    } else if (error instanceof TimeoutError) {
      this.errorMessage = 'The request timed out after 30 seconds.';
    } else {
      this.errorMessage = 'The request could not be completed.';
    }

    this.finishRequest();
    this.requestState = 'error';
    this.activeRequest = undefined;
    this.changeDetector.markForCheck();
  }

  private finishRequest(): void {
    this.responseDuration = Math.round(performance.now() - this.requestStartedAt);
    this.responseSize = new Blob([this.responseBody]).size;
  }

  private readHeaders(headers: HttpHeaders): Array<{ name: string; value: string }> {
    return headers.keys()
      .sort((left, right) => left.localeCompare(right))
      .map((name) => ({ name, value: headers.get(name) ?? '' }));
  }

  private formatBody(body: unknown, contentType: string): string {
    if (typeof body !== 'string') {
      return body == null ? '' : JSON.stringify(body, null, 2);
    }
    if (!body || !contentType.toLowerCase().includes('json')) {
      return body;
    }
    try {
      return JSON.stringify(JSON.parse(body), null, 2);
    } catch {
      return body;
    }
  }
}
