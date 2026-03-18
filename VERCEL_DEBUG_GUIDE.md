# Vercel Debugging Guide

## 🔧 Fixes Applied

### 1. Fixed Firebase Service Account Loading
**Problem**: Firebase service account file was required at module load, causing crash on Vercel.

**Solution**: 
- Changed to conditional loading
- Supports environment variable (`FIREBASE_SERVICE_ACCOUNT_BASE64`)
- Gracefully handles missing file
- Push notifications disabled if Firebase not available

### 2. Fixed Database Connection
**Problem**: Database connection initialized immediately, potentially causing timeout.

**Solution**:
- Changed to lazy initialization
- Connects on first request
- Continues even if DB connection fails initially
- Better error handling

### 3. Added Health Check Endpoint
```
GET /health
```
Returns:
```json
{
  "status": "ok",
  "timestamp": "2024-01-01T00:00:00.000Z",
  "uptime": 123.456,
  "environment": "production"
}
```

### 4. Updated Vercel Configuration
- Increased max lambda size to 50mb
- Set memory to 1024MB
- Set max duration to 10 seconds
- Explicitly include src files

## 🚀 Deploy Now

```bash
git add .
git commit -m "Fix Firebase and database initialization for Vercel"
git push origin main
```

## 🔍 How to Check Vercel Logs

### Method 1: Vercel Dashboard
1. Go to https://vercel.com
2. Select your project: **medbackk**
3. Click **Deployments**
4. Click on the latest deployment
5. Click **View Function Logs**
6. Look for errors in red

### Method 2: Vercel CLI
```bash
# Install Vercel CLI
npm install -g vercel

# Login
vercel login

# View logs
vercel logs https://medbackk.vercel.app --follow
```

## 🧪 Test After Deployment

### Test 1: Health Check
```bash
curl https://medbackk.vercel.app/health
```

Expected:
```json
{
  "status": "ok",
  "timestamp": "...",
  "uptime": 0.123,
  "environment": "production"
}
```

### Test 2: Root Endpoint
```bash
curl https://medbackk.vercel.app/
```

Expected:
```json
{
  "message": "Blood Donation API is running...",
  "version": "1.0.0",
  "baseUrl": "https://medbackk.vercel.app",
  "endpoints": { ... }
}
```

### Test 3: API Endpoint
```bash
curl https://medbackk.vercel.app/api/blockchain/chain
```

## 🐛 Common Issues & Solutions

### Issue 1: "FUNCTION_INVOCATION_FAILED"

**Possible Causes**:
1. Missing environment variables
2. Module import errors
3. Syntax errors
4. Firebase initialization crash

**Check**:
```bash
# View function logs
vercel logs https://medbackk.vercel.app
```

**Solution**:
- Verify all environment variables are set in Vercel
- Check for any `require()` statements that might fail
- Look for syntax errors in logs

### Issue 2: Database Connection Timeout

**Symptoms**: 
- API works but database operations fail
- Timeout errors in logs

**Solution**:
1. MongoDB Atlas → Network Access
2. Add IP Address → Allow from Anywhere (0.0.0.0/0)
3. Verify connection string in Vercel environment variables

### Issue 3: Firebase Crashes

**Symptoms**:
- Function crashes on startup
- "Cannot find module" error for firebase-service-account.json

**Solution** (Already Applied):
- Firebase now loads conditionally
- Uses environment variable if available
- Gracefully handles missing file

**To Enable Firebase** (Optional):
```bash
# Convert service account to base64
# Windows PowerShell:
$content = Get-Content "src/config/firebase-service-account.json" -Raw
$bytes = [System.Text.Encoding]::UTF8.GetBytes($content)
$base64 = [Convert]::ToBase64String($bytes)
Write-Output $base64

# Add to Vercel:
# FIREBASE_SERVICE_ACCOUNT_BASE64=<paste_base64_here>
```

### Issue 4: Module Not Found

**Symptoms**:
- "Cannot find module" errors
- Import errors

**Solution**:
1. Check `package.json` - all dependencies in `dependencies` (not `devDependencies`)
2. Redeploy to clear cache
3. Check file paths are correct (case-sensitive)

### Issue 5: CORS Errors

**Symptoms**:
- API works in Postman but not browser
- "CORS policy" errors in browser console

**Solution**:
1. Add frontend URL to `ALLOWED_ORIGINS` in Vercel
2. Redeploy
3. Clear browser cache

## 📊 Environment Variables Checklist

Verify these are set in Vercel → Settings → Environment Variables:

```bash
✅ NODE_ENV=production
✅ API_BASE_URL=https://medbackk.vercel.app
✅ MONGODB_URI=mongodb+srv://...
✅ JWT_SECRET=supersecret12345
✅ SECRET_KEY=medBsec89
✅ ALLOWED_ORIGINS=http://localhost:3000,...,https://medbackk.vercel.app
✅ CLOUDINARY_CLOUD_NAME=dgepdaqlx
✅ CLOUDINARY_API_KEY=178726299812881
✅ CLOUDINARY_API_SECRET=NZrDsPNoyKyuXAZd0bwR873D_VI
✅ MAILTRAP_USER=ed7ddfebd69469
✅ MAILTRAP_PASS=257f660d3e1aeb
✅ VERCEL=1
⬜ FIREBASE_SERVICE_ACCOUNT_BASE64=<optional>
```

## 🔄 Redeploy Steps

1. **Commit changes**:
```bash
git add .
git commit -m "Fix Vercel deployment issues"
git push origin main
```

2. **Wait for deployment** (automatic)

3. **Or manual redeploy**:
   - Vercel Dashboard → Deployments → Redeploy

4. **Check logs immediately**:
```bash
vercel logs https://medbackk.vercel.app --follow
```

5. **Test endpoints**:
```bash
curl https://medbackk.vercel.app/health
curl https://medbackk.vercel.app/
```

## 📝 What to Look for in Logs

### Good Signs ✅
```
✅ "Database connected successfully"
✅ "Firebase Admin SDK initialized"
✅ "Server running on port 5000" (local only)
✅ No red error messages
```

### Bad Signs ❌
```
❌ "Cannot find module"
❌ "ECONNREFUSED" (database connection failed)
❌ "Timeout" errors
❌ "SyntaxError"
❌ Stack traces in red
```

## 🎯 Expected Behavior

After fixes:
1. ✅ Function starts without crashing
2. ✅ `/health` endpoint returns 200 OK
3. ✅ `/` endpoint returns API info
4. ✅ `/api/*` endpoints work
5. ✅ Database connects on first request
6. ✅ Firebase loads if configured (optional)

## 🆘 Still Not Working?

If still getting errors after applying fixes:

1. **Check Vercel function logs** - Look for specific error message
2. **Test locally first**:
   ```bash
   npm run start
   # Should work without errors
   ```
3. **Verify environment variables** - All required vars set in Vercel
4. **Check MongoDB Atlas** - IP whitelist includes 0.0.0.0/0
5. **Try minimal deployment** - Comment out routes one by one to isolate issue

## 📞 Get Specific Error

To help debug, share:
1. Exact error message from Vercel logs
2. Function logs screenshot
3. Which endpoint is failing
4. Environment variables list (without values)

The fixes applied should resolve the Firebase and database initialization issues that commonly cause Vercel crashes.
