# 🚗 Car Dealer REST API

A production-ready, secure REST API for a car dealership featuring vehicle inventory management, trade-in valuation, credit applications, and financing — all containerized with Docker.

---

## 📋 Table of Contents

- [Architecture](#architecture)
- [Security Features](#security-features)
- [Quick Start](#quick-start)
- [API Reference](#api-reference)
- [Environment Variables](#environment-variables)
- [Deployment](#deployment)

---

## Architecture

```
┌──────────────────────────────────────────────────────────────────┐
│                         Internet                                  │
└────────────────────────┬─────────────────────────────────────────┘
                         │ HTTPS (443) / HTTP redirect (80)
┌────────────────────────▼─────────────────────────────────────────┐
│              Nginx Reverse Proxy (TLS Termination)                │
│         Rate Limiting · Security Headers · HSTS · CSP            │
└────────────────────────┬─────────────────────────────────────────┘
                         │ HTTP (internal only)
┌────────────────────────▼─────────────────────────────────────────┐
│                   Node.js / Express API                           │
│      Helmet · JWT Auth · Input Validation · Rate Limiting         │
│      XSS Protection · NoSQL Injection Prevention · HPP            │
└──────────┬────────────────────────────┬───────────────────────────┘
           │                            │
┌──────────▼──────────┐     ┌──────────▼──────────────────────────┐
│   MongoDB (Auth)    │     │         Redis (Cache / Sessions)     │
│   Network: backend  │     │         Network: backend (internal)  │
└─────────────────────┘     └─────────────────────────────────────┘
```

**Network Isolation:** MongoDB and Redis are on an `internal` Docker network with no external access. Only the API container can reach them.

---

## Security Features

### Authentication & Authorization
- **JWT Access Tokens** (15-minute expiry) + **Refresh Tokens** (7-day, HttpOnly cookie)
- **Role-Based Access Control (RBAC)**: `customer`, `sales`, `finance`, `admin`
- **Account lockout** after 5 failed login attempts (30-minute lockout)
- **Password requirements**: 12+ characters, mixed case, numbers, special characters
- Password hashed with **bcrypt (cost factor 14)**

### Transport Security
- **TLS 1.2/1.3 only** (TLS 1.0/1.1 disabled)
- **HSTS** with preload (2-year max-age)
- **Certificate pinning** ready
- HTTP → HTTPS redirect enforced at nginx

### HTTP Security Headers
- `Content-Security-Policy` (CSP)
- `X-Frame-Options: DENY`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy`
- `Permissions-Policy`
- `Strict-Transport-Security`

### API Security
- **Rate limiting**: 30 req/15min global, 5 req/15min for auth endpoints
- **Request size limiting**: 10KB max body
- **NoSQL injection prevention** (express-mongo-sanitize)
- **XSS sanitization** (xss-clean)
- **HTTP Parameter Pollution (HPP)** prevention
- **Input validation** on all endpoints (express-validator)

### Infrastructure Security
- Non-root Docker user (`appuser`, uid 1001)
- Read-only container filesystem (`read_only: true`)
- `no-new-privileges` security option
- Resource limits (CPU/memory) on all containers
- Secrets via environment variables (never hardcoded)
- Internal Docker network for databases (no external exposure)

### Data Security
- Passwords never returned in API responses (`select: false`)
- PII fields excluded by default
- Audit trail on credit applications (IP, user-agent, timestamps)
- Consent tracking for credit pulls (soft vs. hard pull)

---

## Quick Start

### Prerequisites
- Docker 24.0+
- Docker Compose v2+

### 1. Clone and configure
```bash
git clone <repo-url>
cd car-dealer-api
cp .env.example .env
```

### 2. Generate secrets
```bash
# Generate JWT secrets
node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
# Run twice - one for JWT_SECRET, one for JWT_REFRESH_SECRET
```

### 3. Fill in your .env file
Edit `.env` with your generated secrets and configuration.

### 4. Start the stack
```bash
# Production
docker compose up -d

# Development (includes Mongo Express UI at localhost:8081)
docker compose --profile development up -d
```

### 5. Check health
```bash
curl http://localhost/health
```

---

## API Reference

### Base URL
```
https://your-domain.com/api/v1
```

### Authentication

All protected endpoints require:
```
Authorization: Bearer <access_token>
```

---

### Auth Endpoints

#### Register
```http
POST /api/v1/auth/register
Content-Type: application/json

{
  "first_name": "John",
  "last_name": "Doe",
  "email": "john@example.com",
  "phone": "+1-555-555-5555",
  "password": "SecurePass123!",
  "confirm_password": "SecurePass123!"
}
```

**Response 201:**
```json
{
  "status": "success",
  "data": {
    "access_token": "eyJ...",
    "token_type": "Bearer",
    "expires_in": 900,
    "user": { "id": "...", "email": "...", "full_name": "...", "role": "customer" }
  }
}
```

#### Login
```http
POST /api/v1/auth/login
Content-Type: application/json

{
  "email": "john@example.com",
  "password": "SecurePass123!"
}
```

#### Refresh Token
```http
POST /api/v1/auth/refresh
Cookie: refreshToken=<refresh_token>
```

#### Logout
```http
POST /api/v1/auth/logout
Authorization: Bearer <token>
```

---

### Vehicle Endpoints

#### List Vehicles
```http
GET /api/v1/vehicles

Query Parameters:
  make          string    Filter by make (e.g., "Toyota")
  model         string    Filter by model
  year          integer   Filter by year
  condition     string    new | certified_pre_owned | used
  minPrice      number    Minimum price
  maxPrice      number    Maximum price
  maxMileage    integer   Maximum mileage
  fuel_type     string    gasoline | diesel | hybrid | electric | plug_in_hybrid
  sort          string    price_asc | price_desc | year_desc | mileage_asc | newest
  page          integer   Page number (default: 1)
  limit         integer   Items per page (default: 20, max: 50)
```

**Response 200:**
```json
{
  "status": "success",
  "results": 20,
  "pagination": { "total": 150, "page": 1, "pages": 8, "limit": 20 },
  "data": { "vehicles": [ {...} ] }
}
```

#### Get Vehicle
```http
GET /api/v1/vehicles/:id
GET /api/v1/vehicles/slug/:slug
```

#### Payment Estimator (Public)
```http
GET /api/v1/vehicles/:id/payment-estimate

Query Parameters:
  down_payment        number    Down payment amount
  term_months         integer   24 | 36 | 48 | 60 | 72 | 84
  credit_score_range  string    excellent | good | fair | poor | bad
```

**Response 200:**
```json
{
  "data": {
    "vehicle_price": 35000,
    "down_payment": 5000,
    "amount_financed": 30000,
    "apr": 6.9,
    "term_months": 60,
    "estimated_monthly_payment": 593.49,
    "total_of_payments": 35609.40,
    "total_interest": 5609.40
  }
}
```

---

### Trade-In Endpoints

#### Get Trade-In Estimate (Public)
```http
POST /api/v1/trade-in/estimate
Content-Type: application/json

{
  "year": 2019,
  "make": "Honda",
  "model": "Civic",
  "mileage": 45000,
  "condition": "good",
  "vin": "1HGCV1F30KA123456",
  "accident_history": false,
  "title_status": "clean",
  "zip_code": "85001"
}
```

**Response 200:**
```json
{
  "data": {
    "valuation": {
      "estimated_value": 16800,
      "range": { "low": 15456, "high": 18144 },
      "factors": {
        "condition_adjustment": 1.0,
        "mileage_adjustment": 315,
        "accident_deduction": 0,
        "title_adjustment": 0
      }
    },
    "offer_valid_days": 7
  }
}
```

#### Schedule Appraisal 🔒
```http
POST /api/v1/trade-in/schedule-appraisal
Authorization: Bearer <token>

{
  "preferred_date": "2025-03-15T10:00:00Z",
  "vehicle_year": 2019,
  "vehicle_make": "Honda",
  "vehicle_model": "Civic",
  "contact_phone": "+15555555555"
}
```

---

### Finance Endpoints

#### Payment Calculator (Public)
```http
POST /api/v1/finance/calculate
Content-Type: application/json

{
  "vehicle_price": 35000,
  "down_payment": 5000,
  "trade_in_allowance": 8000,
  "trade_in_payoff": 3000,
  "term_months": 60,
  "apr": 6.9,
  "sales_tax_rate": 8.5
}
```

**Response includes full amortization schedule.**

#### Finalize Loan 🔒
```http
POST /api/v1/finance/finalize
Authorization: Bearer <token>

{
  "application_id": "APP-XXXXXXXX",
  "addon_products": [
    { "product": "gap_insurance", "provider": "Safe-Guard", "cost": 895, "term_months": 60 },
    { "product": "extended_warranty", "provider": "Ford Extended", "cost": 1500, "term_months": 60 }
  ],
  "signatures": {
    "retail_installment_contract": true,
    "truth_in_lending": true
  }
}
```

#### Get My Loans 🔒
```http
GET /api/v1/finance/my-loans
Authorization: Bearer <token>
```

#### Get Loan + Amortization Schedule 🔒
```http
GET /api/v1/finance/:loan_number
Authorization: Bearer <token>
```

---

### Credit Application Endpoints

#### Submit Credit Application 🔒
```http
POST /api/v1/credit/apply
Authorization: Bearer <token>

{
  "vehicle_id": "...",
  "employment": {
    "status": "employed",
    "employer_name": "Acme Corp",
    "job_title": "Engineer",
    "years_employed": 3,
    "monthly_income": 7500
  },
  "financial": {
    "monthly_housing_payment": 1200,
    "housing_status": "rent",
    "bankruptcy_in_7_years": false,
    "repossession_in_7_years": false
  },
  "loan_request": {
    "down_payment": 5000,
    "requested_term_months": 60
  },
  "consent_given": true,
  "soft_pull_consent": true
}
```

#### My Applications 🔒
```http
GET /api/v1/credit/my-applications
Authorization: Bearer <token>
```

#### Application Status 🔒
```http
GET /api/v1/credit/:application_id
Authorization: Bearer <token>
```

#### Review Application (Finance/Admin Only) 🔒
```http
PATCH /api/v1/credit/:application_id/decision
Authorization: Bearer <token>   (role: finance or admin)

{
  "status": "approved",
  "approved_amount": 25000,
  "approved_rate": 6.9,
  "approved_term": 60,
  "lender": "Ally Financial"
}
```

---

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `NODE_ENV` | Yes | `production` or `development` |
| `JWT_SECRET` | Yes | 64+ char random string |
| `JWT_REFRESH_SECRET` | Yes | 64+ char random string (different from above) |
| `MONGODB_URI` | Yes | MongoDB connection string |
| `REDIS_URL` | Yes | Redis connection string |
| `MONGO_ROOT_PASSWORD` | Yes | MongoDB root password |
| `REDIS_PASSWORD` | Yes | Redis auth password |
| `ALLOWED_ORIGINS` | Yes | Comma-separated CORS origins |

---

## Deployment

### SSL Certificates
Place your SSL certificate files in a Docker volume mounted at `/etc/ssl/certs/`:
- `fullchain.pem` — Full certificate chain
- `privkey.pem` — Private key

For Let's Encrypt, use Certbot with the nginx plugin.

### Production Checklist
- [ ] Strong, unique secrets in `.env` (never committed to git)
- [ ] SSL/TLS certificates configured
- [ ] Domain set in `nginx/conf.d/api.conf`
- [ ] MongoDB auth enabled with app-specific user
- [ ] Redis password set
- [ ] Firewall: only ports 80/443 exposed externally
- [ ] Regular backups for MongoDB volumes
- [ ] Log monitoring and alerting configured
- [ ] Resource limits reviewed for your server size

### Scaling
```bash
# Scale the API horizontally
docker compose up -d --scale api=3
```

---

### Warranty Endpoints

#### List Available Plans (Public)
```http
GET /api/v1/warranties/plans
```
Returns all warranty plan types (powertrain, powertrain_plus, bumper_to_bumper, exclusionary) with coverage details, tier options, and available terms.

#### Get a Quote (Public)
```http
POST /api/v1/warranties/quote
Content-Type: application/json

{
  "vehicle_id": "...",
  "plan": "bumper_to_bumper",
  "tier": "gold",
  "term_months": 60,
  "mileage_limit": 75000
}
```

**Response 200:**
```json
{
  "data": {
    "eligible": true,
    "quote": {
      "plan": "bumper_to_bumper",
      "plan_name": "Bumper-to-Bumper",
      "tier": "gold",
      "term_months": 60,
      "mileage_limit": 75000,
      "retail_price": 3950,
      "deductible": { "amount": 100, "type": "per_visit" },
      "end_date": "2030-03-01T00:00:00Z",
      "expiration_mileage": 120000,
      "benefits": { "rental_car": true, "rental_daily_limit": 45, "towing": true, "roadside_assistance": true }
    }
  }
}
```

**Plans:**
| Plan | Coverage |
|------|----------|
| `powertrain` | Engine, transmission, drivetrain |
| `powertrain_plus` | + Electrical, A/C, fuel system |
| `bumper_to_bumper` | + Steering, brakes, suspension, electronics |
| `exclusionary` | Everything except stated exclusions (most comprehensive) |

**Tiers:** `silver` ($200 deductible), `gold` ($100 deductible), `platinum` ($0 deductible)

#### Purchase Warranty 🔒
```http
POST /api/v1/warranties/purchase
Authorization: Bearer <token>

{
  "vehicle_id": "...",
  "loan_id": "...",            // optional — links to an existing loan
  "plan": "bumper_to_bumper",
  "tier": "gold",
  "term_months": 60,
  "mileage_limit": 75000,
  "payment_method": "financed",  // financed | cash | credit_card
  "customer_signature": true
}
```

#### My Warranties 🔒
```http
GET /api/v1/warranties/my-warranties
Authorization: Bearer <token>
```

#### Get Warranty Details 🔒
```http
GET /api/v1/warranties/:contract_number
Authorization: Bearer <token>
```

#### File a Claim 🔒
```http
POST /api/v1/warranties/:contract_number/claims
Authorization: Bearer <token>

{
  "repair_facility": {
    "name": "Bob's Auto Repair",
    "phone": "+15555555555",
    "address": "123 Main St, Phoenix AZ 85001",
    "repair_order_number": "RO-4521"
  },
  "complaint": "Engine making knocking noise at startup, getting louder over past week",
  "current_mileage": 68500,
  "covered_components": ["engine"]
}
```

#### Get Claim History 🔒
```http
GET /api/v1/warranties/:contract_number/claims
Authorization: Bearer <token>
```

#### Update Claim Decision (Finance/Admin) 🔒
```http
PATCH /api/v1/warranties/:contract_number/claims/:claim_number
Authorization: Bearer <token>   (role: finance or admin)

{
  "status": "approved",
  "approved_amount": 1850.00,
  "diagnosis": "Failed engine oil pump causing bearing damage",
  "adjuster_notes": "Covered under powertrain plan, deductible applied"
}
```

#### Cancel Warranty 🔒
```http
POST /api/v1/warranties/:contract_number/cancel
Authorization: Bearer <token>

{
  "reason": "Selling the vehicle",
  "current_mileage": 71200
}
```
Returns a pro-rated refund estimate (minus any claims paid).

#### Activate Warranty (Admin/Sales) 🔒
```http
PATCH /api/v1/warranties/:contract_number/activate
Authorization: Bearer <token>   (role: admin, sales, or finance)
```

---

## Compliance Notes

- **FCRA Compliance**: Credit application includes proper consent tracking for soft vs. hard pull
- **TILA (Truth in Lending)**: Loan finalization requires acknowledgment of Truth in Lending disclosure
- **PCI DSS**: No payment card data stored; integrate Stripe for actual payment processing
- **GDPR/CCPA**: PII fields are marked with `select: false` — implement data deletion endpoint for compliance

---

## License

MIT — See LICENSE file.
