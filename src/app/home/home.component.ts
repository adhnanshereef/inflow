import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectorRef, Component, DestroyRef, OnInit, PLATFORM_ID, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription, TimeoutError, timeout } from 'rxjs';
import { DownloadComponent } from '../download/download.component';

type RequestMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';
type RequestSection = 'params' | 'headers' | 'body' | 'auth';
type Theme = 'light' | 'dark';
type ThemePreference = Theme | 'system';
type AuthType = 'none' | 'bearer' | 'basic' | 'apiKey';
type ApiKeyLocation = 'header' | 'query';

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
  private readonly platformId = inject(PLATFORM_ID);
  private activeRequest?: Subscription;
  private requestStartedAt = 0;
  private systemThemeQuery?: MediaQueryList;

  readonly methods: RequestMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
  readonly currentYear = new Date().getFullYear();
  readonly showDownloadSection = false;
  readonly requestForm = new FormGroup({
    method: new FormControl<RequestMethod>('GET', { nonNullable: true }),
    url: new FormControl('https://dummyjson.com/products/1', { nonNullable: true }),
    contentType: new FormControl('application/json', { nonNullable: true }),
    body: new FormControl('{\n  "title": "Hello from Inflow",\n  "body": "A clean request workspace.",\n  "userId": 1\n}', { nonNullable: true }),
    authType: new FormControl<AuthType>('none', { nonNullable: true }),
    bearerToken: new FormControl('', { nonNullable: true }),
    basicUsername: new FormControl('', { nonNullable: true }),
    basicPassword: new FormControl('', { nonNullable: true }),
    apiKeyLocation: new FormControl<ApiKeyLocation>('header', { nonNullable: true }),
    apiKeyName: new FormControl('X-API-Key', { nonNullable: true }),
    apiKeyValue: new FormControl('', { nonNullable: true }),
    parameters: new FormArray<PairGroup>([]),
    headers: new FormArray<PairGroup>([])
  });

  activeSection: RequestSection = 'params';
  responseSection: 'body' | 'headers' = 'body';
  theme: Theme = 'light';
  themePreference: ThemePreference = 'system';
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

  get parameterCount(): number {
    return this.parameters.controls.filter((parameter) => parameter.controls.key.value.trim()).length;
  }

  get headerCount(): number {
    return this.headers.controls.filter((header) => header.controls.key.value.trim()).length;
  }

  get authDescription(): string {
    switch (this.requestForm.controls.authType.value) {
      case 'bearer':
        return 'Inflow adds the token as an Authorization: Bearer header.';
      case 'basic':
        return 'Inflow encodes your username and password into an Authorization: Basic header.';
      case 'apiKey':
        return 'Send a named API key in a request header or as a query parameter.';
      default:
        return 'Choose how this endpoint expects your credentials.';
    }
  }

  get isSuccessfulResponse(): boolean {
    return this.responseStatus !== null && this.responseStatus >= 200 && this.responseStatus < 300;
  }

  get canSendBody(): boolean {
    return !['GET', 'HEAD'].includes(this.requestForm.controls.method.value);
  }

  ngOnInit(): void {
    if (isPlatformBrowser(this.platformId)) {
      const savedTheme = localStorage.getItem('inflow-theme-preference');
      this.themePreference = savedTheme === 'dark' || savedTheme === 'light' ? savedTheme : 'system';
      const systemThemeQuery = window.matchMedia('(prefers-color-scheme: dark)');
      this.systemThemeQuery = systemThemeQuery;
      this.theme = this.themePreference === 'system'
        ? (systemThemeQuery.matches ? 'dark' : 'light')
        : this.themePreference;
      this.applyTheme();
      this.systemThemeQuery.addEventListener('change', this.onSystemThemeChange);
      this.destroyRef.onDestroy(() => {
        this.systemThemeQuery?.removeEventListener('change', this.onSystemThemeChange);
      });
    }
    this.syncBodyControls();
    this.syncAuthorizationControls();
    this.requestForm.controls.method.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.syncBodyControls());
    this.requestForm.controls.contentType.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.syncBodyControls());
    this.requestForm.controls.authType.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.syncAuthorizationControls());
    this.requestForm.controls.apiKeyLocation.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((location) => {
        const keyName = this.requestForm.controls.apiKeyName;
        if (keyName.value === 'X-API-Key' || keyName.value === 'api_key') {
          keyName.setValue(location === 'header' ? 'X-API-Key' : 'api_key', { emitEvent: false });
        }
      });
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
    this.themePreference = this.theme;
    this.applyTheme();
    localStorage.setItem('inflow-theme-preference', this.themePreference);
  }

  private applyTheme(): void {
    if (this.themePreference === 'system') {
      delete document.documentElement.dataset['theme'];
    } else {
      document.documentElement.dataset['theme'] = this.theme;
    }
    document.querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', this.theme === 'dark' ? '#090a09' : '#f5f4ef');
  }

  private readonly onSystemThemeChange = (event: MediaQueryListEvent): void => {
    if (this.themePreference !== 'system') {
      return;
    }
    this.theme = event.matches ? 'dark' : 'light';
    this.applyTheme();
    this.changeDetector.detectChanges();
  };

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

  private syncAuthorizationControls(): void {
    const controls = this.requestForm.controls;
    const authType = controls.authType.value;
    this.setControlEnabled(controls.bearerToken, authType === 'bearer');
    this.setControlEnabled(controls.basicUsername, authType === 'basic');
    this.setControlEnabled(controls.basicPassword, authType === 'basic');
    this.setControlEnabled(controls.apiKeyLocation, authType === 'apiKey');
    this.setControlEnabled(controls.apiKeyName, authType === 'apiKey');
    this.setControlEnabled(controls.apiKeyValue, authType === 'apiKey');
  }

  private setControlEnabled<TValue>(control: FormControl<TValue>, enabled: boolean): void {
    if (enabled) {
      control.enable({ emitEvent: false });
    } else {
      control.disable({ emitEvent: false });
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

    switch (form.authType) {
      case 'bearer': {
        const token = form.bearerToken.trim();
        if (/[\r\n]/.test(token)) {
          this.failBeforeRequest('The bearer token cannot contain line breaks.');
          return;
        }
        if (token) {
          headers = headers.set('Authorization', `Bearer ${token}`);
        }
        break;
      }
      case 'basic': {
        const { basicUsername: username, basicPassword: password } = form;
        if (username.includes(':')) {
          this.failBeforeRequest('A Basic authentication username cannot contain a colon.');
          return;
        }
        if (/[\r\n]/.test(username) || /[\r\n]/.test(password)) {
          this.failBeforeRequest('Basic authentication credentials cannot contain line breaks.');
          return;
        }
        if (username || password) {
          headers = headers.set('Authorization', `Basic ${this.encodeBasicCredentials(username, password)}`);
        }
        break;
      }
      case 'apiKey': {
        const keyName = form.apiKeyName.trim();
        if (!keyName || !form.apiKeyValue) {
          this.failBeforeRequest('Enter both an API key name and value.');
          return;
        }
        if (form.apiKeyLocation === 'header') {
          if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(keyName) || /[\r\n]/.test(form.apiKeyValue)) {
            this.failBeforeRequest('Check the API key header name and value for invalid characters.');
            return;
          }
          headers = headers.set(keyName, form.apiKeyValue);
        } else {
          url.searchParams.append(keyName, form.apiKeyValue);
        }
        break;
      }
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
        this.changeDetector.detectChanges();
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
    this.changeDetector.detectChanges();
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
    this.changeDetector.detectChanges();
  }

  private finishRequest(): void {
    this.responseDuration = Math.round(performance.now() - this.requestStartedAt);
    this.responseSize = new Blob([this.responseBody]).size;
  }

  private encodeBasicCredentials(username: string, password: string): string {
    const bytes = new TextEncoder().encode(`${username}:${password}`);
    let binary = '';
    for (const byte of bytes) {
      binary += String.fromCharCode(byte);
    }
    return btoa(binary);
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
