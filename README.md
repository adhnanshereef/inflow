# Inflow

Inflow is a browser-based API request workspace built with Angular 22. It supports common HTTP methods, query parameters, custom headers, JSON/text/XML request bodies, authorization headers, and response status, headers, timing, and body inspection. Request details are held in the current browser session; Inflow does not save credentials or send request contents to analytics.

## Requirements

- Node.js 26 or another version supported by Angular 22
- npm

## Run locally

```bash
npm install
npm start
```

Open `http://localhost:4200/`. The development server reloads when application files change.

## Build and test

```bash
npm run build
npm test -- --watch=false
```

Production build output is written to `dist/inflow/browser`.

## Browser and CORS

Requests are made directly from your browser to the endpoint. An API on another origin must permit the Inflow origin (`https://inflow.adhnan.me`) through its CORS policy. Browsers may also restrict requests to private-network or localhost services. Inflow does not proxy requests or transmit API credentials through a third-party server.
