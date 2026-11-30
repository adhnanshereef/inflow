# Inflow

Inflow is a single-page HTTP API client built with Angular 22. It sends requests directly from the browser, displays response details, and stores saved requests and environments locally in IndexedDB.

## Features

- GET, POST, PUT, PATCH, DELETE, HEAD, and OPTIONS requests
- Encoded query parameters, custom headers, JSON/text/XML/form-encoded bodies
- Bearer, Basic, and API-key header authentication
- Response status, headers, body, duration, and approximate size
- Saved requests, named environments, variables, and a bounded request history
- JSON collection import/export
- Keyboard-accessible controls and responsive layout
- Static prerendering for crawler-visible HTML, hydrated into the client-side app

## Development

Use Node.js 26 (Angular 22 supports Node 22.22+, 24.15+, and 26+) and npm:

```sh
npm install
npm start
```

Open `http://localhost:4200`. To expose the development server in a Codespace, use `npm start -- --host=0.0.0.0`.

## Production build and SEO

```sh
npm run build
```

The build prerenders the `/` route into static HTML under `dist/inflow/browser`. Deploy that directory to a static web host with SPA fallback to `index.html`; crawlers receive the rendered page content, title, description, and social metadata before JavaScript runs. Angular hydrates the prerendered document and subsequent navigation/request interactions remain client-side. Update the description/social metadata in `src/index.html` if the product positioning changes. A canonical URL is intentionally not hard-coded because the production hostname is deployment-specific.

The development server serves the interactive SPA and is not the production SEO build.

## Local workspace and privacy

Saved requests, environments, active environment selection, and the last 50 request-history records stay in the current browser profile using IndexedDB. History stores the method, URL, status, and duration—not response bodies or headers—and redacts query parameters whose names look credential-related. Credential-like custom headers and environment variables are not persisted; authentication form values remain in memory. Saved request bodies and ordinary variables can still contain sensitive information, so only save data you are comfortable storing in this browser profile. Browser storage is not encrypted or a secrets vault. Exported JSON files may contain saved request bodies and should be handled accordingly.

Inflow does not send workspace data to an Inflow backend. Requests go directly from the browser to the destination. Browser CORS, mixed-content, and local-network permission rules still apply. To call a local API from the hosted app, the API must allow the Inflow origin and required methods/headers; depending on the browser and network target, a secure context and local-network permission may also be required. Inflow does not proxy requests or bypass these protections.

## Tests

```sh
npm test
```

## Desktop app

The request model and workspace storage are separated from transport behind `API_TRANSPORT`. A future desktop shell can reuse the Angular UI and provide a native transport adapter; this repository currently builds the browser application only.
