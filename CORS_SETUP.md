# CORS Configuration Guide

## What Was Fixed

CORS (Cross-Origin Resource Sharing) has been properly configured to allow your frontend applications to communicate with the API.

## Changes Made

### 1. Installed CORS Package
```bash
npm install cors
```

### 2. Updated `src/app.js`
- Added `cors` middleware with secure configuration
- Configured allowed origins from environment variables
- Enabled credentials (cookies, authorization headers)
- Set allowed HTTP methods and headers
- Added preflight caching (24 hours)

### 3. Updated `.env`
- Added `NODE_ENV=development`
- Added `ALLOWED_ORIGINS` configuration

### 4. Created `.env.example`
- Template for environment variables
- Documentation for all required settings

### 5. Created `.gitignore`
- Prevents sensitive files from being committed
- Excludes `.env`, Firebase credentials, etc.

## Configuration

### Development Mode
In development, CORS allows:
- All origins listed in `ALLOWED_ORIGINS`
- Requests with no origin (Postman, mobile apps)

Default allowed origins:
- `http://localhost:3000` (React default)
- `http://localhost:3001` (Alternative React port)
- `http://localhost:5173` (Vite default)
- `http://localhost:4200` (Angular default)

### Production Mode
Set `NODE_ENV=production` and update `ALLOWED_ORIGINS` with your production frontend URLs:

```bash
NODE_ENV=production
ALLOWED_ORIGINS=https://yourdomain.com,https://www.yourdomain.com,https://app.yourdomain.com
```

## CORS Settings Explained

### `origin`
- **Development**: Allows configured origins + any origin (for testing)
- **Production**: Strictly enforces allowed origins list

### `credentials: true`
- Allows cookies and authorization headers
- Required for JWT authentication
- Frontend must set `withCredentials: true` in requests

### `methods`
Allowed HTTP methods:
- GET, POST, PUT, PATCH, DELETE, OPTIONS

### `allowedHeaders`
Headers that can be sent by the client:
- `Content-Type` (for JSON requests)
- `Authorization` (for JWT tokens)
- `X-Requested-With` (for AJAX requests)

### `exposedHeaders`
Headers that the client can access:
- `Content-Range`
- `X-Content-Range`

### `maxAge: 86400`
- Preflight requests cached for 24 hours
- Reduces OPTIONS requests

## Frontend Configuration

### Axios Example
```javascript
import axios from 'axios';

const api = axios.create({
  baseURL: 'http://localhost:5000/api',
  withCredentials: true, // Important for CORS with credentials
  headers: {
    'Content-Type': 'application/json'
  }
});

// Add token to requests
api.interceptors.request.use(config => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export default api;
```

### Fetch Example
```javascript
fetch('http://localhost:5000/api/users/me', {
  method: 'GET',
  credentials: 'include', // Important for CORS with credentials
  headers: {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${token}`
  }
})
.then(response => response.json())
.then(data => console.log(data));
```

### React Query Example
```javascript
import { QueryClient } from '@tanstack/react-query';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: async ({ queryKey }) => {
        const response = await fetch(`http://localhost:5000/api${queryKey[0]}`, {
          credentials: 'include',
          headers: {
            'Authorization': `Bearer ${localStorage.getItem('token')}`
          }
        });
        return response.json();
      }
    }
  }
});
```

## Testing CORS

### 1. Test with Postman
- No CORS issues (Postman doesn't enforce CORS)
- Good for API testing

### 2. Test with Browser
Open browser console and run:
```javascript
fetch('http://localhost:5000/api/users/me', {
  credentials: 'include',
  headers: {
    'Authorization': 'Bearer YOUR_TOKEN'
  }
})
.then(r => r.json())
.then(console.log)
.catch(console.error);
```

### 3. Check CORS Headers
In browser DevTools Network tab, check response headers:
- `Access-Control-Allow-Origin`
- `Access-Control-Allow-Credentials`
- `Access-Control-Allow-Methods`
- `Access-Control-Allow-Headers`

## Common CORS Errors

### Error: "No 'Access-Control-Allow-Origin' header"
**Solution**: Add your frontend URL to `ALLOWED_ORIGINS` in `.env`

### Error: "CORS policy: credentials mode is 'include'"
**Solution**: Ensure `credentials: true` in CORS config and `withCredentials: true` in frontend

### Error: "Method not allowed by CORS"
**Solution**: Check if HTTP method is in allowed methods list

### Error: "Header not allowed by CORS"
**Solution**: Add custom headers to `allowedHeaders` array

## Security Best Practices

1. **Never use `origin: '*'` with `credentials: true`**
   - This is a security risk
   - Current config properly validates origins

2. **Always validate origins in production**
   - Set `NODE_ENV=production`
   - List only trusted domains in `ALLOWED_ORIGINS`

3. **Use HTTPS in production**
   - Update `ALLOWED_ORIGINS` to use `https://`
   - Enforce HTTPS on your server

4. **Keep credentials secure**
   - Don't commit `.env` to version control
   - Use environment-specific configurations

5. **Monitor CORS errors**
   - Log CORS rejections
   - Alert on suspicious patterns

## Troubleshooting

### CORS still not working?

1. **Check environment variables**
   ```bash
   echo $ALLOWED_ORIGINS
   ```

2. **Restart the server**
   ```bash
   npm run start:dev
   ```

3. **Clear browser cache**
   - Hard refresh: Ctrl+Shift+R (Windows) or Cmd+Shift+R (Mac)

4. **Check browser console**
   - Look for CORS error messages
   - Verify request headers

5. **Verify CORS middleware order**
   - CORS should be before routes
   - Current order is correct

## Additional Resources

- [MDN CORS Documentation](https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS)
- [Express CORS Package](https://www.npmjs.com/package/cors)
- [CORS Best Practices](https://web.dev/cross-origin-resource-sharing/)

## Support

If you encounter CORS issues:
1. Check this guide
2. Verify environment variables
3. Test with browser DevTools
4. Check server logs for CORS errors
