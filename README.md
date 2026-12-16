# TeleFix | Phone trade-in & e-commerce platform

TeleFix is a full-stack web application for a smartphone shop and repair service. It supports phone browsing, configurable product variants, a shopping cart, order placement, Stripe Checkout and trade-in requests, with an administration dashboard for managing orders.

**Live storefront:** https://telefixgliwice.pl/  
**Backend repository:** https://github.com/bdrak1501/TF01

## Architecture

```mermaid
flowchart LR
    Browser[Browser] --> OVH[OVH static frontend]
    Browser -->|HTTPS REST API| API[Render / Node.js + Express]
    API --> DB[(MongoDB Atlas)]
    API --> Stripe[Stripe Checkout]
    Stripe -->|Signed webhook| API
    API --> SMTP[SMTP / Nodemailer]
    GitHub -->|Deployment| API
```

The frontend is written in HTML, CSS and vanilla JavaScript; the backend runs independently on Render. No backend secrets are required by the frontend.

## Technical features

- Product pricing and variant validation on the server (`pricing.js`, `catalog.json`).
- Administrative Bearer authentication, request validation, CORS allowlist and rate limiting.
- Authenticated encryption (AES-256-GCM) of selected customer fields, with legacy CTR compatibility.
- Stripe Checkout and signed payment events; atomic order update with duplicate-event protection in `payment.js`.
- MongoDB order persistence and email notifications.
- Unit tests for pricing and payment-event handling, plus HTTP integration tests with isolated fake dependencies. CI runs syntax checks and the test suite.

Trade-in estimates are **indicative** and require manual review; the current frontend calculates them. Shipping labels are not issued by a carrier API. No real customer records belong in this repository.

## Run locally

Requirements: Node.js 22, npm, a separate test MongoDB database and Stripe test credentials.

```bash
npm ci
npm run check
npm test
```

To run the API, copy `.env.example` to `.env`, configure only test credentials and use `node --env-file=.env server.js`. Never commit `.env` or use production customer data for a demo. See [security and deployment notes](README_SECURITY.md) for variable details.

## Backend structure

```text
server.js              # bootstrap, database connection and listener
src/app.js             # Express application factory
src/config/            # validated environment configuration
src/controllers/       # HTTP request handlers
src/routes/            # endpoint registration
src/models/            # unchanged Mongoose schema
src/middleware/        # authentication, rate limiting, errors and CORS
src/services/          # encryption and email adapters
src/validators/        # input validation
pricing.js / payment.js # domain logic
docs/                  # OpenAPI specification and Swagger UI
tests/                 # unit and HTTP integration tests
```

[OpenAPI specification](docs/openapi.json) · [Swagger UI (after deployment)](https://telefix.onrender.com/docs). The UI loads a pinned Swagger bundle from jsDelivr and disables Try it out by default. Integration tests run against local HTTP with fake database, payment and mail adapters, not live services.

## API overview

| Method | Path | Purpose | Authentication |
| --- | --- | --- | --- |
| GET | `/health` | Process health | Public |
| GET | `/catalog` | Current product pricing and availability | Public |
| POST | `/admin/catalog` | Update model price and availability | Bearer token |
| POST | `/quote-cart` | Calculate authoritative cart total | Public |
| POST | `/create-checkout-session` | Start Stripe Checkout | Public |
| POST | `/create-manual-order` | Cash on delivery / pickup order | Public |
| POST | `/create-skup-order` | Submit a trade-in request | Public |
| POST | `/login` | Authenticate administrator | Credentials |
| GET | `/orders` | List orders | Bearer token |
| POST | `/status` | Change order status | Bearer token |
| POST | `/webhook` | Process Stripe events | Stripe signature |

## Managed product catalog

The existing 15 product definitions remain in `catalog.json`. MongoDB `CatalogOverride` records persist model-level base price and availability changes. An empty override collection preserves every existing price; checkout and quotes read current overrides on every request. Existing orders retain their recorded amounts. No order migration is needed. `GET /catalog` exposes public pricing; `POST /admin/catalog` requires the existing administrator bearer token. Availability is a model-level switch, not stock quantity or a payment reservation. Variant adjustments remain in the baseline catalog.

## Deployment and next steps

Render deploys the Node.js API from GitHub; the static storefront is hosted on OVH. The API contract is preserved for existing clients. Test new checkout code against a staging API before uploading it to OVH.

Planned: authoritative trade-in pricing, quantity-based inventory with reservations and reusable product templates, separate order/payment states, durable email retries, real MongoDB/Stripe integration tests and an isolated recruiter demo. The current test suite does not replace live MongoDB/Stripe/SMTP integration tests.
