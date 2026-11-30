import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { HomeComponent } from './home.component';

describe('HomeComponent', () => {
  let component: HomeComponent;
  let fixture: ComponentFixture<HomeComponent>;
  let httpTesting: HttpTestingController;

  beforeEach(async () => {
    localStorage.removeItem('inflow-theme-preference');
    spyOn(window, 'matchMedia').and.returnValue(
      jasmine.createSpyObj<MediaQueryList>(
        'systemTheme',
        ['addEventListener', 'removeEventListener'],
        { matches: true }
      )
    );
    TestBed.configureTestingModule({
      imports: [HomeComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), provideZonelessChangeDetection()]
    });
    fixture = TestBed.createComponent(HomeComponent);
    component = fixture.componentInstance;
    httpTesting = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  afterEach(() => httpTesting.verify());

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('keeps the download section out of the rendered page until enabled', () => {
    expect(fixture.nativeElement.querySelector('app-download')).toBeNull();
  });

  it('uses the browser theme without saving a preference until the user changes it', () => {
    expect(component.theme).toBe('dark');
    expect(component.themePreference).toBe('system');
    expect(localStorage.getItem('inflow-theme-preference')).toBeNull();
    expect(document.documentElement.hasAttribute('data-theme')).toBeFalse();

    fixture.nativeElement.querySelector('.theme-toggle')?.click();
    fixture.detectChanges();

    expect(component.theme).toBe('light');
    expect(localStorage.getItem('inflow-theme-preference')).toBe('light');
    expect(document.documentElement.dataset['theme']).toBe('light');
  });

  it('encodes query parameters and keeps parameters already in the URL', () => {
    component.requestForm.controls.url.setValue('https://example.com/items?existing=one');
    component.addParameter();
    const parameter = component.parameters.at(0);
    parameter.controls.key.setValue('space key');
    parameter.controls.value.setValue('value with space');

    component.onSendRequest();

    const request = httpTesting.expectOne('https://example.com/items?existing=one&space+key=value+with+space');
    expect(request.request.method).toBe('GET');
    expect(request.request.priority).toBe('high');
    request.flush('{"ok":true}', { headers: { 'content-type': 'application/json' } });
    expect(component.responseBody).toContain('"ok": true');
    expect(component.responseStatus).toBe(200);
  });

  it('does not send a request when a JSON body is invalid', () => {
    component.requestForm.controls.method.setValue('POST');
    component.requestForm.controls.body.setValue('{broken json');

    component.onSendRequest();

    httpTesting.expectNone(() => true);
    expect(component.requestState).toBe('error');
    expect(component.errorMessage).toContain('not valid JSON');
  });

  it('keeps the response body and status for server errors', () => {
    component.onSendRequest();
    const request = httpTesting.expectOne('https://dummyjson.com/products/1');
    request.flush('resource missing', { status: 404, statusText: 'Not Found' });

    expect(component.requestState).toBe('error');
    expect(component.responseStatus).toBe(404);
    expect(component.responseBody).toBe('resource missing');
  });

  it('sends bearer and basic credentials using standard authorization headers', () => {
    component.requestForm.controls.authType.setValue('bearer');
    component.requestForm.controls.bearerToken.setValue('sample-token');
    component.onSendRequest();
    const bearerRequest = httpTesting.expectOne('https://dummyjson.com/products/1');
    expect(bearerRequest.request.headers.get('Authorization')).toBe('Bearer sample-token');
    bearerRequest.flush('ok');

    component.requestForm.controls.authType.setValue('basic');
    component.requestForm.controls.basicUsername.setValue('sample-user');
    component.requestForm.controls.basicPassword.setValue('sample-pass');
    component.onSendRequest();
    const basicRequest = httpTesting.expectOne('https://dummyjson.com/products/1');
    expect(basicRequest.request.headers.get('Authorization')).toBe(`Basic ${btoa('sample-user:sample-pass')}`);
    basicRequest.flush('ok');
  });

  it('encodes API keys as query parameters when query placement is selected', () => {
    component.requestForm.controls.authType.setValue('apiKey');
    component.requestForm.controls.apiKeyLocation.setValue('query');
    component.requestForm.controls.apiKeyValue.setValue('secret/value');
    component.onSendRequest();

    const request = httpTesting.expectOne('https://dummyjson.com/products/1?api_key=secret%2Fvalue');
    expect(request.request.urlWithParams).toBe('https://dummyjson.com/products/1?api_key=secret%2Fvalue');
    request.flush('ok');
  });

  it('sends an API key in the selected request header', () => {
    component.requestForm.controls.authType.setValue('apiKey');
    component.requestForm.controls.apiKeyValue.setValue('sample-api-key');
    component.onSendRequest();

    const request = httpTesting.expectOne('https://dummyjson.com/products/1');
    expect(request.request.headers.get('X-API-Key')).toBe('sample-api-key');
    request.flush('ok');
  });

  it('updates the response view as soon as the async request completes', () => {
    component.onSendRequest();

    httpTesting.expectOne('https://dummyjson.com/products/1').flush(
      '{"fact":"A browser-rendered response.","length":31}',
      { headers: { 'content-type': 'application/json' } }
    );

    expect(fixture.nativeElement.querySelector('.status-pill')?.textContent).toContain('200');
    expect(fixture.nativeElement.querySelector('.response-body')?.textContent).toContain('browser-rendered');
  });
});
