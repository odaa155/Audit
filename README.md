# audit — غرفة عمليات الحسابات الإعلانية
Deploy: Coolify → Dockerfile, port 3000, domain https://audit.mahmoudbedier.com
Persistent storage: /data
Env:
- Users are managed inside the app (first visit creates the admin).
- Platform connections (optional per platform): META_APP_ID, META_APP_SECRET, TIKTOK_APP_ID, TIKTOK_APP_SECRET, SNAP_CLIENT_ID, SNAP_CLIENT_SECRET
- OAuth redirect URLs: https://audit.mahmoudbedier.com/api/oauth/{meta|tiktok|snapchat}/callback
- Salla (actual store sales → "إجمالي المتجر"): create a Private App on portal.salla.partners (scopes: orders read, store read), enter Client ID/Secret in ربط المنصات.
  - Custom Mode: OAuth Redirect URL https://audit.mahmoudbedier.com/api/oauth/salla/callback, then "ربط متجر سلة" once per store.
  - Easy Mode (optional): Webhook URL https://audit.mahmoudbedier.com/api/salla/webhook + Webhook Secret.
  - Each client is then linked to its store from الحسابات والعملاء; orders sync every 3 hours with the ad platforms (canceled / returned / payment-pending orders are excluded).
- SESSION_SECRET = long random string
- Auto-deploy: GitHub webhook → Coolify on every push to main.
