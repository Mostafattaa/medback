# Base URL Configuration

## 🌐 Production Base URL

```
https://medbackk.vercel.app
```

## 📝 Configuration Updates

### 1. Environment Variables (.env)

```bash
# API Base URL
API_BASE_URL=https://medbackk.vercel.app

# CORS - Includes production URL
ALLOWED_ORIGINS=http://localhost:3000,http://localhost:3001,http://localhost:5173,http://localhost:4200,https://medbackk.vercel.app
```

### 2. App Configuration (src/app.js)

- ✅ Added base URL comment at top
- ✅ Updated CORS to include `https://medbackk.vercel.app`
- ✅ Added `.trim()` to handle whitespace in ALLOWED_ORIGINS
- ✅ Updated root endpoint to return JSON with API info

### 3. Root Endpoint Response

Now returns:
```json
{
  "message": "Blood Donation API is running...",
  "version": "1.0.0",
  "baseUrl": "https://medbackk.vercel.app",
  "endpoints": {
    "users": "/api/users",
    "hospitals": "/api/hospitals",
    "admin": "/api/admin",
    "blockchain": "/api/blockchain",
    "chatbot": "/api/chatbot"
  }
}
```

## 🔧 Vercel Environment Variables

Add these in Vercel Dashboard → Settings → Environment Variables:

```bash
NODE_ENV=production
API_BASE_URL=https://medbackk.vercel.app
MONGODB_URI=mongodb+srv://Medbridge:atta11med@medbridge.smssiyq.mongodb.net/blood_donation
JWT_SECRET=supersecret12345
SECRET_KEY=medBsec89
ALLOWED_ORIGINS=http://localhost:3000,http://localhost:3001,http://localhost:5173,http://localhost:4200,https://medbackk.vercel.app,https://yourfrontend.vercel.app
CLOUDINARY_CLOUD_NAME=dgepdaqlx
CLOUDINARY_API_KEY=178726299812881
CLOUDINARY_API_SECRET=NZrDsPNoyKyuXAZd0bwR873D_VI
MAILTRAP_USER=ed7ddfebd69469
MAILTRAP_PASS=257f660d3e1aeb
VERCEL=1
```

## 🎯 API Endpoints

All endpoints are prefixed with the base URL:

### Authentication
```
POST https://medbackk.vercel.app/api/users/register
POST https://medbackk.vercel.app/api/users/login
POST https://medbackk.vercel.app/api/hospitals/register
POST https://medbackk.vercel.app/api/hospitals/login
```

### User Endpoints
```
GET  https://medbackk.vercel.app/api/users/me
POST https://medbackk.vercel.app/api/users/medical-record
GET  https://medbackk.vercel.app/api/users/eligibility
POST https://medbackk.vercel.app/api/users/make-request
```

### Hospital Endpoints
```
GET  https://medbackk.vercel.app/api/hospitals/requests
POST https://medbackk.vercel.app/api/hospitals/inventory
POST https://medbackk.vercel.app/api/hospitals/send-alert
```

### Admin Endpoints
```
GET  https://medbackk.vercel.app/api/admin/users
GET  https://medbackk.vercel.app/api/admin/hospitals
GET  https://medbackk.vercel.app/api/admin/stats
```

### Blockchain Endpoints
```
GET  https://medbackk.vercel.app/api/blockchain/chain
GET  https://medbackk.vercel.app/api/blockchain/verify
GET  https://medbackk.vercel.app/api/blockchain/block/:hash
```

## 💻 Frontend Configuration

### React/Vite (.env.local)
```bash
VITE_API_BASE_URL=https://medbackk.vercel.app/api
```

### Next.js (.env.local)
```bash
NEXT_PUBLIC_API_BASE_URL=https://medbackk.vercel.app/api
```

### Angular (environment.ts)
```typescript
export const environment = {
  production: true,
  apiBaseUrl: 'https://medbackk.vercel.app/api'
};
```

### Vue.js (.env.production)
```bash
VUE_APP_API_BASE_URL=https://medbackk.vercel.app/api
```

## 📱 Frontend Integration Example

### Axios Setup
```javascript
import axios from 'axios';

const api = axios.create({
  baseURL: 'https://medbackk.vercel.app/api',
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json'
  }
});

// Add JWT token interceptor
api.interceptors.request.use(config => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export default api;
```

### Fetch Setup
```javascript
const API_BASE_URL = 'https://medbackk.vercel.app/api';

async function apiRequest(endpoint, options = {}) {
  const token = localStorage.getItem('token');
  
  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': token ? `Bearer ${token}` : '',
      ...options.headers
    }
  });
  
  if (!response.ok) {
    throw new Error(`API Error: ${response.statusText}`);
  }
  
  return response.json();
}

// Usage
const user = await apiRequest('/users/me');
const login = await apiRequest('/users/login', {
  method: 'POST',
  body: JSON.stringify({ email, password })
});
```

## 🔒 CORS Configuration

Your API now accepts requests from:

- ✅ `http://localhost:3000` (React default)
- ✅ `http://localhost:3001` (Alternative port)
- ✅ `http://localhost:5173` (Vite default)
- ✅ `http://localhost:4200` (Angular default)
- ✅ `https://medbackk.vercel.app` (Your API itself)
- ✅ Any frontend URL you add to `ALLOWED_ORIGINS`

### Adding Your Frontend URL

When you deploy your frontend:

1. Get your frontend URL (e.g., `https://yourfrontend.vercel.app`)
2. Go to Vercel → medbackk project → Settings → Environment Variables
3. Edit `ALLOWED_ORIGINS`
4. Add: `,https://yourfrontend.vercel.app`
5. Redeploy

## ✅ Testing

### Test Root Endpoint
```bash
curl https://medbackk.vercel.app/
```

Expected response:
```json
{
  "message": "Blood Donation API is running...",
  "version": "1.0.0",
  "baseUrl": "https://medbackk.vercel.app",
  "endpoints": {
    "users": "/api/users",
    "hospitals": "/api/hospitals",
    "admin": "/api/admin",
    "blockchain": "/api/blockchain",
    "chatbot": "/api/chatbot"
  }
}
```

### Test API Endpoint
```bash
curl https://medbackk.vercel.app/api/blockchain/chain
```

### Test from Browser Console
```javascript
fetch('https://medbackk.vercel.app/')
  .then(r => r.json())
  .then(console.log);
```

## 🚀 Deployment

After making these changes:

```bash
git add .
git commit -m "Add base URL configuration for Vercel deployment"
git push origin main
```

Vercel will automatically redeploy with the new configuration.

## 📊 Summary

- ✅ Base URL configured: `https://medbackk.vercel.app`
- ✅ CORS updated to include production URL
- ✅ Environment variables documented
- ✅ Root endpoint returns API information
- ✅ Frontend integration examples provided
- ✅ Ready for deployment

Your API is now fully configured with the production base URL! 🎉
