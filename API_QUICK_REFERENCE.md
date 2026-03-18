# API Quick Reference

## 🔗 Base URL
```
https://medbackk.vercel.app
```

## 🔑 Authentication
All protected endpoints require JWT token in Authorization header:
```
Authorization: Bearer <your_jwt_token>
```

## 📋 Quick Endpoints

### Public Endpoints (No Auth Required)

#### User Registration
```http
POST /api/users/register
Content-Type: application/json

{
  "firstName": "John",
  "lastName": "Doe",
  "email": "john@example.com",
  "password": "password123",
  "phone": "1234567890"
}
```

#### User Login
```http
POST /api/users/login
Content-Type: application/json

{
  "email": "john@example.com",
  "password": "password123"
}
```

#### Hospital Registration
```http
POST /api/hospitals/register
Content-Type: application/json

{
  "name": "City Hospital",
  "address": "123 Main St",
  "location": {
    "type": "Point",
    "coordinates": [longitude, latitude]
  },
  "email": "hospital@example.com",
  "password": "password123",
  "phone": "1234567890",
  "hasBloodBank": "Yes"
}
```

#### Hospital Login
```http
POST /api/hospitals/login
Content-Type: application/json

{
  "email": "hospital@example.com",
  "password": "password123"
}
```

#### View Blockchain
```http
GET /api/blockchain/chain
```

### Protected Endpoints (Auth Required)

#### Get User Profile
```http
GET /api/users/me
Authorization: Bearer <token>
```

#### Create Medical Record
```http
POST /api/users/medical-record
Authorization: Bearer <token>
Content-Type: application/json

{
  "dateOfBirth": "1990-01-01",
  "gender": "Male",
  "weight": 70,
  "bloodType": "A+",
  "hemoglobin": 14.5,
  "bloodPressureSystolic": 120,
  "bloodPressureDiastolic": 80,
  "pulse": 72,
  "temperature": 36.8
}
```

#### Make Donation Request
```http
POST /api/users/make-request
Authorization: Bearer <token>
Content-Type: application/json

{
  "bloodType": "A+",
  "date": "2024-12-31T10:00:00Z",
  "isUrgent": false,
  "location": {
    "type": "Point",
    "coordinates": [longitude, latitude],
    "address": "123 Main St"
  }
}
```

#### Get Eligibility Status
```http
GET /api/users/eligibility
Authorization: Bearer <token>
```

#### Hospital - View Requests
```http
GET /api/hospitals/requests?status=Pending
Authorization: Bearer <token>
```

#### Hospital - Add Blood Inventory
```http
POST /api/hospitals/inventory
Authorization: Bearer <token>
Content-Type: application/json

{
  "bloodType": "A+",
  "availableBags": 10,
  "requiredBags": 5
}
```

#### Hospital - Send Emergency Alert
```http
POST /api/hospitals/send-alert
Authorization: Bearer <token>
Content-Type: application/json

{
  "bloodType": "O-",
  "requiredBags": 5,
  "location": {
    "type": "Point",
    "coordinates": [longitude, latitude],
    "address": "City Hospital"
  },
  "radiusKm": 20
}
```

## 🔧 Frontend Setup

### JavaScript/TypeScript
```javascript
const API_BASE_URL = 'https://medbackk.vercel.app/api';

// Login
async function login(email, password) {
  const response = await fetch(`${API_BASE_URL}/users/login`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  const data = await response.json();
  localStorage.setItem('token', data.token);
  return data;
}

// Authenticated Request
async function getProfile() {
  const token = localStorage.getItem('token');
  const response = await fetch(`${API_BASE_URL}/users/me`, {
    credentials: 'include',
    headers: { 'Authorization': `Bearer ${token}` }
  });
  return response.json();
}
```

### Axios
```javascript
import axios from 'axios';

const api = axios.create({
  baseURL: 'https://medbackk.vercel.app/api',
  withCredentials: true
});

api.interceptors.request.use(config => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Usage
const user = await api.get('/users/me');
const login = await api.post('/users/login', { email, password });
```

## 📊 Response Formats

### Success Response
```json
{
  "status": "success",
  "message": "Operation completed",
  "data": { ... }
}
```

### Error Response
```json
{
  "status": "fail",
  "message": "Error description",
  "errors": [ ... ]
}
```

## 🚨 Common Status Codes

- `200` - Success
- `201` - Created
- `400` - Bad Request (validation error)
- `401` - Unauthorized (no token or invalid token)
- `403` - Forbidden (insufficient permissions)
- `404` - Not Found
- `429` - Too Many Requests (rate limited)
- `500` - Internal Server Error

## 📝 Notes

- All dates should be in ISO 8601 format
- Coordinates are [longitude, latitude] (not lat, lng)
- Blood types: O-, O+, A-, A+, B-, B+, AB-, AB+
- Always include `credentials: 'include'` for CORS
- Store JWT token securely (localStorage or httpOnly cookie)

## 🔗 Full Documentation

See `PROJECT_DOCUMENTATION.md` for complete API documentation.
