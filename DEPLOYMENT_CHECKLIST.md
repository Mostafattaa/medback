# 🚀 Deployment Checklist

## ✅ Pre-Deployment (Completed)

- [x] CORS configured
- [x] Serverless entry point created (`api/index.js`)
- [x] Database connection optimized for serverless
- [x] Vercel configuration updated (`vercel.json`)
- [x] Environment variables documented
- [x] `.gitignore` created
- [x] Blockchain storage fixed for Vercel

## 📋 Vercel Deployment Steps

### Step 1: Add Environment Variables in Vercel

Go to: https://vercel.com → Your Project → Settings → Environment Variables

Add these variables:

```
✅ NODE_ENV = production
✅ MONGODB_URI = mongodb+srv://Medbridge:atta11med@medbridge.smssiyq.mongodb.net/blood_donation
✅ JWT_SECRET = supersecret12345
✅ SECRET_KEY = medBsec89
✅ ALLOWED_ORIGINS = http://localhost:3000,https://yourfrontend.vercel.app
✅ CLOUDINARY_CLOUD_NAME = dgepdaqlx
✅ CLOUDINARY_API_KEY = 178726299812881
✅ CLOUDINARY_API_SECRET = NZrDsPNoyKyuXAZd0bwR873D_VI
✅ MAILTRAP_USER = ed7ddfebd69469
✅ MAILTRAP_PASS = 257f660d3e1aeb
✅ VERCEL = 1
```

### Step 2: MongoDB Atlas Configuration

1. Go to: https://cloud.mongodb.com
2. Select your cluster
3. Network Access → Add IP Address
4. Select "Allow Access from Anywhere" (0.0.0.0/0)
5. Save

### Step 3: Redeploy

**Option A: Automatic (Git Push)**
```bash
git add .
git commit -m "Configure for Vercel deployment"
git push origin main
```

**Option B: Manual (Vercel Dashboard)**
1. Go to Vercel Dashboard
2. Select your project
3. Deployments → Click "Redeploy"

### Step 4: Test Deployment

```bash
# Test root
curl https://medbackk.vercel.app/

# Test API
curl https://medbackk.vercel.app/api/blockchain/chain
```

Expected: No 500 errors, API responds correctly

## 🔍 Post-Deployment Verification

### 1. Check Deployment Status
- [ ] Deployment shows "Ready" status in Vercel
- [ ] No build errors in deployment logs
- [ ] Function logs show no errors

### 2. Test Endpoints
- [ ] Root endpoint returns "Blood Donation API is running..."
- [ ] `/api/blockchain/chain` returns blockchain data
- [ ] `/api/users/register` accepts registration
- [ ] `/api/users/login` returns JWT token

### 3. Test from Frontend
- [ ] Frontend can connect to API
- [ ] CORS allows requests from frontend
- [ ] Authentication works (login/register)
- [ ] Protected endpoints work with JWT token

### 4. Database Connection
- [ ] MongoDB connection successful
- [ ] Data persists across requests
- [ ] No connection timeout errors

## 🎯 Your API URLs

**Base URL**: `https://medbackk.vercel.app`

**API Endpoints**:
- Users: `https://medbackk.vercel.app/api/users/*`
- Hospitals: `https://medbackk.vercel.app/api/hospitals/*`
- Admin: `https://medbackk.vercel.app/api/admin/*`
- Blockchain: `https://medbackk.vercel.app/api/blockchain/*`
- Chatbot: `https://medbackk.vercel.app/api/chatbot/*`

## 🔧 Frontend Integration

### Update Frontend API URL

**React/Vite** (`.env.local`):
```
VITE_API_URL=https://medbackk.vercel.app/api
```

**Next.js** (`.env.local`):
```
NEXT_PUBLIC_API_URL=https://medbackk.vercel.app/api
```

**Angular** (`environment.ts`):
```typescript
export const environment = {
  apiUrl: 'https://medbackk.vercel.app/api'
};
```

### Update CORS After Frontend Deployment

When you deploy your frontend:
1. Get your frontend URL (e.g., `https://yourfrontend.vercel.app`)
2. Go to Vercel → Your API Project → Settings → Environment Variables
3. Edit `ALLOWED_ORIGINS`
4. Add: `,https://yourfrontend.vercel.app`
5. Redeploy

## 🐛 Troubleshooting

### If Deployment Fails

1. **Check Vercel Logs**
   - Deployments → Click deployment → View Function Logs
   - Look for error messages

2. **Common Issues**:
   - Missing environment variables → Add them in Vercel settings
   - MongoDB connection error → Whitelist IPs in MongoDB Atlas
   - Module not found → Check `package.json` dependencies

3. **Test Locally First**
   ```bash
   npm run start
   ```
   If it works locally, it should work on Vercel

### If API Returns 500 Errors

1. Check function logs in Vercel
2. Verify MongoDB connection string
3. Ensure all environment variables are set
4. Check MongoDB Atlas IP whitelist

### If CORS Errors Occur

1. Verify `ALLOWED_ORIGINS` includes your frontend URL
2. Redeploy after changing environment variables
3. Check frontend uses `credentials: 'include'`

## 📊 Monitoring

### Set Up Monitoring (Optional)

**UptimeRobot** (Free):
1. Sign up at uptimerobot.com
2. Add monitor: `https://medbackk.vercel.app/`
3. Check interval: 5 minutes
4. Keeps your API warm (reduces cold starts)

**Vercel Analytics** (Pro Plan):
1. Enable in project settings
2. View performance metrics
3. Monitor API usage

## 🎉 Success Criteria

Your deployment is successful when:

- ✅ Vercel shows "Ready" status
- ✅ `https://medbackk.vercel.app/` returns API message
- ✅ All API endpoints respond without errors
- ✅ Frontend can connect and authenticate
- ✅ Database operations work correctly
- ✅ No CORS errors in browser console

## 📚 Documentation Files

- `VERCEL_SETUP_COMPLETE.md` - Complete setup guide
- `API_QUICK_REFERENCE.md` - Quick API reference
- `PROJECT_DOCUMENTATION.md` - Full API documentation
- `CORS_SETUP.md` - CORS configuration guide
- `VERCEL_FIX_SUMMARY.md` - What was fixed

## 🚀 You're Ready!

Your Blood Donation API is configured and ready for deployment at:

```
https://medbackk.vercel.app
```

Follow the checklist above to complete deployment and start using your API!
