import { HttpErrorResponse, HttpHeaders, HttpResponse } from '@angular/common/http';
import {
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
  PLATFORM_ID,
  inject,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { Subscription, finalize } from 'rxjs';
import { ApiClientService } from '../services/api-client.service';
import {
  ApiEnvironment,
  ApiRequest,
  EnvironmentVariable,
  RequestHistoryEntry,
  WorkspaceStore,
} from '../services/workspace.store';

type RequestMethod = ApiRequest['method'];
type RequestTab = 'params' | 'headers' | 'body' | 'auth';
type AuthType = 'none' | 'bearer' | 'basic' | 'apiKey';

interface ResponseView {
  status: number;
  statusText: string;
  duration: number;
  size: number;
  headers: Array<{ key: string; value: string }>;
  body: string;
  isError: boolean;
}

@Component({
  selector: 'app-home',
  templateUrl: './home.component.html',
  styleUrls: ['./home.component.css'],
  standalone: false,
})
export class HomeComponent implements OnInit, OnDestroy {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly store = inject(WorkspaceStore);
  private readonly apiClient = inject(ApiClientService);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private requestSubscription?: Subscription;

  readonly methods: RequestMethod[] = [
    'GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS',
  ];
  readonly tabs: Array<{ id: RequestTab; label: string }> = [
    { id: 'params', label: 'Params' },
    { id: 'headers', label: 'Headers' },
    { id: 'body', label: 'Body' },
    { id: 'auth', label: 'Auth' },
  ];

  request: ApiRequest = this.newRequest();
  savedRequests: ApiRequest[] = [];
  history: RequestHistoryEntry[] = [];
  environments: ApiEnvironment[] = [];
  activeEnvironmentId = '';
  activeTab: RequestTab = 'params';
  authType: AuthType = 'none';
  authToken = '';
  authUsername = '';
  authPassword = '';
  authKey = '';
  authValue = '';
  response?: ResponseView;
  loading = false;
  ready = false;
  message = '';
  messageKind: 'success' | 'error' | 'info' = 'info';
  environmentPanelOpen = false;
  private messageTimer?: ReturnType<typeof setTimeout>;

  get activeEnvironment(): ApiEnvironment | undefined {
    return this.environments.find(({ id }) => id === this.activeEnvironmentId);
  }

  ngOnInit(): void {
    if (isPlatformBrowser(this.platformId)) {
      void this.loadWorkspace();
    }
  }

  ngOnDestroy(): void {
    this.requestSubscription?.unsubscribe();
    if (this.messageTimer) clearTimeout(this.messageTimer);
  }

  newRequest(): ApiRequest {
    return {
      id: crypto.randomUUID(),
      name: 'New request',
      method: 'GET',
      url: 'https://jsonplaceholder.typicode.com/todos/1',
      queryParams: [],
      headers: [],
      body: '{\n  \n}',
      contentType: 'application/json',
      updatedAt: new Date().toISOString(),
    };
  }

  async loadWorkspace(): Promise<void> {
    try {
      const [requests, history, environments, activeEnvironmentId] = await Promise.all([
        this.store.getRequests(),
        this.store.getHistory(),
        this.store.getEnvironments(),
        this.store.getSetting('activeEnvironmentId'),
      ]);
      this.savedRequests = requests.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      this.history = history.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      this.environments = environments;
      if (this.environments.length === 0) {
        const environment: ApiEnvironment = {
          id: crypto.randomUUID(),
          name: 'Default',
          variables: [{ key: 'baseUrl', value: '' }],
        };
        await this.store.saveEnvironment(environment);
        this.environments = [environment];
      }
      const defaultEnvironment = this.environments[0];
      if (!defaultEnvironment) throw new Error('No workspace environment is available.');
      this.activeEnvironmentId =
        this.environments.find(({ id }) => id === activeEnvironmentId)?.id ??
        defaultEnvironment.id;
      await this.store.setSetting('activeEnvironmentId', this.activeEnvironmentId);
    } catch {
      this.notify(
        'Local storage is unavailable. Requests still work, but saved data cannot be loaded.',
        'error',
      );
    } finally {
      this.ready = true;
      this.changeDetector.markForCheck();
    }
  }

  addPair(target: 'queryParams' | 'headers'): void {
    this.request[target].push({ key: '', value: '' });
  }

  removePair(target: 'queryParams' | 'headers', index: number): void {
    this.request[target].splice(index, 1);
  }

  setTab(tab: RequestTab): void {
    this.activeTab = tab;
  }

  async sendRequest(): Promise<void> {
    this.message = '';
    this.response = undefined;
    this.requestSubscription?.unsubscribe();

    let url: URL;
    let headers: HttpHeaders;
    let body: string | null;
    try {
      url = this.resolveUrl(this.request.url);
      for (const { key, value } of this.request.queryParams) {
        if (key.trim()) url.searchParams.append(key.trim(), value);
      }
      headers = this.buildHeaders();
      body = this.request.method === 'GET' || this.request.method === 'HEAD'
        ? null
        : this.request.body;
      if (body && this.request.contentType.includes('json')) JSON.parse(body);
      if (body && this.request.contentType && !headers.has('Content-Type')) {
        headers = headers.set('Content-Type', this.request.contentType);
      }
    } catch (error) {
      this.notify(
        error instanceof SyntaxError
          ? 'The request body is not valid JSON.'
          : error instanceof Error ? error.message : 'Check the request details.',
        'error',
      );
      return;
    }

    this.loading = true;
    const startedAt = performance.now();
    const requestMethod = this.request.method;
    this.requestSubscription = this.apiClient.send({
      method: this.request.method,
      url: url.toString(),
      body,
      headers,
    }).pipe(
      finalize(() => { this.loading = false; }),
    ).subscribe({
      next: (response) => {
        this.response = this.toResponseView(response, startedAt, false);
        this.changeDetector.markForCheck();
        void this.recordHistory(url.toString(), requestMethod, this.response);
      },
      error: (error: unknown) => {
        const httpError = error instanceof HttpErrorResponse ? error : undefined;
        const rawBody = typeof httpError?.error === 'string'
          ? httpError.error
          : httpError?.message ?? (error instanceof Error ? error.message : 'Request failed.');
        this.response = {
          status: httpError?.status ?? 0,
          statusText: httpError?.statusText ?? 'Request failed',
          duration: Math.round(performance.now() - startedAt),
          size: new TextEncoder().encode(rawBody).length,
          headers: this.headerEntries(httpError?.headers ?? new HttpHeaders()),
          body: this.formatBody(rawBody, httpError?.headers.get('content-type') ?? ''),
          isError: true,
        };
        this.changeDetector.markForCheck();
        void this.recordHistory(url.toString(), requestMethod, this.response);
        if (httpError?.status === 0) {
          this.notify(
            'The request could not be read. Check the URL, network, CORS settings, and local-network permissions.',
            'error',
          );
        }
      },
    });
  }

  cancelRequest(): void {
    this.requestSubscription?.unsubscribe();
    this.requestSubscription = undefined;
    this.loading = false;
  }

  private toResponseView(
    response: HttpResponse<string>,
    startedAt: number,
    isError: boolean,
  ): ResponseView {
    const rawBody = response.body ?? '';
    return {
      status: response.status,
      statusText: response.statusText,
      duration: Math.round(performance.now() - startedAt),
      size: new TextEncoder().encode(rawBody).length,
      headers: this.headerEntries(response.headers),
      body: this.formatBody(rawBody, response.headers.get('content-type') ?? ''),
      isError,
    };
  }

  private formatBody(body: string, contentType: string): string {
    if (!body) return 'No response body';
    if (contentType.includes('json')) {
      try {
        return JSON.stringify(JSON.parse(body), null, 2);
      } catch {
        return body;
      }
    }
    return body;
  }

  private headerEntries(headers: HttpHeaders): Array<{ key: string; value: string }> {
    return headers.keys().sort().map((key) => ({
      key,
      value: headers.getAll(key)?.join(', ') ?? '',
    }));
  }

  private resolveUrl(input: string): URL {
    const variables = new Map(
      (this.activeEnvironment?.variables ?? []).map(({ key, value }) => [key, value]),
    );
    const substituted = input.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_match, key: string) => {
      if (!variables.has(key)) throw new Error(`Environment variable "${key}" is not defined.`);
      return variables.get(key) ?? '';
    });
    const url = new URL(substituted);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error('Only HTTP and HTTPS URLs are supported.');
    }
    if (url.username || url.password) {
      throw new Error('Credentials in URLs are not supported. Use the Auth tab instead.');
    }
    return url;
  }

  private buildHeaders(): HttpHeaders {
    let headers = new HttpHeaders();
    for (const { key, value } of this.request.headers) {
      if (!key.trim()) continue;
      const name = key.trim();
      if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) || /[\r\n]/.test(value)) {
        throw new Error('A request header name or value is invalid.');
      }
      headers = headers.append(name, value);
    }
    if (headers.has('Authorization')) return headers;
    if (this.authType === 'bearer' && this.authToken.trim()) {
      return headers.set('Authorization', `Bearer ${this.authToken.trim()}`);
    }
    if (this.authType === 'basic') {
      const bytes = new TextEncoder().encode(`${this.authUsername}:${this.authPassword}`);
      const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
      return headers.set('Authorization', `Basic ${btoa(binary)}`);
    }
    if (this.authType === 'apiKey' && this.authKey.trim()) {
      return headers.set(this.authKey.trim(), this.authValue);
    }
    return headers;
  }

  async saveRequest(): Promise<void> {
    const savedRequest: ApiRequest = {
      ...structuredClone(this.request),
      name: this.request.name.trim() || `${this.request.method} request`,
      updatedAt: new Date().toISOString(),
      queryParams: this.request.queryParams.filter(
        ({ key }) => !this.isSensitiveHeader(key),
      ),
      headers: this.request.headers.filter(
        ({ key }) => key.trim() && !this.isSensitiveHeader(key),
      ),
    };
    if (!savedRequest.url.includes('{{')) {
      try {
        savedRequest.url = this.redactUrl(savedRequest.url);
      } catch {
        // Keep incomplete URLs editable instead of blocking the save action.
      }
    }
    try {
      await this.store.saveRequest(savedRequest);
      this.savedRequests = await this.store.getRequests();
      this.savedRequests.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      this.changeDetector.markForCheck();
      this.notify(
        'Request saved locally. Credential-like headers and query values are omitted.',
        'success',
      );
    } catch {
      this.notify('Could not save this request to local storage.', 'error');
    }
  }

  loadRequest(request: ApiRequest): void {
    this.request = structuredClone(request);
    this.authType = 'none';
    this.authToken = '';
    this.authUsername = '';
    this.authPassword = '';
    this.authKey = '';
    this.authValue = '';
    this.response = undefined;
    this.activeTab = 'params';
  }

  async deleteRequest(request: ApiRequest, event: Event): Promise<void> {
    event.stopPropagation();
    try {
      await this.store.deleteRequest(request.id);
      this.savedRequests = this.savedRequests.filter(({ id }) => id !== request.id);
      this.changeDetector.markForCheck();
      this.notify('Saved request removed.', 'success');
    } catch {
      this.notify('Could not remove the saved request.', 'error');
    }
  }

  newEnvironment(): void {
    const environment: ApiEnvironment = {
      id: crypto.randomUUID(),
      name: `Environment ${this.environments.length + 1}`,
      variables: [{ key: 'baseUrl', value: '' }],
    };
    this.environments = [...this.environments, environment];
    this.activeEnvironmentId = environment.id;
    this.environmentPanelOpen = true;
    void this.persistEnvironment(environment);
    void this.selectEnvironment(environment.id);
  }

  async deleteActiveEnvironment(): Promise<void> {
    if (this.environments.length < 2 || !this.activeEnvironment) return;
    const activeId = this.activeEnvironmentId;
    try {
      await this.store.deleteEnvironment(activeId);
      this.environments = this.environments.filter(({ id }) => id !== activeId);
      const fallbackEnvironment = this.environments[0];
      if (!fallbackEnvironment) throw new Error('No workspace environment is available.');
      this.activeEnvironmentId = fallbackEnvironment.id;
      await this.store.setSetting('activeEnvironmentId', this.activeEnvironmentId);
      this.changeDetector.markForCheck();
      this.notify('Environment removed.', 'success');
    } catch {
      this.notify('Could not remove this environment.', 'error');
    }
  }

  async selectEnvironment(id: string): Promise<void> {
    this.activeEnvironmentId = id;
    try {
      await this.store.setSetting('activeEnvironmentId', id);
      this.changeDetector.markForCheck();
    } catch {
      this.notify('Could not save the selected environment.', 'error');
    }
  }

  addEnvironmentVariable(): void {
    const environment = this.activeEnvironment;
    if (!environment) return;
    environment.variables.push({ key: '', value: '' });
    void this.persistEnvironment(environment);
  }

  removeEnvironmentVariable(index: number): void {
    const environment = this.activeEnvironment;
    if (!environment) return;
    environment.variables.splice(index, 1);
    void this.persistEnvironment(environment);
  }

  async persistEnvironment(environment = this.activeEnvironment): Promise<void> {
    if (!environment) return;
    try {
      await this.store.saveEnvironment({
        ...structuredClone(environment),
        variables: environment.variables.map(({ key, value }) => ({
          key,
          value: this.isSensitiveHeader(key) ? '' : value,
        })),
      });
    } catch {
      this.notify('Could not save this environment.', 'error');
    }
  }

  async clearHistory(): Promise<void> {
    try {
      await this.store.clearHistory();
      this.history = [];
      this.changeDetector.markForCheck();
      this.notify('Request history cleared.', 'success');
    } catch {
      this.notify('Could not clear request history.', 'error');
    }
  }

  async copyResponse(): Promise<void> {
    if (!this.response) return;
    try {
      await navigator.clipboard.writeText(this.response.body);
      this.notify('Response copied.', 'success');
    } catch {
      this.notify('Clipboard access is unavailable in this browser context.', 'error');
    }
  }

  exportRequests(): void {
    const data = JSON.stringify({ version: 1, requests: this.savedRequests }, null, 2);
    const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'inflow-requests.json';
    link.click();
    URL.revokeObjectURL(url);
    this.notify('Saved requests exported.', 'success');
  }

  async importRequests(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      if (file.size > 5_000_000) {
        throw new Error('Import files must be smaller than 5 MB.');
      }
      const imported: unknown = JSON.parse(await file.text());
      if (
        !imported || typeof imported !== 'object' ||
        !Array.isArray((imported as { requests?: unknown }).requests)
      ) {
        throw new Error('The selected file is not an Inflow request export.');
      }
      const requests = (imported as { requests: unknown[] }).requests;
      if (requests.length > 500) {
        throw new Error('An import file can contain at most 500 requests.');
      }
      for (const item of requests) {
        const request = this.validateImportedRequest(item);
        await this.store.saveRequest(request);
      }
      this.savedRequests = await this.store.getRequests();
      this.savedRequests.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      this.changeDetector.markForCheck();
      this.notify(`${requests.length} request(s) imported.`, 'success');
    } catch (error) {
      this.notify(error instanceof Error ? error.message : 'Could not import this file.', 'error');
    } finally {
      input.value = '';
    }
  }

  private validateImportedRequest(item: unknown): ApiRequest {
    if (!item || typeof item !== 'object') throw new Error('Invalid request in import file.');
    const candidate = item as Partial<ApiRequest>;
    if (
      typeof candidate.url !== 'string' ||
      candidate.url.length > 8192 ||
      typeof candidate.method !== 'string' ||
      !this.methods.includes(candidate.method as RequestMethod)
    ) {
      throw new Error('An imported request has an invalid URL or method.');
    }
    const url = new URL(candidate.url);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error('Imports may only contain HTTP or HTTPS URLs.');
    }
    if (url.username || url.password) {
      throw new Error('Imported URLs must not contain credentials.');
    }
    const pairs = (value: unknown): EnvironmentVariable[] => {
      if (value === undefined) return [];
      if (!Array.isArray(value) || value.length > 100) {
        throw new Error('An imported request contains too many or invalid key-value pairs.');
      }
      return value.map((entry: unknown) => {
        if (
          !entry ||
          typeof entry !== 'object'
        ) {
          throw new Error('An imported request contains an invalid key-value pair.');
        }
        const pair = entry as Record<string, unknown>;
        if (
          typeof pair['key'] !== 'string' ||
          pair['key'].length > 200 ||
          typeof pair['value'] !== 'string' ||
          pair['value'].length > 10_000
        ) {
          throw new Error('An imported request contains an invalid key-value pair.');
        }
        return { key: pair['key'], value: pair['value'] };
      });
    };
    const body = typeof candidate.body === 'string' ? candidate.body : '';
    if (body.length > 1_000_000) {
      throw new Error('An imported request body must be smaller than 1 MB.');
    }
    const allowedContentTypes = [
      'application/json',
      'text/plain',
      'application/xml',
      'application/x-www-form-urlencoded',
    ];
    const contentType = typeof candidate.contentType === 'string'
      ? candidate.contentType
      : 'application/json';
    if (!allowedContentTypes.includes(contentType)) {
      throw new Error('An imported request has an unsupported body content type.');
    }
    return {
      id: crypto.randomUUID(),
      name: typeof candidate.name === 'string' ? candidate.name.slice(0, 100) : 'Imported request',
      method: candidate.method as RequestMethod,
      url: candidate.url,
      queryParams: pairs(candidate.queryParams).filter(
        ({ key }) => !this.isSensitiveHeader(key),
      ),
      headers: pairs(candidate.headers).filter(({ key }) => !this.isSensitiveHeader(key)),
      body,
      contentType,
      updatedAt: new Date().toISOString(),
    };
  }

  private async recordHistory(
    url: string,
    method: RequestMethod,
    response: ResponseView,
  ): Promise<void> {
    const entry: RequestHistoryEntry = {
      id: crypto.randomUUID(),
      method,
      url: this.redactUrl(url),
      status: response.status,
      duration: response.duration,
      createdAt: new Date().toISOString(),
    };
    try {
      await this.store.addHistory(entry);
      this.history = [entry, ...this.history].slice(0, 50);
      this.changeDetector.markForCheck();
    } catch {
      this.notify('Request completed, but local history could not be saved.', 'error');
    }
  }

  private redactUrl(input: string): string {
    const url = new URL(input);
    for (const key of [...url.searchParams.keys()]) {
      if (this.isSensitiveHeader(key)) url.searchParams.set(key, '[redacted]');
    }
    return url.toString();
  }

  replayHistory(entry: RequestHistoryEntry): void {
    this.request = {
      ...this.newRequest(),
      method: entry.method,
      url: entry.url,
      name: `${entry.method} request`,
    };
    this.response = undefined;
  }

  isSensitiveHeader(key: string): boolean {
    return /auth|cookie|token|secret|password|(?:api|private)[-_]?key|credential|session/i.test(key);
  }

  formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  private notify(message: string, kind: 'success' | 'error' | 'info'): void {
    this.message = message;
    this.messageKind = kind;
    this.changeDetector.markForCheck();
    if (this.messageTimer) clearTimeout(this.messageTimer);
    this.messageTimer = setTimeout(() => {
      this.message = '';
      this.changeDetector.markForCheck();
    }, 5000);
  }
}
