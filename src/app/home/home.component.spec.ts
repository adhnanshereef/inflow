import { CommonModule } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { FormsModule } from '@angular/forms';
import { TestBed } from '@angular/core/testing';
import { ApiEnvironment, ApiRequest, WorkspaceStore } from '../services/workspace.store';
import { HomeComponent } from './home.component';

describe('HomeComponent', () => {
  let http: HttpTestingController;
  let persistedRequest: ApiRequest | undefined;

  beforeEach(() => {
    persistedRequest = undefined;
    const environment: ApiEnvironment = {
      id: 'default',
      name: 'Default',
      variables: [],
    };
    TestBed.configureTestingModule({
      declarations: [HomeComponent],
      imports: [CommonModule, FormsModule],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: WorkspaceStore,
          useValue: {
            getRequests: () => Promise.resolve([]),
            getHistory: () => Promise.resolve([]),
            getEnvironments: () => Promise.resolve([environment]),
            getSetting: () => Promise.resolve('default'),
            setSetting: () => Promise.resolve(),
            saveEnvironment: () => Promise.resolve(),
            saveRequest: (request: ApiRequest) => {
              persistedRequest = structuredClone(request);
              return Promise.resolve();
            },
            addHistory: () => Promise.resolve(),
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('creates an API workspace', () => {
    const fixture = TestBed.createComponent(HomeComponent);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('encodes query parameters and displays JSON responses', () => {
    const fixture = TestBed.createComponent(HomeComponent);
    const component = fixture.componentInstance;
    component.request.url = 'https://api.example.test/search?existing=yes';
    component.request.queryParams = [{ key: 'q', value: 'a & b' }];

    void component.sendRequest();

    const request = http.expectOne(
      'https://api.example.test/search?existing=yes&q=a+%26+b',
    );
    expect(request.request.method).toBe('GET');
    request.flush('{"ok":true}', {
      headers: { 'Content-Type': 'application/json' },
    });
    expect(component.response?.body).toBe('{\n  "ok": true\n}');
    expect(component.response?.status).toBe(200);
  });

  it('rejects non-HTTP schemes before sending', () => {
    const fixture = TestBed.createComponent(HomeComponent);
    const component = fixture.componentInstance;
    component.request.url = 'javascript:alert(1)';

    void component.sendRequest();

    expect(component.response).toBeUndefined();
    expect(component.message).toContain('Only HTTP and HTTPS');
    http.expectNone(() => true);
  });

  it('does not persist credential-like headers or query parameters', async () => {
    const fixture = TestBed.createComponent(HomeComponent);
    const component = fixture.componentInstance;
    component.request.headers = [
      { key: 'Authorization', value: 'Bearer do-not-save' },
      { key: 'Accept', value: 'application/json' },
    ];
    component.request.queryParams = [
      { key: 'access_token', value: 'do-not-save' },
      { key: 'page', value: '2' },
    ];

    await component.saveRequest();

    expect(persistedRequest?.headers).toEqual([
      { key: 'Accept', value: 'application/json' },
    ]);
    expect(persistedRequest?.queryParams).toEqual([
      { key: 'page', value: '2' },
    ]);
    expect(component.request.headers[0].value).toBe('Bearer do-not-save');
  });
});
