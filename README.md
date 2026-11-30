# Inflow

Inflow is a browser-based API request workspace built with Angular 22. It supports common HTTP methods, query parameters, custom headers, JSON/text/XML request bodies, Bearer and Basic authentication, API keys in headers or query parameters, and response status, headers, timing, and body inspection. The theme follows the browser by default; a manual light/dark choice is saved locally. Request details are held in the current browser session; Inflow does not save credentials or send request contents to analytics.

## Requirements

- Node.js 26 or another version supported by Angular 22
- npm

## Run locally

```bash
npm install
npm start
```

Open `http://localhost:4200/`. The development server reloads when application files change.
The request desk starts with DummyJSON's sample product endpoint to showcase nested product data, dimensions, and reviews.

## Build and test

```bash
npm run build
npm test -- --watch=false
```

Production builds prerender the `/` route as static HTML for search crawlers. Output is written to `dist/inflow/browser`.

## Cloudflare Pages

`wrangler.jsonc` points Cloudflare Pages to the Angular browser build output. When connecting the Git repository, use `npm run build` as the build command; Cloudflare uses the Wrangler configuration for the published directory.

## Browser and CORS

Requests are made directly from your browser to the endpoint. An API on another origin must permit the Inflow origin (`https://inflow.adhnan.me`) through its CORS policy. Browsers may also restrict requests to private-network or localhost services. Inflow does not proxy requests or transmit API credentials through a third-party server.
