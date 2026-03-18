# Vercel Deployment Guide - FIXED

## ✅ Issues Fixed

1. **Created `api/index.js`** - Proper serverless entry point
2. **Updated `vercel.json`** - Points to correct file
3. **Fixed database connection** - Added connection caching for serverless
4. **Fixed blockchain** - Uses `/tmp` directory on Vercel
5. **Updated `package.json`** - Added Node.js version requirement

## 🚀 Deploy Now

### Step 1: Push Changes to Git

```bash
git add .
git commit -m "Fix Vercel deployment configuration"
git push origin main
```

### Step 2: Deploy on Vercel

1. Go to [vercel.com](https://vercel.com)
2. Click "Add New Project"
3. Import your repository
4. **Add Environment Variables**:

```
NODE_ENV=production
MONGODB_URI=your_mongodb_connection_string
JWT_SECRET=your_jwt_secret
SECRET_KEY=your_encryption_key
ALLOWED_ORIGINS=https://yourfrontend.vercel.app
CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_api_key
CLOUDINARY_API_SECRET=your_api_secret
MAILTRAP_USER=your_mailtrap_user
MAILTRAP_PASS=your_mailtrap_pass
VERCEL=1
```

5. Click "Deploy"

### Step 3: Test

Visit: `https://your-project.vercel.app/`

You should see: "Blood Donation API is running..."

## 📝 What Changed

### Created `api/index.js`
```javascript
const app = require('../src/app');
module.exports = app;
```

### Updated `vercel.json`
```json
{
  "version": 2,
  "builds": [{ "src": "api/index.js", "use": "@vercel/node" }],
  "routes": [{ "src": "/(.*)", "dest": "api/index.js" }]
}
```

### Fixed `src/app.js`
- Added connection caching
- Exports app for Vercel
- Only starts server locally

### Fixed `src/config/db.js`
- Connection reuse for serverless
- Cached connections
- Proper timeout settings

### Fixed `src/blockchain/blockchain.js`
- Uses `/tmp` directory on Vercel
- Note: Blockchain resets on cold starts

## ⚠️ Important

**MongoDB Atlas**: Whitelist all IPs (0.0.0.0/0) in Network Access

**Firebase**: Convert service account to base64 and add as environment variable (optional, for push notifications)

## 🎯 Your API URL

After deployment:
```
https://your-project-name.vercel.app/api/users
https://your-project-name.vercel.app/api/hospitals
https://your-project-name.vercel.app/api/admin
```

## 🐛 Still Having Issues?

Check Vercel logs:
1. Go to your project
2. Click "Deployments"
3. Click latest deployment
4. View "Function Logs"

Common issues:
- Missing environment variables
- MongoDB connection string incorrect
- MongoDB not whitelisting Vercel IPs

## 🎉 Done!

Your API should now work on Vercel!
