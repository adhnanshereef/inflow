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

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HomeComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), provideZonelessChangeDetection()]
    });
    fixture = TestBed.createComponent(HomeComponent);
    component = fixture.componentInstance;
    httpTesting = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });

  afterEach(() => httpTesting.verify());

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('encodes query parameters and keeps parameters already in the URL', () => {
    component.requestForm.controls.url.setValue('https://example.com/items?existing=one');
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
    const request = httpTesting.expectOne('https://catfact.ninja/fact');
    request.flush('resource missing', { status: 404, statusText: 'Not Found' });

    expect(component.requestState).toBe('error');
    expect(component.responseStatus).toBe(404);
    expect(component.responseBody).toBe('resource missing');
  });

  it('updates the response view as soon as the async request completes', async () => {
    fixture.autoDetectChanges();
    component.onSendRequest();

    httpTesting.expectOne('https://catfact.ninja/fact').flush(
      '{"fact":"A browser-rendered response.","length":31}',
      { headers: { 'content-type': 'application/json' } }
    );
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('.status-pill')?.textContent).toContain('200');
    expect(fixture.nativeElement.querySelector('.response-body')?.textContent).toContain('browser-rendered');
  });
});
