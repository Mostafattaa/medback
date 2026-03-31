# MedBridge Backend Audit
**Date:** March 31, 2026  
**Base URL (Production):** `https://medbackk.vercel.app`  
**Swagger Docs:** `https://medbackk.vercel.app/api-docs`  
**Stack:** Node.js · Express 5 · MongoDB (Mongoose) · Vercel Serverless

---

## Table of Contents
1. [Architecture Overview](#1-architecture-overview)
2. [Project Structure](#2-project-structure)
3. [Environment Variables](#3-environment-variables)
4. [Authentication & Security](#4-authentication--security)
5. [User Module](#5-user-module)
6. [Hospital Module](#6-hospital-module)
7. [Admin Module](#7-admin-module)
8. [Medical Record & Eligibility](#8-medical-record--eligibility)
9. [Donation Requests](#9-donation-requests)
10. [Receive Requests](#10-receive-requests)
11. [Appointments](#11-appointments)
12. [Blood Inventory](#12-blood-inventory)
13. [Emergency Alerts](#13-emergency-alerts)
14. [Notifications](#14-notifications)
15. [File Uploads](#15-file-uploads)
16. [Blockchain Audit Trail](#16-blockchain-audit-trail)
17. [Chatbot](#17-chatbot)
18. [Compatibility Engine](#18-compatibility-engine)
19. [Models Reference](#19-models-reference)
20. [Middleware Reference](#20-middleware-reference)
21. [Known Limitations & TODOs](#21-known-limitations--todos)
22. [Frontend Readiness Verdict](#22-frontend-readiness-verdict)

---

## 1. Architecture Overview

```
Client (Flutter / Web)
        │
        ▼
  Vercel Serverless (api/index.js)
        │
        ▼
  Express App (src/app.js)
  ├── Rate Limiting (express-rate-limit)
  ├── CORS (configurable via ALLOWED_ORIGINS env)
  ├── Helmet (CSP headers)
  ├── Body Sanitization (custom $ key stripper)
  ├── Lazy DB Connection (MongoDB via Mongoose)
  ├── Routes → Controllers → Models
  ├── Cron Endpoint (/api/cron/reset-plasma-counter — Jan 1 via Vercel Cron)
  ├── Blockchain (in-process, file-persisted to /tmp on Vercel)
  ├── Firebase Admin SDK (push notifications)
  ├── Cloudinary (file uploads)
  └── Mailtrap SMTP (email)
```

**Key design decisions:**
- Serverless-first: DB connection is lazy and cached per process instance
- JWT tokens are stateless but revocable via a `TokenBlocklist` collection (TTL 30d)
- Eligibility is auto-calculated server-side on every `MedicalRecord` save — never trusted from client
- Blockchain records every donation/receive request creation and every hospital review decision
- Phone numbers are AES-encrypted at rest using `crypto-js`

---

## 2. Project Structure

```
src/
├── app.js                    # Express app, middleware, route mounting
├── blockchain/
│   ├── blockchain.js         # Block + Blockchain classes, singleton instance
│   └── blockchainService.js  # High-level service (recordDonation, recordReview, etc.)
├── config/
│   ├── db.js                 # MongoDB connection (cached for serverless)
│   └── swagger.js            # OpenAPI 3.0 spec builder (reads all YAML docs)
├── controllers/
│   ├── admin.controller.js
│   ├── blockchain.controller.js
│   ├── chatbot.controller.js
│   ├── hospital.controller.js
│   ├── medicalRecord.controller.js
│   └── user.controller.js
├── docs/                     # YAML files loaded by swagger.js
│   ├── admin.yaml
│   ├── blockchain.yaml
│   ├── chatbot.yaml
│   ├── hospitals.yaml
│   └── users.yaml
├── middleware/
│   ├── auth.middleware.js    # protect, isUser, isHospital, isAdmin
│   ├── errorMiddleware.js    # Global error handler (Mongoose + JWT errors)
│   ├── isEligible.js         # Donation eligibility gate
│   ├── upload.middleware.js  # Cloudinary multer storage
│   └── validate.js           # Joi validation (raw schema + keyed schema)
├── models/
│   ├── appointment.model.js
│   ├── blood-inventory.model.js
│   ├── chatbot.model.js
│   ├── counter.model.js      # Auto-increment sequences
│   ├── donation-request.model.js
│   ├── emergency-alert.model.js
│   ├── hospital.model.js
│   ├── medical-record.model.js
│   ├── medical-report.model.js
│   ├── message.model.js      # Chatbot message history
│   ├── notification.model.js
│   ├── receive-request.model.js
│   ├── report.model.js       # Hospital inventory reports
│   ├── token-blocklist.model.js
│   └── user.model.js
├── routes/
│   ├── admin.routes.js
│   ├── blockchain.routes.js
│   ├── chatbot.routes.js
│   ├── hospital.routes.js
│   └── user.routes.js
├── services/
│   └── notification.service.js  # Email (Nodemailer) + Push (Firebase)
├── utils/
│   ├── app.error.js          # AppError class
│   ├── autoIncrement.js      # Counter-based auto-increment
│   ├── compatibility.js      # Blood & plasma compatibility maps
│   ├── eligibility.js        # Eligibility engine (blood + plasma)
│   ├── email.js              # Standalone email sender (template-based)
│   └── encryption.js         # AES phone encryption/decryption
└── views/emails/
    └── otpEmail.html         # OTP email HTML template
```

---

## 3. Environment Variables

| Variable | Required | Description |
|---|---|---|
| `MONGODB_URI` | ✅ | MongoDB connection string |
| `JWT_SECRET` | ✅ | JWT signing secret |
| `SECRET_KEY` | ✅ | AES encryption key for phone numbers |
| `MAILTRAP_USER` | ✅ | Mailtrap SMTP username |
| `MAILTRAP_PASS` | ✅ | Mailtrap SMTP password |
| `CLOUDINARY_CLOUD_NAME` | ✅ | Cloudinary cloud name |
| `CLOUDINARY_API_KEY` | ✅ | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | ✅ | Cloudinary API secret |
| `FIREBASE_SERVICE_ACCOUNT_BASE64` | ✅ (prod) | Base64-encoded Firebase service account JSON |
| `ALLOWED_ORIGINS` | optional | Comma-separated CORS origins |
| `NODE_ENV` | optional | `development` enables stack traces in errors |
| `PORT` | optional | Server port (default: 5000) |
| `CRON_SECRET` | ✅ | Secret header value for the plasma reset cron endpoint |
| `VERCEL` | auto | Set to `1` by Vercel — controls blockchain file path + server start |

---

## 4. Authentication & Security

### JWT Flow
- **Access tokens** are signed with `JWT_SECRET`, expire in **15 minutes**
- **Refresh tokens** are signed with `JWT_SECRET`, expire in **30 days**
- Access token payload: `{ id, role }` — role is `"User"`, `"Admin"`, or `"Hospital"`
- Refresh token payload: `{ id, type: "refresh" }`
- On logout, access token is stored in `TokenBlocklist` (MongoDB TTL index auto-deletes after 30d) and refresh token is cleared from database
- Every protected request checks the blocklist before decoding
- Refresh tokens are stored in the User/Hospital document and validated on refresh

### Token Refresh Flow
1. User logs in → receives both `accessToken` (15m) and `refreshToken` (30d)
2. Frontend stores both tokens securely
3. When access token expires (401), frontend calls `/refresh-token` with refresh token
4. Backend validates refresh token against stored value in database
5. Backend issues new access token (15m)
6. Frontend continues with new access token

### Middleware Chain
```
protect → checks Bearer token → checks blocklist → decodes JWT
        → if role=Hospital: sets req.hospital
        → else: sets req.user
isUser  → req.user.role === "User"
isHospital → req.hospital exists
isAdmin → req.user.role === "Admin"
```

### Security Layers
| Layer | Implementation |
|---|---|
| Rate limiting | 100 req/hr global; 5 req/15min on auth endpoints |
| CORS | Whitelist via `ALLOWED_ORIGINS` env |
| Helmet | CSP headers configured for Swagger CDN |
| Input sanitization | Custom middleware strips `$`-prefixed keys (NoSQL injection) |
| Input validation | Joi schemas on all write endpoints |
| Password hashing | bcryptjs, salt rounds 10 |
| Phone encryption | AES-256 via crypto-js, key from `SECRET_KEY` env |
| Stack trace exposure | Only in `NODE_ENV=development` |
| Error normalization | Mongoose CastError, ValidationError, duplicate key, JWT errors all mapped to 4xx |

### Login Guards (added in audit)
- Unverified users (`isVerified: false`) → 403
- Banned users (`isBanned: true`) → 403

---

## 5. User Module

**Route prefix:** `/api/user`

### Auth

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/register` | Public | Register new user. Sends 6-digit OTP to email. User is created with `isVerified: false`. |
| POST | `/verify-email` | Protected | Verify email with OTP. Sets `isVerified: true`. |
| POST | `/login` | Public | Login. Returns `accessToken` (15m) and `refreshToken` (30d). Checks `isVerified` and `isBanned` before issuing tokens. |
| POST | `/logout` | Protected | Adds access token to blocklist and clears refresh token from database. Both tokens are immediately invalid. |
| POST | `/refresh-token` | Public | Refresh access token using refresh token. Returns new `accessToken` (15m). Validates refresh token against stored value. |
| POST | `/forgot-password` | Public | Sends 4-digit OTP (SHA-256 hashed in DB) to email for password reset. |
| POST | `/reset-password` | Public | Validates hashed OTP, updates password. |

### Profile

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | `/me` | Protected | Returns own user profile (password excluded). |
| PUT | `/profile` | Protected | Update firstName, lastName, phone (re-encrypted), age, gender, location (GeoJSON), isAvailable, profilePicture. |
| PATCH | `/update-fcm-token` | Protected | Update Firebase Cloud Messaging token for push notifications. |

### Dashboard

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | `/dashboard` | Protected | Returns: total/pending donations, total/pending receive requests, upcoming appointments count, unread notifications count, eligibility snapshot. |

### Donation Requests

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/make-request` | User | Create a donation request. Auto-records on blockchain. |
| PATCH | `/requests/donation/:id/respond` | User | Accept or reject a matched donation request (only the assigned donor can respond). Accepted → `Approved`. Rejected → reverts to `Pending` for re-matching. |

### Receive Requests

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/receive-request` | User | Submit a blood receive request. If `isUrgent: true`, broadcasts push notifications to all available donors within 15km via Firebase multicast. |

### My Requests

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | `/my-requests` | Protected | Get own donation and/or receive requests. Query: `?type=donation\|receive` |
| PATCH | `/requests/:type/:id/cancel` | Protected | Cancel own request. Only `Pending` or `Matched` requests can be cancelled. |

### Donation History

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | `/donation-history` | Protected | Returns completed donation requests where user was requester or assigned donor. |

### Appointments

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/book-appointment` | User | Book an appointment (date + optional notes + optional hospitalId). If `hospitalId` is provided it is stored as `scheduledBy` linking the appointment to that hospital. |
| GET | `/appointments` | Protected | Get own appointments, populated with scheduling hospital. |
| PATCH | `/appointments/:id/cancel` | Protected | Cancel own appointment. |

### Medical Record

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/medical-record` | Protected | Create medical record (upsert — creates if not exists, updates if exists). Eligibility auto-calculated on save. |
| GET | `/medical-record` | Protected | Get own medical record with eligibility fields. |
| PUT | `/medical-record` | Protected | Update medical record. Eligibility recalculated. |
| GET | `/eligibility` | Protected | Get blood + plasma eligibility status with reasons and next eligible dates. |
| GET | `/compatibility` | Protected | Get blood type compatibility chart (donate to / receive from for blood and plasma). |

### Notifications

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | `/notifications` | Protected | Get own notifications, sorted newest first. |
| PATCH | `/notifications/read-all` | Protected | Mark all notifications as read. |
| PATCH | `/notifications/:id/read` | Protected | Mark single notification as read. |

### File Uploads

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/upload-report` | Protected | Upload medical report (PDF/PNG/JPG/JPEG, max 10MB) to Cloudinary. Stored in `medbridge/medical-reports`. |
| GET | `/reports` | Protected | Get own medical reports list. |
| DELETE | `/reports/:id` | Protected | Delete report from DB and Cloudinary. |
| POST | `/upload-avatar` | Protected | Upload profile picture (PNG/JPG/JPEG/WEBP, max 5MB). Auto-cropped 400×400 face-fill. Deletes old avatar from Cloudinary. |

---

## 6. Hospital Module

**Route prefix:** `/api/hospital`

### Auth

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/register` | Public | Register hospital. Requires `location` GeoJSON. `isVerified` defaults to `false` — admin must verify. No tokens issued on registration. |
| POST | `/login` | Public | Login hospital. Returns `accessToken` (15m) and `refreshToken` (30d) with `role: "Hospital"`. Blocked with 403 if `isVerified: false` (admin must verify first). |
| POST | `/logout` | Hospital | Adds access token to blocklist and clears refresh token from database. Both tokens are immediately invalid. |
| POST | `/refresh-token` | Public | Refresh access token using refresh token. Returns new `accessToken` (15m). Validates refresh token against stored value. |

### Profile

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | `/me` | Hospital | Get own hospital profile. |
| PUT | `/profile` | Hospital | Update name, address, phone, hasBloodBank, location, staffRole. |

### Dashboard

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | `/dashboard-stats` | Hospital | Returns: donation/receive request counts, appointment counts, low-stock inventory items, unread notifications. |

### Requests

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | `/requests` | Hospital | Get all donation + receive requests. Filters: `?type`, `?status`, `?bloodType`, `?isUrgent`. |
| GET | `/requests/:type/:id` | Hospital | Get full detail of a single request (populated user/hospital/reviewer). |
| PATCH | `/review-request/:type/:id` | Hospital | Set request status (Approved/Rejected/Matched/Completed/Cancelled). Records decision on blockchain. Notifies requesting user. |

### Donor Matching

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | `/matched-donors` | Hospital | Find eligible, blood-compatible donors. Params: `bloodType` (required), `maxDistanceKm` (default 30), `lat`, `lng`. Joins User + MedicalRecord. Returns donors with eligibility info. |
| PATCH | `/requests/:type/:id/assign-donor` | Hospital | Assign a donor to a request. Sets status to `Matched`. Notifies donor and requester. |
| PATCH | `/users/:userId/availability` | Hospital | Set donor `isAvailable` flag. Notifies donor. |

### Appointments

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/schedule` | Hospital | Schedule appointment for a donor. Notifies donor and hospital. |
| PATCH | `/appointments/:id/complete` | Hospital | Mark appointment completed. Updates `MedicalRecord.lastBloodDonationDate`, recalculates eligibility, sets donor `isAvailable: false`. |
| PATCH | `/appointments/:id/reschedule` | Hospital | Reschedule appointment to new date. Notifies donor. |

### Donation History

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | `/donations/history` | Hospital | Get completed appointments for this hospital. Filters: `?bloodType`, `?from`, `?to`. |

### Blood Inventory

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/inventory` | Hospital | Add blood inventory entry (bloodType, availableBags, requiredBags). |
| GET | `/inventory` | Hospital | Get own inventory. |
| PATCH | `/inventory/:id` | Hospital | Update inventory entry. |
| GET | `/inventory-report` | Hospital | Generate and save a structured inventory report. Returns parsed JSON with hospitalName, generatedAt, totalBloodTypes, lowStockCount, and per-item status. |

### Emergency Alerts

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/send-alert` | Hospital | Create emergency alert. Finds all users within `radiusKm` (default 20km) via `$near`. Creates in-app notifications and sends Firebase multicast push notifications to all nearby users with FCM tokens. |

### Notifications

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | `/notifications` | Hospital | Get hospital notifications. |
| PATCH | `/notifications/:id/read` | Hospital | Mark notification as read. |

---

## 7. Admin Module

**Route prefix:** `/api/admin`  
**All routes require:** `protect` + `isAdmin` (role must be `"Admin"`)

| Method | Endpoint | Description |
|---|---|---|
| GET | `/users` | Get all users. Paginated (`?page`, `?limit`). |
| DELETE | `/users/:id` | Hard delete a user. |
| PATCH | `/users/:id/ban` | Ban or unban user (`{ isBanned: true/false }`). |
| GET | `/hospitals` | Get all hospitals. Paginated. |
| DELETE | `/hospitals/:id` | Hard delete a hospital. |
| PATCH | `/hospitals/:id/verify` | Set `isVerified: true` on a hospital. |
| GET | `/donation-requests` | Get all donation requests (populated). |
| PATCH | `/donation-requests/:id` | Override donation request status. |
| GET | `/receive-requests` | Get all receive requests (populated). |
| GET | `/alerts` | Get all emergency alerts (populated with hospital). |
| GET | `/appointments` | Get all appointments. Paginated. |
| GET | `/stats` | Platform-wide stats: users (total/banned), hospitals (total/verified/pending), requests (donation/receive), active alerts. |

---

## 8. Medical Record & Eligibility

### Medical Record Fields

| Field | Type | Notes |
|---|---|---|
| `dateOfBirth` | Date | Required |
| `gender` | String | `"Male"` or `"Female"` — required |
| `weight` | Number | kg — required |
| `height` | Number | cm — optional |
| `bloodType` | String | One of 8 types — required |
| `hemoglobin` | Number | g/dL |
| `proteinLevel` | Number | g/dL — required for plasma eligibility |
| `bloodPressureSystolic` | Number | mmHg |
| `bloodPressureDiastolic` | Number | mmHg |
| `pulse` | Number | bpm |
| `temperature` | Number | °C |
| `chronicDiseases` | String | Free text |
| `permanentlyDeferred` | Boolean | Set by hospital/admin only |
| `lastBloodDonationDate` | Date | Updated automatically on appointment completion |
| `lastPlasmaDonationDate` | Date | |
| `plasmaDonationsThisYear` | Number | Resets Jan 1 |

### Auto-Calculated Eligibility Fields (server-side, never client-set)

| Field | Description |
|---|---|
| `bloodEligible` | Boolean |
| `bloodEligibilityReason` | Failure reason string or null |
| `nextBloodEligibleDate` | Date or null |
| `plasmaEligible` | Boolean |
| `plasmaEligibilityReason` | Failure reason string or null |
| `plasmaAllowedVolumeML` | 625 / 750 / 800 ml based on weight |
| `nextPlasmaEligibleDate` | Date or null |

### Blood Eligibility Rules (checked in order)

1. Not permanently deferred
2. Age 18–65
3. Weight ≥ 50 kg
4. Hemoglobin ≥ 13.0 g/dL (Male) or ≥ 12.5 g/dL (Female)
5. Systolic BP 90–180 mmHg
6. Diastolic BP 50–100 mmHg
7. Pulse 50–100 bpm
8. Temperature ≤ 37.5 °C
9. Last blood donation ≥ 56 days ago

### Plasma Eligibility Rules

1. Not permanently deferred
2. Age ≥ 18
3. Weight ≥ 50 kg
4. Protein level ≥ 6.0 g/dL
5. Last plasma donation ≥ 7 days ago
6. Plasma donations this year < 24

### Plasma Volume by Weight

| Weight | Allowed Volume |
|---|---|
| ≥ 70 kg | 800 mL |
| ≥ 60 kg | 750 mL |
| ≥ 50 kg | 625 mL |
| < 50 kg | Ineligible |

---

## 9. Donation Requests

**Model:** `DonationRequest`

| Field | Type | Notes |
|---|---|---|
| `requestId` | Number | Auto-incremented |
| `userId` | ObjectId → User | Who made the request |
| `date` | Date | Requested donation date |
| `bloodType` | String | Required |
| `isUrgent` | Boolean | Default false |
| `location` | GeoJSON Point | Optional |
| `status` | String | `Pending → Matched → Approved → Completed / Cancelled / Rejected` |
| `reviewedBy` | ObjectId → Hospital | Set when hospital reviews |
| `donorId` | ObjectId → User | Set when hospital assigns donor |
| `blockchainTxHash` | String | Set on creation |
| `blockIndex` | Number | Set on creation |

**Status Flow:**
```
Pending → (hospital assigns donor) → Matched
        → (donor accepts) → Approved
        → (donor rejects) → Pending (re-matchable)
        → (hospital completes appointment) → Completed
        → (user cancels) → Cancelled
        → (hospital rejects) → Rejected
```

---

## 10. Receive Requests

**Model:** `ReceiveRequest`

| Field | Type | Notes |
|---|---|---|
| `receiveId` | Number | Auto-incremented |
| `userId` | ObjectId → User | Optional (user-submitted) |
| `hospitalId` | ObjectId → Hospital | Optional (hospital-submitted) |
| `bloodType` | String | Required |
| `isUrgent` | Boolean | If true, triggers nearby donor broadcast |
| `location` | GeoJSON Point | Required — used for geo-queries |
| `receivedDate` | Date | Required |
| `status` | String | `Pending → Matched → Approved → Completed / Cancelled` |
| `reviewedBy` | ObjectId → Hospital | |
| `blockchainTxHash` | String | |
| `blockIndex` | Number | |

**Urgent Broadcast Logic:**
- If `isUrgent: true` and coordinates provided
- Finds all `User` documents with `isAvailable: true` within 15km using `$near`
- Creates in-app `Notification` for each nearby donor
- Sends Firebase multicast push notification to all valid FCM tokens

---

## 11. Appointments

**Model:** `Appointment`

| Field | Type | Notes |
|---|---|---|
| `appointmentId` | Number | Auto-incremented |
| `userId` | ObjectId → User | Required |
| `date` | Date | Required |
| `notes` | String | Optional |
| `status` | String | `Scheduled / Completed / Cancelled` |
| `scheduledBy` | ObjectId → Hospital | Set by hospital |

**On Completion (`/appointments/:id/complete`):**
1. Status → `Completed`
2. `MedicalRecord.lastBloodDonationDate` = now (triggers eligibility recalculation)
3. `User.isAvailable` = false (donor unavailable for 56-day interval)
4. Notification sent to donor

---

## 12. Blood Inventory

**Model:** `BloodInventory`

| Field | Type | Notes |
|---|---|---|
| `inventoryId` | Number | Auto-incremented |
| `hospitalId` | ObjectId → Hospital | Required |
| `bloodType` | String | Required |
| `availableBags` | Number | Default 0 |
| `requiredBags` | Number | Default 0 |
| `lastUpdate` | Date | Updated on every change |

Dashboard low-stock detection: `availableBags < requiredBags` via `$expr`.

---

## 13. Emergency Alerts

**Model:** `EmergencyAlert`

| Field | Type | Notes |
|---|---|---|
| `alertId` | Number | Auto-incremented |
| `hospitalId` | ObjectId → Hospital | Who triggered it |
| `bloodType` | String | Optional — target specific type |
| `requiredBags` | Number | Required |
| `location` | GeoJSON Point | Required — center of broadcast radius |
| `radiusKm` | Number | Default 20 km |
| `status` | String | `Active / Resolved` |

**Broadcast Logic:**
- Finds all `User` documents within `radiusKm` using `$near`
- Creates in-app `Notification` for each nearby user
- Sends Firebase multicast push notification to all nearby users with valid FCM tokens
- Response includes `notifiedUsers` count

---

## 14. Notifications

**Model:** `Notification`

| Field | Type | Notes |
|---|---|---|
| `notificationId` | Number | Auto-incremented |
| `userId` | ObjectId → User | Target user (or null if hospital) |
| `hospitalId` | ObjectId → Hospital | Target hospital (or null if user) |
| `objective` | String | Notification message — required |
| `isRead` | Boolean | Default false |
| `appointmentId` | ObjectId → Appointment | Optional context ref |
| `alertId` | ObjectId → EmergencyAlert | Optional context ref |
| `requestId` | ObjectId | Generic ref (donation or receive) |

**Notification Triggers:**

| Event | Recipients |
|---|---|
| Hospital reviews request | Requesting user |
| Hospital assigns donor | Donor + requester |
| Donor responds to match | Reviewing hospital |
| Hospital schedules appointment | Donor + hospital |
| Appointment completed | Donor |
| Appointment rescheduled | Donor |
| Donor availability changed | Donor |
| Urgent receive request | All nearby available donors (15km) |
| Emergency alert | All nearby users (radiusKm) |

---

## 15. File Uploads

**Provider:** Cloudinary  
**Middleware:** `multer-storage-cloudinary`

| Upload Type | Field Name | Folder | Formats | Max Size | Transformation |
|---|---|---|---|---|---|
| Medical Report | `report` | `medbridge/medical-reports` | PDF, PNG, JPG, JPEG | 10 MB | None |
| Profile Avatar | `avatar` | `medbridge/avatars` | PNG, JPG, JPEG, WEBP | 5 MB | 400×400 face-fill crop |

**Model:** `MedicalReport`

| Field | Notes |
|---|---|
| `fileUrl` | Cloudinary secure URL |
| `publicId` | Cloudinary public_id (used for deletion) |
| `originalName` | Original filename from client |
| `reportType` | e.g. "Blood Test", "X-Ray", "MRI", "CBC", "General" |
| `hospitalId` | Optional — set by hospital/admin |

On avatar upload, the old avatar is deleted from Cloudinary before saving the new one.  
On report delete, the file is removed from Cloudinary before the DB record is deleted.

---

## 16. Blockchain Audit Trail

**Implementation:** Custom SHA-256 proof-of-work blockchain (difficulty 2)  
**Persistence:** JSON file — `chain.json` locally, `/tmp/chain.json` on Vercel (ephemeral per instance)  
**Note:** The chain is in-process and ephemeral on Vercel. It resets on cold starts. For production persistence, migrate to a database-backed chain.

### Recorded Events

| Event | Trigger | Data Recorded |
|---|---|---|
| `DONATION_REQUEST_CREATED` | User creates donation request | requestId, userId, bloodType, location, date, status |
| `RECEIVE_REQUEST_CREATED` | User creates receive request | receiveId, receivedDate, status |
| `REQUEST_REVIEWED` | Hospital reviews any request | requestType, mongoId, newStatus, reviewedBy (hospitalId + name) |

### Endpoints

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | `/api/blockchain/chain` | Public | Full chain with block count |
| GET | `/api/blockchain/verify` | Public | `{ valid: boolean }` — chain integrity check |
| GET | `/api/blockchain/block/:hash` | Public | Single block by hash |

---

## 17. Chatbot

**Route:** `POST /api/chatbot/analyze`  
**Auth:** Protected + isUser

**Current State:** Placeholder. Saves user message (questions + symptoms) to `Message` collection and returns a static "under development" response.

**Model:** `Message`

| Field | Notes |
|---|---|
| `questions` | User's questions string |
| `symptoms` | User's symptoms string |
| `userId` | Linked user |
| `botId` | Optional link to ChatBot session |

**TODO:** Integrate external AI service (OpenAI / Gemini / custom Python microservice). The controller is structured to drop in the API call between save and response.

---

## 18. Compatibility Engine

**File:** `src/utils/compatibility.js`

### Blood Donation Compatibility (Donor → Recipient)

| Donor | Can Donate To |
|---|---|
| O- | O-, O+, A-, A+, B-, B+, AB-, AB+ (Universal Donor) |
| O+ | O+, A+, B+, AB+ |
| A- | A-, A+, AB-, AB+ |
| A+ | A+, AB+ |
| B- | B-, B+, AB-, AB+ |
| B+ | B+, AB+ |
| AB- | AB-, AB+ |
| AB+ | AB+ |

### Blood Receiving Compatibility (Recipient ← Donors)

| Recipient | Can Receive From |
|---|---|
| O- | O- |
| O+ | O-, O+ |
| A- | O-, A- |
| A+ | O-, O+, A-, A+ |
| B- | O-, B- |
| B+ | O-, O+, B-, B+ |
| AB- | O-, A-, B-, AB- |
| AB+ | All (Universal Recipient) |

### Plasma Compatibility (ABO only, Rh ignored)

| Plasma Donor | Can Donate To |
|---|---|
| AB | AB, A, B, O (Universal Plasma Donor) |
| A | A, O |
| B | B, O |
| O | O |

---

## 19. Models Reference

| Model | Collection | Auto-ID Field | Key Indexes |
|---|---|---|---|
| User | users | `userId` | `email` (unique), `location` (2dsphere sparse) |
| Hospital | hospitals | `hospitalId` | `email` (unique), `location` (2dsphere) |
| MedicalRecord | medicalrecords | `recordId` | `userId` (unique) |
| DonationRequest | donationrequests | `requestId` | `location` (2dsphere sparse) |
| ReceiveRequest | receiverequests | `receiveId` | `location` (2dsphere) |
| Appointment | appointments | `appointmentId` | — |
| BloodInventory | bloodinventories | `inventoryId` | — |
| EmergencyAlert | emergencyalerts | `alertId` | `location` (2dsphere) |
| Notification | notifications | `notificationId` | — |
| MedicalReport | medicalreports | `reportId` | — |
| Report | reports | `reportId` | — |
| Message | messages | `messageId` | — |
| ChatBot | chatbots | `chatbotId` | — |
| TokenBlocklist | tokenblocklists | — | `token` (unique), `createdAt` (TTL 30d) |
| Counter | counters | — | `id` |

---

## 20. Middleware Reference

| Middleware | File | Purpose |
|---|---|---|
| `protect` | auth.middleware.js | Verify JWT, check blocklist, attach `req.user` or `req.hospital` |
| `isUser` | auth.middleware.js | Gate: `req.user.role === "User"` |
| `isHospital` | auth.middleware.js | Gate: `req.hospital` exists |
| `isAdmin` | auth.middleware.js | Gate: `req.user.role === "Admin"` |
| `validate(schema)` | validate.js | Joi validation — supports raw schema and `{ body, params, query }` |
| `checkDonationEligibility` | isEligible.js | Checks `MedicalRecord.bloodEligible` before allowing donation |
| `uploadReport.single("report")` | upload.middleware.js | Cloudinary multer for medical reports |
| `uploadAvatar.single("avatar")` | upload.middleware.js | Cloudinary multer for profile pictures |
| `globalErrorHandler` | errorMiddleware.js | Normalizes Mongoose, JWT, and operational errors |

---

## 21. Known Limitations & TODOs

| # | Issue | Severity | Status | Notes |
|---|---|---|---|---|
| 1 | Blockchain is ephemeral on Vercel | Medium | Open | Chain resets on cold start. Needs DB-backed persistence for production. |
| 2 | Chatbot AI not integrated | Low | Open | Placeholder response. Controller is ready — drop in OpenAI/Gemini/custom API call. |
| 3 | Emergency alert push notifications | Low | ✅ Fixed | Firebase multicast now called in `sendAlert`. In-app + push both work. |
| 4 | Hospital login `isVerified` check | Low | ✅ Fixed | Unverified hospitals now get 403 on login until admin verifies them. |
| 5 | `plasmaDonationsThisYear` auto-reset | Low | ✅ Fixed | Cron endpoint `POST /api/cron/reset-plasma-counter` added. Scheduled in `vercel.json` for Jan 1 midnight. Requires `CRON_SECRET` env var. |
| 6 | No refresh token mechanism | Low | ✅ Fixed | Implemented refresh token mechanism. Access tokens expire in 15 minutes, refresh tokens in 30 days. Refresh endpoint available at `/refresh-token` for both users and hospitals. |
| 7 | `book-appointment` hospital reference | Low | ✅ Fixed | User can now pass optional `hospitalId` in body — stored as `scheduledBy`. |
| 8 | Inventory report plain string content | Low | ✅ Fixed | Report now stores and returns structured JSON (hospitalName, generatedAt, per-item status). |

---

## 22. Frontend Readiness Verdict

**✅ Ready to start frontend development.**

All core API surfaces are stable, documented, and deployed at `https://medbackk.vercel.app`.

### What's fully working
- Complete user auth lifecycle (register → OTP verify → login → logout → forgot/reset password)
- Full hospital auth lifecycle
- Medical record with server-side eligibility calculation
- Donation and receive request full lifecycle
- Hospital donor matching with geospatial queries
- Appointment scheduling, completion, and rescheduling
- Blood inventory management
- Emergency alert broadcasting with in-app notifications
- Push notifications via Firebase (user urgent requests + emergency alerts)
- File uploads (reports + avatars) via Cloudinary
- Admin panel (users, hospitals, requests, stats)
- Blockchain audit trail (read endpoints public)
- Swagger docs at `/api-docs`

### Recommended frontend integration order
1. Auth screens (register, verify OTP, login, forgot/reset password)
2. User profile + medical record onboarding
3. Eligibility + compatibility display
4. Donation request creation + my requests
5. Receive request + urgent broadcast
6. Notifications (in-app)
7. Hospital dashboard + request management
8. Donor matching + assignment
9. Appointments
10. Blood inventory
11. Emergency alerts
12. Admin panel
13. File uploads (reports + avatar)
14. Blockchain explorer
15. Chatbot (when AI is integrated)
