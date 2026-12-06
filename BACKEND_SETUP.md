# Vercel + Supabase setup

The static UI calls Vercel serverless endpoints at /api/auth/login and /api/state.
The Supabase secret/service-role key and login password hashes stay on the server. Use either SUPABASE_SECRET_KEY (new sb_secret key) or SUPABASE_SERVICE_ROLE_KEY (legacy JWT key).

1. Create/connect a Supabase project from the Vercel Marketplace and add its environment variables to the Vercel project.
2. Run supabase/schema.sql in the Supabase SQL Editor.
3. In a private terminal, run node scripts/hash-password.js twice and enter each password when prompted (input is hidden). Put the generated hashes into ADMIN_PASSWORD_HASH and CASHIER_PASSWORD_HASH in Vercel. The administrator uses the previously selected admin password; set the cashier password according to the cashier account you want to preserve.
4. Set ADMIN_USERNAME=admin, CASHIER_USERNAME=cashier, and generate SESSION_SECRET with Node.js using: node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))". Keep these values in Vercel Environment Variables, never in app.js or a committed .env.
5. Deploy the project to Vercel. After deployment, sign in once. The app will merge existing browser bookings and employees with server data by record ID, then sync the combined data to Supabase.

The API uses a revision check to reject stale concurrent writes. Keep a backup of browser LocalStorage before the first production login.
