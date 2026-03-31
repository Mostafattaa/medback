# MedBridge — Complete Features Documentation
**Date:** March 31, 2026  
**Version:** 1.0.0  
**Base URL:** `https://medbackk.vercel.app`  
**Swagger UI:** `https://medbackk.vercel.app/api-docs`

---

## Table of Contents

1. [System Overview](#1-system-overview)
2. [Tech Stack](#2-tech-stack)
3. [User Roles](#3-user-roles)
4. [Authentication & Token System](#4-authentication--token-system)
5. [User Registration & Onboarding Flow](#5-user-registration--onboarding-flow)
6. [Hospital Registration & Verification Flow](#6-hospital-registration--verification-flow)
7. [Medical Record & Eligibility Engine](#7-medical-record--eligibility-engine)
8. [Blood & Plasma Compatibility Engine](#8-blood--plasma-compatibility-engine)
9. [Donation Request Lifecycle](#9-donation-request-lifecycle)
10. [Receive Request Lifecycle](#10-receive-request-lifecycle)
11. [Donor Matching System](#11-donor-matching-system)
12. [Appointment Management](#12-appointment-management)
13. [Blood Inventory Management](#13-blood-inventory-management)
14. [Emergency Alert System](#14-emergency-alert-system)
15. [Notification System](#15-notification-system)
16. [File Upload System](#16-file-upload-system)
17. [Blockchain Audit Trail](#17-blockchain-audit-trail)
18. [Admin Panel](#18-admin-panel)
19. [Chatbot (AI Placeholder)](#19-chatbot-ai-placeholder)
20. [Email System](#20-email-system)
21. [Push Notification System](#21-push-notification-system)
22. [Security Layers](#22-security-layers)
23. [Input Validation](#23-input-validation)
24. [Error Handling](#24-error-handling)
25. [Cron Jobs](#25-cron-jobs)
26. [API Endpoints Reference](#26-api-endpoints-reference)
27. [Data Models Reference](#27-data-models-reference)
28. [Environment Variables](#28-environment-variables)
29. [Deployment](#29-deployment)
30. [Known Limitations](#30-known-limitations)

---

## 1. System Overview

MedBridge is a blood donation management platform connecting donors, hospitals, and administrators. It handles the full lifecycle of blood and plasma donation — from donor registration and eligibility checking, through hospital matching and appointment scheduling, to blockchain-recorded audit trails and real-time push notifications.

---

## 2. Tech Stack

| Layer | Technology |
|---|---|
| Runtime | Node.js |
| Framework | Express 5 |
| Database | MongoDB (Mongoose ODM) |
| Hosting | Vercel Serverless |
| Authentication | JWT (access + refresh tokens) |
| Push Notifications | Firebase Admin SDK (FCM) |
| Email | Nodemailer + Mailtrap SMTP |
| File Storage | Cloudinary |
| Input Validation | Joi |
| Password Hashing | bcryptjs (salt rounds: 10) |
| Phone Encryption | AES-256 via crypto-js |
| Blockchain | Custom SHA-256 proof-of-work (in-process) |
| API Docs | OpenAPI 3.0 (Swagger UI) |
| Rate Limiting | express-rate-limit |
| Security Headers | Helmet.js |

---

## 3. User Roles

| Role | Description | Access Level |
|---|---|---|
| `User` | Registered donor/recipient | Own profile, requests, appointments, medical record |
| `Hospital` | Verified hospital staff | Requests management, donor matching, inventory, alerts |
| `Admin` | Platform administrator | Full platform access, user/hospital management |

---

## 4. Authentication & Token System

### Token Types

| Token | Expiry | Payload | Storage |
|---|---|---|---|
| Access Token | 15 minutes | `{ id, role }` | Client memory / secure storage |
| Refresh Token | 30 days | `{ id, type: "refresh" }` | Client secure storage + MongoDB |

### Auth Flow

| Step | Action | Endpoint |
|---|---|---|
| 1 | Register | `POST /api/user/register` |
| 2 | Verify email OTP | `POST /api/user/verify-email` |
| 3 | Login → get accessToken + refreshToken | `POST /api/user/login` |
| 4 | Use accessToken in `Authorization: Bearer <token>` header | All protected routes |
| 5 | On 401 → call refresh endpoint | `POST /api/user/refresh-token` |
| 6 | Logout → both tokens invalidated | `POST /api/user/logout` |

### Token Invalidation

| Event | What Happens |
|---|---|
| Logout | Access token added to `TokenBlocklist` (TTL 30d); refresh token cleared from DB |
| Refresh | New access token issued; refresh token unchanged |
| Password reset | Tokens remain valid (user must logout manually) |

### Middleware Guards

| Middleware | Purpose | Applied To |
|---|---|---|
| `protect` | Verifies Bearer token, checks blocklist, sets `req.user` or `req.hospital` | All protected routes |
| `isUser` | Ensures `req.user.role === "User"` | Donor-only actions |
| `isHospital` | Ensures `req.hospital` exists | Hospital-only actions |
| `isAdmin` | Ensures `req.user.role === "Admin"` | Admin-only actions |

---

## 5. User Registration & Onboarding Flow

| Step | Action | Endpoint | Notes |
|---|---|---|---|
| 1 | Register with name, email, password, phone | `POST /api/user/register` | Sends 6-digit OTP to email. User created with `isVerified: false` |
| 2 | Verify email with OTP | `POST /api/user/verify-email` | Sets `isVerified: true`. OTP expires in 10 minutes |
| 3 | Login | `POST /api/user/login` | Returns `accessToken` + `refreshToken` |
| 4 | Complete medical record | `POST /api/user/medical-record` | Required for donation eligibility. Triggers auto-calculation |
| 5 | Update FCM token | `PATCH /api/user/update-fcm-token` | Required for push notifications |
| 6 | Set location | `PUT /api/user/profile` | GeoJSON coordinates required for proximity matching |

### Registration Validation Rules

| Field | Rule |
|---|---|
| `firstName` / `lastName` | 2–30 characters, required |
| `email` | Valid email, unique |
| `password` | Min 8 chars, must contain uppercase, lowercase, number, special char |
| `phone` | Egyptian format: starts with `01`, 11 digits total |
| `role` | `User` or `Admin` (default: `User`) |

---

## 6. Hospital Registration & Verification Flow

| Step | Action | Endpoint | Notes |
|---|---|---|---|
| 1 | Register hospital | `POST /api/hospital/register` | `isVerified: false` by default. No tokens issued |
| 2 | Admin verifies hospital | `PATCH /api/admin/hospitals/:id/verify` | Sets `isVerified: true` |
| 3 | Hospital logs in | `POST /api/hospital/login` | Returns `accessToken` + `refreshToken`. Blocked if not verified |
| 4 | Update FCM token | (via profile update) | Required for push notifications |

### Hospital Registration Fields

| Field | Required | Notes |
|---|---|---|
| `name` | ✅ | Min 3 chars |
| `email` | ✅ | Unique |
| `password` | ✅ | Min 6 chars |
| `address` | ✅ | Human-readable address |
| `phone` | ✅ | Contact number |
| `location` | ✅ | GeoJSON `{ type: "Point", coordinates: [lng, lat] }` |
| `hasBloodBank` | optional | `"Yes"` or `"No"` (default: `"No"`) |
| `staffRole` | optional | Default: `"Hospital Staff"` |
| `fcmToken` | optional | For push notifications |

---

## 7. Medical Record & Eligibility Engine

### Medical Record Fields

| Field | Type | Required | Notes |
|---|---|---|---|
| `dateOfBirth` | Date | ✅ | Used to calculate age |
| `gender` | String | ✅ | `"Male"` or `"Female"` |
| `weight` | Number | ✅ | kg — min 30, max 300 |
| `height` | Number | optional | cm |
| `bloodType` | String | ✅ | One of 8 types: O-, O+, A-, A+, B-, B+, AB-, AB+ |
| `hemoglobin` | Number | optional | g/dL — required for blood eligibility |
| `proteinLevel` | Number | optional | g/dL — required for plasma eligibility |
| `bloodPressureSystolic` | Number | optional | mmHg |
| `bloodPressureDiastolic` | Number | optional | mmHg |
| `pulse` | Number | optional | bpm |
| `temperature` | Number | optional | °C |
| `chronicDiseases` | String | optional | Free text |
| `lastBloodDonationDate` | Date | optional | Auto-updated on appointment completion |
| `lastPlasmaDonationDate` | Date | optional | Auto-updated on plasma donation |
| `plasmaDonationsThisYear` | Number | auto | Resets Jan 1 via cron |
| `permanentlyDeferred` | Boolean | auto | Set by hospital/admin only |

### Auto-Calculated Eligibility Fields (never set by client)

| Field | Type | Description |
|---|---|---|
| `bloodEligible` | Boolean | Whether donor can give blood now |
| `bloodEligibilityReason` | String | Failure reason or null |
| `nextBloodEligibleDate` | Date | When they become eligible again |
| `plasmaEligible` | Boolean | Whether donor can give plasma now |
| `plasmaEligibilityReason` | String | Failure reason or null |
| `plasmaAllowedVolumeML` | Number | 625 / 750 / 800 mL based on weight |
| `nextPlasmaEligibleDate` | Date | When they become eligible again |

### Blood Donation Eligibility Rules (checked in order)

| # | Rule | Threshold |
|---|---|---|
| 1 | Not permanently deferred | — |
| 2 | Age | 18–65 years |
| 3 | Weight | ≥ 50 kg |
| 4 | Hemoglobin | ≥ 13.0 g/dL (Male), ≥ 12.5 g/dL (Female) |
| 5 | Systolic BP | 90–180 mmHg |
| 6 | Diastolic BP | 50–100 mmHg |
| 7 | Pulse | 50–100 bpm |
| 8 | Temperature | ≤ 37.5 °C |
| 9 | Last blood donation | ≥ 56 days ago |

### Plasma Donation Eligibility Rules

| # | Rule | Threshold |
|---|---|---|
| 1 | Not permanently deferred | — |
| 2 | Age | ≥ 18 years |
| 3 | Weight | ≥ 50 kg |
| 4 | Protein level | ≥ 6.0 g/dL |
| 5 | Last plasma donation | ≥ 7 days ago |
| 6 | Annual plasma donations | < 24 per year |

### Plasma Volume by Weight

| Weight | Allowed Volume |
|---|---|
| ≥ 70 kg | 800 mL |
| ≥ 60 kg | 750 mL |
| ≥ 50 kg | 625 mL |
| < 50 kg | Ineligible |

---

## 8. Blood & Plasma Compatibility Engine

### Blood Donation (Donor → Recipient)

| Donor Blood Type | Can Donate To |
|---|---|
| O- | O-, O+, A-, A+, B-, B+, AB-, AB+ (Universal Donor) |
| O+ | O+, A+, B+, AB+ |
| A- | A-, A+, AB-, AB+ |
| A+ | A+, AB+ |
| B- | B-, B+, AB-, AB+ |
| B+ | B+, AB+ |
| AB- | AB-, AB+ |
| AB+ | AB+ |

### Blood Receiving (Recipient ← Donors)

| Recipient Blood Type | Can Receive From |
|---|---|
| O- | O- |
| O+ | O-, O+ |
| A- | O-, A- |
| A+ | O-, O+, A-, A+ |
| B- | O-, B- |
| B+ | O-, O+, B-, B+ |
| AB- | O-, A-, B-, AB- |
| AB+ | All types (Universal Recipient) |

### Plasma Compatibility (ABO only, Rh ignored)

| Plasma Donor | Can Donate To |
|---|---|
| AB | AB, A, B, O (Universal Plasma Donor) |
| A | A, O |
| B | B, O |
| O | O only |

---

## 9. Donation Request Lifecycle

### Status Flow

```
Pending → (hospital assigns donor) → Matched
        → (donor accepts)          → Approved
        → (donor rejects)          → Pending (re-matchable)
        → (hospital completes)     → Completed
        → (user cancels)           → Cancelled
        → (hospital rejects)       → Rejected
```

### Donation Request Fields

| Field | Type | Notes |
|---|---|---|
| `requestId` | Number | Auto-incremented |
| `userId` | ObjectId → User | Who made the request |
| `date` | Date | Requested donation date — required |
| `bloodType` | String | Required |
| `isUrgent` | Boolean | Default false |
| `location` | GeoJSON Point | Optional |
| `status` | String | See flow above |
| `reviewedBy` | ObjectId → Hospital | Set when hospital reviews |
| `donorId` | ObjectId → User | Set when hospital assigns donor |
| `blockchainTxHash` | String | Set on creation |
| `blockIndex` | Number | Set on creation |

### Donation Request Actions

| Actor | Action | Endpoint | Condition |
|---|---|---|---|
| User | Create request | `POST /api/user/make-request` | Must be verified User |
| User | Cancel request | `PATCH /api/user/requests/donation/:id/cancel` | Status must be Pending or Matched |
| User (donor) | Accept/reject match | `PATCH /api/user/requests/donation/:id/respond` | Status must be Matched, user must be assigned donor |
| Hospital | Review request | `PATCH /api/hospital/review-request/donation/:id` | Any status |
| Hospital | Assign donor | `PATCH /api/hospital/requests/donation/:id/assign-donor` | — |
| Admin | Override status | `PATCH /api/admin/donation-requests/:id` | Admin only |

---

## 10. Receive Request Lifecycle

### Status Flow

```
Pending → (hospital reviews) → Matched / Approved / Rejected
        → (user cancels)     → Cancelled
        → (completed)        → Completed
```

### Receive Request Fields

| Field | Type | Notes |
|---|---|---|
| `receiveId` | Number | Auto-incremented |
| `userId` | ObjectId → User | Optional (user-submitted) |
| `hospitalId` | ObjectId → Hospital | Optional (hospital-submitted) |
| `bloodType` | String | Required |
| `isUrgent` | Boolean | If true → triggers nearby donor broadcast |
| `location` | GeoJSON Point | Required — used for geo-queries |
| `receivedDate` | Date | Required |
| `status` | String | Pending / Matched / Approved / Completed / Cancelled |
| `reviewedBy` | ObjectId → Hospital | Set when hospital reviews |
| `blockchainTxHash` | String | Set on creation |

### Urgent Broadcast Logic

| Step | Action |
|---|---|
| 1 | `isUrgent: true` + coordinates provided |
| 2 | MongoDB `$near` query finds all `isAvailable: true` users within 15 km |
| 3 | In-app `Notification` created for each nearby donor |
| 4 | Firebase multicast push notification sent to all valid FCM tokens |

---

## 11. Donor Matching System

### How It Works

| Step | Action |
|---|---|
| 1 | Hospital calls `GET /api/hospital/matched-donors?bloodType=A+&lat=30.06&lng=31.24` |
| 2 | System finds all `isAvailable: true` users with compatible blood types |
| 3 | Optionally filters by proximity using MongoDB `$near` (default 30 km radius) |
| 4 | Joins with `MedicalRecord` to verify `bloodEligible: true` |
| 5 | Returns merged list with donor info + eligibility data |
| 6 | Hospital assigns a donor via `PATCH /api/hospital/requests/:type/:id/assign-donor` |
| 7 | Donor and requester both receive notifications |

### Matched Donors Query Parameters

| Parameter | Required | Default | Description |
|---|---|---|---|
| `bloodType` | ✅ | — | Target blood type (e.g. `A+`) |
| `maxDistanceKm` | optional | 30 | Search radius in km |
| `lat` | optional | — | Latitude of search center |
| `lng` | optional | — | Longitude of search center |

---

## 12. Appointment Management

### Appointment Fields

| Field | Type | Notes |
|---|---|---|
| `appointmentId` | Number | Auto-incremented |
| `userId` | ObjectId → User | Required |
| `date` | Date | Required |
| `notes` | String | Optional |
| `status` | String | Scheduled / Completed / Cancelled |
| `scheduledBy` | ObjectId → Hospital | Set by hospital |

### Appointment Actions

| Actor | Action | Endpoint | Side Effects |
|---|---|---|---|
| User | Book appointment | `POST /api/user/book-appointment` | Optional `hospitalId` links to hospital |
| User | Cancel appointment | `PATCH /api/user/appointments/:id/cancel` | Status → Cancelled |
| Hospital | Schedule appointment | `POST /api/hospital/schedule` | Notifies donor + hospital |
| Hospital | Complete appointment | `PATCH /api/hospital/appointments/:id/complete` | Updates `lastBloodDonationDate`, recalculates eligibility, sets `isAvailable: false` |
| Hospital | Reschedule appointment | `PATCH /api/hospital/appointments/:id/reschedule` | Notifies donor |

---

## 13. Blood Inventory Management

### Inventory Fields

| Field | Type | Notes |
|---|---|---|
| `inventoryId` | Number | Auto-incremented |
| `hospitalId` | ObjectId → Hospital | Required |
| `bloodType` | String | Required |
| `availableBags` | Number | Default 0 |
| `requiredBags` | Number | Default 0 |
| `lastUpdate` | Date | Updated on every change |

### Inventory Actions

| Action | Endpoint | Notes |
|---|---|---|
| Add entry | `POST /api/hospital/inventory` | Creates new blood type entry |
| Get inventory | `GET /api/hospital/inventory` | Returns all entries for this hospital |
| Update entry | `PATCH /api/hospital/inventory/:id` | Updates bags count |
| Generate report | `GET /api/hospital/inventory-report` | Returns structured JSON report saved to DB |

### Inventory Report Structure

| Field | Description |
|---|---|
| `hospitalName` | Hospital name |
| `generatedAt` | ISO timestamp |
| `totalBloodTypes` | Count of blood type entries |
| `lowStockCount` | Count of entries where `availableBags < requiredBags` |
| `inventory` | Array of `{ bloodType, availableBags, requiredBags, status }` |

### Low Stock Detection

Dashboard uses MongoDB `$expr` to find entries where `availableBags < requiredBags` in real time.

---

## 14. Emergency Alert System

### Alert Fields

| Field | Type | Notes |
|---|---|---|
| `alertId` | Number | Auto-incremented |
| `hospitalId` | ObjectId → Hospital | Who triggered it |
| `bloodType` | String | Optional — target specific type |
| `requiredBags` | Number | Required |
| `location` | GeoJSON Point | Required — center of broadcast radius |
| `radiusKm` | Number | Default 20 km |
| `status` | String | `Active` / `Resolved` |

### Alert Broadcast Flow

| Step | Action |
|---|---|
| 1 | Hospital calls `POST /api/hospital/send-alert` with location + bloodType + requiredBags |
| 2 | Alert document created in DB |
| 3 | MongoDB `$near` query finds all users within `radiusKm` |
| 4 | In-app `Notification` created for each nearby user |
| 5 | Firebase multicast push notification sent to all valid FCM tokens |
| 6 | Response includes `notifiedUsers` count |

---

## 15. Notification System

### Notification Fields

| Field | Type | Notes |
|---|---|---|
| `notificationId` | Number | Auto-incremented |
| `userId` | ObjectId → User | Target user (null if hospital notification) |
| `hospitalId` | ObjectId → Hospital | Target hospital (null if user notification) |
| `objective` | String | Notification message — required |
| `isRead` | Boolean | Default false |
| `appointmentId` | ObjectId | Optional context reference |
| `alertId` | ObjectId | Optional context reference |
| `requestId` | ObjectId | Optional context reference |

### Notification Triggers

| Event | Recipient(s) |
|---|---|
| Hospital reviews donation/receive request | Requesting user |
| Hospital assigns donor to request | Assigned donor + original requester |
| Donor accepts/rejects match | Reviewing hospital |
| Hospital schedules appointment | Donor + hospital |
| Appointment completed | Donor |
| Appointment rescheduled | Donor |
| Hospital changes donor availability | Donor |
| Urgent receive request submitted | All available donors within 15 km |
| Emergency alert sent | All users within `radiusKm` |

### Notification Endpoints

| Action | Endpoint | Auth |
|---|---|---|
| Get user notifications | `GET /api/user/notifications` | User |
| Mark one as read | `PATCH /api/user/notifications/:id/read` | User |
| Mark all as read | `PATCH /api/user/notifications/read-all` | User |
| Get hospital notifications | `GET /api/hospital/notifications` | Hospital |
| Mark hospital notif as read | `PATCH /api/hospital/notifications/:id/read` | Hospital |

---

## 16. File Upload System

### Upload Types

| Type | Field Name | Endpoint | Folder | Formats | Max Size | Transformation |
|---|---|---|---|---|---|---|
| Medical Report | `report` | `POST /api/user/upload-report` | `medbridge/medical-reports` | PDF, PNG, JPG, JPEG | 10 MB | None |
| Profile Avatar | `avatar` | `POST /api/user/upload-avatar` | `medbridge/avatars` | PNG, JPG, JPEG, WEBP | 5 MB | 400×400 face-fill crop |

### Medical Report Fields

| Field | Notes |
|---|---|
| `fileUrl` | Cloudinary secure URL |
| `publicId` | Cloudinary public_id (used for deletion) |
| `originalName` | Original filename from client |
| `reportType` | e.g. "Blood Test", "X-Ray", "MRI", "CBC", "General" |

### Upload Behavior

| Action | Behavior |
|---|---|
| Upload avatar | Old avatar deleted from Cloudinary before new one saved |
| Delete report | File removed from Cloudinary + DB record deleted |
| Upload report | Stored in Cloudinary, URL saved to `MedicalReport` collection |

---

## 17. Blockchain Audit Trail

### Overview

| Property | Value |
|---|---|
| Algorithm | Custom SHA-256 proof-of-work |
| Difficulty | 2 (hash must start with `00`) |
| Persistence | JSON file — `chain.json` locally, `/tmp/chain.json` on Vercel |
| Note | Ephemeral on Vercel — resets on cold start |

### Recorded Events

| Event | Trigger | Data Recorded |
|---|---|---|
| `DONATION_REQUEST_CREATED` | User creates donation request | requestId, mongoId, userId, bloodType, location, date, status |
| `RECEIVE_REQUEST_CREATED` | User creates receive request | receiveId, mongoId, receivedDate, status |
| `REQUEST_REVIEWED` | Hospital reviews any request | requestType, mongoId, newStatus, reviewedBy (hospitalId + name) |

### Blockchain Endpoints

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | `/api/blockchain/chain` | Public | Full chain with block count |
| GET | `/api/blockchain/verify` | Public | `{ valid: boolean }` — chain integrity check |
| GET | `/api/blockchain/block/:hash` | Public | Single block by hash |

---

## 18. Admin Panel

### Admin Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/admin/users` | Get all users (paginated: `?page`, `?limit`) |
| DELETE | `/api/admin/users/:id` | Hard delete a user |
| PATCH | `/api/admin/users/:id/ban` | Ban or unban user (`{ isBanned: true/false }`) |
| GET | `/api/admin/hospitals` | Get all hospitals (paginated) |
| DELETE | `/api/admin/hospitals/:id` | Hard delete a hospital |
| PATCH | `/api/admin/hospitals/:id/verify` | Verify a hospital (sets `isVerified: true`) |
| GET | `/api/admin/donation-requests` | Get all donation requests (populated) |
| PATCH | `/api/admin/donation-requests/:id` | Override donation request status |
| GET | `/api/admin/receive-requests` | Get all receive requests (populated) |
| GET | `/api/admin/alerts` | Get all emergency alerts (populated with hospital) |
| GET | `/api/admin/appointments` | Get all appointments (paginated) |
| GET | `/api/admin/stats` | Platform-wide statistics |

### Admin Stats Response

| Field | Description |
|---|---|
| `users.total` | Total registered users |
| `users.banned` | Total banned users |
| `hospitals.total` | Total registered hospitals |
| `hospitals.verified` | Verified hospitals |
| `hospitals.pendingVerification` | Hospitals awaiting admin approval |
| `requests.donation.total` | Total donation requests |
| `requests.donation.pending` | Pending donation requests |
| `requests.receive.total` | Total receive requests |
| `requests.receive.urgentPending` | Urgent pending receive requests |
| `alerts.active` | Currently active emergency alerts |

---

## 19. Chatbot (AI Placeholder)

| Property | Value |
|---|---|
| Endpoint | `POST /api/chatbot/analyze` |
| Auth | Protected + isUser |
| Status | Placeholder — returns static response |
| Storage | Saves `questions` + `symptoms` to `Message` collection |

### Integration Point

The controller is ready for AI integration. Drop in an API call between message save and response:

```javascript
// TODO: Replace with actual AI call
const aiResponse = await openai.chat.completions.create({ ... });
```

---

## 20. Email System

### Email Provider

| Property | Value |
|---|---|
| Provider | Mailtrap SMTP (sandbox) |
| Host | `sandbox.smtp.mailtrap.io` |
| Port | 587 |
| Template Engine | HTML file with `{{placeholder}}` replacement |
| Template Location | `src/views/emails/otpEmail.html` |

### Email Triggers

| Trigger | Subject | Template |
|---|---|---|
| User registration | "Welcome to MedBridge - Verify Your Account" | `otpEmail.html` |
| Forgot password | "Your Password Reset Code" | `otpEmail.html` |

### OTP Details

| Type | Length | Expiry | Hashing |
|---|---|---|---|
| Registration OTP | 6 digits | 10 minutes | Plain (stored as-is) |
| Password reset OTP | 4 digits | 10 minutes | SHA-256 hashed in DB |

---

## 21. Push Notification System

### Provider

| Property | Value |
|---|---|
| Provider | Firebase Cloud Messaging (FCM) |
| SDK | Firebase Admin SDK |
| Init | From `FIREBASE_SERVICE_ACCOUNT_BASE64` env var (production) or JSON file (local) |

### Push Notification Types

| Type | Method | Trigger |
|---|---|---|
| Single | `sendPushNotification(token, title, body)` | Individual targeted notification |
| Multicast | `sendMulticastPushNotification(tokens[], title, body)` | Broadcast to multiple users |

### FCM Token Management

| Action | Endpoint |
|---|---|
| Update user FCM token | `PATCH /api/user/update-fcm-token` |
| Update hospital FCM token | Via profile update or registration |

---

## 22. Security Layers

| Layer | Implementation | Details |
|---|---|---|
| Rate Limiting | express-rate-limit | 100 req/hr global; 5 req/15min on auth endpoints |
| CORS | Custom origin whitelist | Configurable via `ALLOWED_ORIGINS` env var |
| Security Headers | Helmet.js | CSP configured for Swagger CDN |
| Body Sanitization | Custom middleware | Strips `$`-prefixed keys (NoSQL injection prevention) |
| Password Hashing | bcryptjs | Salt rounds: 10 |
| Phone Encryption | AES-256 (crypto-js) | Key from `SECRET_KEY` env var |
| Token Blocklist | MongoDB TTL collection | Revoked tokens auto-deleted after 30 days |
| Stack Trace Exposure | Conditional | Only shown in `NODE_ENV=development` |
| Login Guards | Controller-level | `isVerified` + `isBanned` checked before token issuance |
| Refresh Token Binding | DB-stored | Refresh token validated against stored value — prevents reuse after logout |

---

## 23. Input Validation

All write endpoints are protected by Joi validation middleware.

| Schema | File | Applied To |
|---|---|---|
| `registerSchema` | user.validation.js | `POST /api/user/register` |
| `forgotPasswordSchema` | user.validation.js | `POST /api/user/forgot-password` |
| `resetPasswordSchema` | user.validation.js | `POST /api/user/reset-password` |
| `registerHospital` | hospital.validation.js | `POST /api/hospital/register` |
| `loginHospital` | hospital.validation.js | `POST /api/hospital/login` |
| `scheduleAppointment` | appointment.validation.js | `POST /api/hospital/schedule` |
| `createOrUpdateRecord` | medicalRecord.validation.js | `POST/PUT /api/user/medical-record` |

### Validation Middleware Behavior

| Schema Type | Behavior |
|---|---|
| Raw Joi schema | Validates `req.body` directly |
| Keyed schema `{ body, params, query }` | Validates each section independently |

---

## 24. Error Handling

All errors pass through the global error handler (`src/middleware/errorMiddleware.js`).

| Error Type | HTTP Status | Normalized Message |
|---|---|---|
| Mongoose `CastError` (bad ObjectId) | 400 | `Invalid <field>: <value>` |
| Mongoose `ValidationError` | 400 | All validation messages joined |
| MongoDB duplicate key (code 11000) | 400 | `Duplicate value for <field>` |
| `JsonWebTokenError` | 401 | `Invalid token. Please log in again.` |
| `TokenExpiredError` | 401 | `Your token has expired. Please log in again.` |
| Unhandled operational errors | 500 | `error.message` |
| Stack traces | Dev only | Only when `NODE_ENV=development` |

---

## 25. Cron Jobs

| Job | Endpoint | Schedule | Auth | Action |
|---|---|---|---|---|
| Reset plasma counter | `POST /api/cron/reset-plasma-counter` | Jan 1 midnight (via Vercel Cron) | `x-cron-secret` header | Sets `plasmaDonationsThisYear: 0` for all records |

### Vercel Cron Configuration (`vercel.json`)

```json
{
  "crons": [
    {
      "path": "/api/cron/reset-plasma-counter",
      "schedule": "0 0 1 1 *"
    }
  ]
}
```

---

## 26. API Endpoints Reference

### User Endpoints (`/api/user`)

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/register` | Public | Register new user |
| POST | `/verify-email` | Public | Verify email with OTP |
| POST | `/login` | Public | Login — returns accessToken + refreshToken |
| POST | `/logout` | Protected | Invalidate both tokens |
| POST | `/refresh-token` | Public | Get new access token using refresh token |
| POST | `/forgot-password` | Public | Send password reset OTP |
| POST | `/reset-password` | Public | Reset password with OTP |
| GET | `/me` | Protected | Get own profile |
| PUT | `/profile` | Protected | Update profile |
| PATCH | `/update-fcm-token` | Protected | Update FCM push token |
| GET | `/dashboard` | Protected | Dashboard statistics |
| POST | `/make-request` | User | Create donation request |
| PATCH | `/requests/donation/:id/respond` | User | Accept or reject matched request |
| POST | `/receive-request` | User | Submit receive (need blood) request |
| GET | `/my-requests` | Protected | Get own requests (`?type=donation\|receive`) |
| PATCH | `/requests/:type/:id/cancel` | Protected | Cancel own request |
| GET | `/donation-history` | Protected | Completed donation history |
| POST | `/book-appointment` | User | Book appointment |
| GET | `/appointments` | Protected | Get own appointments |
| PATCH | `/appointments/:id/cancel` | Protected | Cancel appointment |
| POST | `/medical-record` | Protected | Create/upsert medical record |
| GET | `/medical-record` | Protected | Get own medical record |
| PUT | `/medical-record` | Protected | Update medical record |
| GET | `/eligibility` | Protected | Blood + plasma eligibility status |
| GET | `/compatibility` | Protected | Blood type compatibility chart |
| GET | `/notifications` | Protected | Get notifications |
| PATCH | `/notifications/read-all` | Protected | Mark all notifications read |
| PATCH | `/notifications/:id/read` | Protected | Mark one notification read |
| POST | `/upload-report` | Protected | Upload medical report (multipart) |
| GET | `/reports` | Protected | Get own medical reports |
| DELETE | `/reports/:id` | Protected | Delete medical report |
| POST | `/upload-avatar` | Protected | Upload profile picture (multipart) |

### Hospital Endpoints (`/api/hospital`)

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/register` | Public | Register hospital |
| POST | `/login` | Public | Login — returns accessToken + refreshToken |
| POST | `/logout` | Hospital | Invalidate both tokens |
| POST | `/refresh-token` | Public | Get new access token |
| GET | `/me` | Hospital | Get own hospital profile |
| PUT | `/profile` | Hospital | Update hospital profile |
| GET | `/dashboard-stats` | Hospital | Dashboard statistics |
| GET | `/requests` | Hospital | Get all requests (`?type`, `?status`, `?bloodType`, `?isUrgent`) |
| GET | `/requests/:type/:id` | Hospital | Get single request detail |
| PATCH | `/review-request/:type/:id` | Hospital | Approve/deny request |
| GET | `/matched-donors` | Hospital | Find compatible eligible donors |
| PATCH | `/requests/:type/:id/assign-donor` | Hospital | Assign donor to request |
| PATCH | `/users/:userId/availability` | Hospital | Set donor availability |
| POST | `/schedule` | Hospital | Schedule appointment for donor |
| PATCH | `/appointments/:id/complete` | Hospital | Mark appointment completed |
| PATCH | `/appointments/:id/reschedule` | Hospital | Reschedule appointment |
| GET | `/donations/history` | Hospital | Completed donation history |
| POST | `/inventory` | Hospital | Add blood inventory entry |
| GET | `/inventory` | Hospital | Get own inventory |
| PATCH | `/inventory/:id` | Hospital | Update inventory entry |
| GET | `/inventory-report` | Hospital | Generate inventory report |
| POST | `/send-alert` | Hospital | Send emergency alert |
| GET | `/notifications` | Hospital | Get hospital notifications |
| PATCH | `/notifications/:id/read` | Hospital | Mark notification read |

### Admin Endpoints (`/api/admin`)

| Method | Endpoint | Description |
|---|---|---|
| GET | `/users` | All users (paginated) |
| DELETE | `/users/:id` | Delete user |
| PATCH | `/users/:id/ban` | Ban/unban user |
| GET | `/hospitals` | All hospitals (paginated) |
| DELETE | `/hospitals/:id` | Delete hospital |
| PATCH | `/hospitals/:id/verify` | Verify hospital |
| GET | `/donation-requests` | All donation requests |
| PATCH | `/donation-requests/:id` | Override request status |
| GET | `/receive-requests` | All receive requests |
| GET | `/alerts` | All emergency alerts |
| GET | `/appointments` | All appointments (paginated) |
| GET | `/stats` | Platform-wide statistics |

### Other Endpoints

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | `/api/blockchain/chain` | Public | Full blockchain |
| GET | `/api/blockchain/verify` | Public | Chain integrity check |
| GET | `/api/blockchain/block/:hash` | Public | Single block by hash |
| POST | `/api/chatbot/analyze` | User | AI chatbot (placeholder) |
| POST | `/api/cron/reset-plasma-counter` | Cron secret | Reset annual plasma counters |
| GET | `/api-docs` | Public | Swagger UI |
| GET | `/health` | Public | Health check |

---

## 27. Data Models Reference

| Model | Collection | Auto-ID Field | Key Indexes | Notes |
|---|---|---|---|---|
| User | `users` | `userId` | `email` (unique), `location` (2dsphere sparse) | Has `refreshToken` field |
| Hospital | `hospitals` | `hospitalId` | `email` (unique), `location` (2dsphere) | Has `refreshToken` field |
| MedicalRecord | `medicalrecords` | `recordId` | `userId` (unique) | One per user, eligibility auto-calculated on save |
| DonationRequest | `donationrequests` | `requestId` | `location` (2dsphere sparse) | Blockchain-recorded on creation |
| ReceiveRequest | `receiverequests` | `receiveId` | `location` (2dsphere) | Blockchain-recorded on creation |
| Appointment | `appointments` | `appointmentId` | — | Completion triggers eligibility recalculation |
| BloodInventory | `bloodinventories` | `inventoryId` | — | Low-stock detected via `$expr` |
| EmergencyAlert | `emergencyalerts` | `alertId` | `location` (2dsphere) | Triggers multicast push on creation |
| Notification | `notifications` | `notificationId` | — | Targets either userId or hospitalId |
| MedicalReport | `medicalreports` | `reportId` | — | Cloudinary file reference |
| Report | `reports` | `reportId` | — | Inventory report — content stored as JSON string |
| Message | `messages` | `messageId` | — | Chatbot message history |
| ChatBot | `chatbots` | `chatbotId` | — | Chatbot session (unused until AI integrated) |
| TokenBlocklist | `tokenblocklists` | — | `token` (unique), `createdAt` (TTL 30d) | Revoked access tokens |
| Counter | `counters` | — | `id` | Auto-increment sequences for all models |

---

## 28. Environment Variables

| Variable | Required | Description |
|---|---|---|
| `MONGODB_URI` | ✅ | MongoDB connection string |
| `JWT_SECRET` | ✅ | JWT signing secret (used for both access + refresh tokens) |
| `SECRET_KEY` | ✅ | AES-256 encryption key for phone numbers |
| `MAILTRAP_USER` | ✅ | Mailtrap SMTP username |
| `MAILTRAP_PASS` | ✅ | Mailtrap SMTP password |
| `CLOUDINARY_CLOUD_NAME` | ✅ | Cloudinary cloud name |
| `CLOUDINARY_API_KEY` | ✅ | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | ✅ | Cloudinary API secret |
| `FIREBASE_SERVICE_ACCOUNT_BASE64` | ✅ (prod) | Base64-encoded Firebase service account JSON |
| `CRON_SECRET` | ✅ | Secret header value for plasma reset cron endpoint |
| `ALLOWED_ORIGINS` | optional | Comma-separated CORS allowed origins |
| `NODE_ENV` | optional | `development` enables stack traces in error responses |
| `PORT` | optional | Server port (default: 5000) |
| `VERCEL` | auto | Set to `1` by Vercel — controls blockchain path + server start |

---

## 29. Deployment

| Property | Value |
|---|---|
| Platform | Vercel Serverless |
| Entry Point | `api/index.js` |
| Production URL | `https://medbackk.vercel.app` |
| Swagger Docs | `https://medbackk.vercel.app/api-docs` |
| DB Connection | Lazy + cached per serverless instance |
| Blockchain Storage | `/tmp/chain.json` (ephemeral per instance) |

### Vercel Configuration (`vercel.json`)

| Setting | Value |
|---|---|
| Rewrites | All routes → `api/index.js` |
| Cron | `POST /api/cron/reset-plasma-counter` on Jan 1 midnight |

---

## 30. Known Limitations

| # | Issue | Severity | Status | Notes |
|---|---|---|---|---|
| 1 | Blockchain ephemeral on Vercel | Medium | Open | Chain resets on cold start. Needs DB-backed persistence for production. |
| 2 | Chatbot AI not integrated | Low | Open | Placeholder response. Controller ready — drop in OpenAI/Gemini/custom API call. |
| 3 | Emergency push notifications | Low | ✅ Fixed | Firebase multicast called in `sendAlert`. In-app + push both work. |
| 4 | Hospital login `isVerified` check | Low | ✅ Fixed | Unverified hospitals get 403 on login. |
| 5 | `plasmaDonationsThisYear` auto-reset | Low | ✅ Fixed | Cron endpoint added, scheduled Jan 1 via `vercel.json`. |
| 6 | No refresh token mechanism | Low | ✅ Fixed | Access tokens 15m, refresh tokens 30d. Full refresh flow implemented. |
| 7 | `book-appointment` hospital reference | Low | ✅ Fixed | Optional `hospitalId` in body stored as `scheduledBy`. |
| 8 | Inventory report plain string | Low | ✅ Fixed | Report stores and returns structured JSON. |

---

## Frontend Integration Order (Recommended)

| Priority | Screen / Feature | Depends On |
|---|---|---|
| 1 | Register + OTP verify + Login | Auth endpoints |
| 2 | User profile + Medical record onboarding | Profile + Medical record endpoints |
| 3 | Eligibility + Compatibility display | Medical record |
| 4 | Donation request creation + My requests | Donation request endpoints |
| 5 | Receive request + Urgent broadcast | Receive request endpoints |
| 6 | Notifications (in-app) | Notification endpoints + FCM token |
| 7 | Hospital dashboard + Request management | Hospital endpoints |
| 8 | Donor matching + Assignment | Matched donors endpoint |
| 9 | Appointments | Appointment endpoints |
| 10 | Blood inventory | Inventory endpoints |
| 11 | Emergency alerts | Alert endpoint |
| 12 | Admin panel | Admin endpoints |
| 13 | File uploads (reports + avatar) | Upload endpoints |
| 14 | Blockchain explorer | Blockchain endpoints |
| 15 | Chatbot | When AI is integrated |
