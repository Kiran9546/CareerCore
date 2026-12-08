// Imported first by every test file so these are set before app.js loads.
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-only-secret-not-used-anywhere-else";
process.env.DISABLE_CRON = "true";
// Point the ML client at a closed port: tests must behave the same whether
// or not a developer has the ML service running locally.
process.env.ML_SERVICE_URL = "http://127.0.0.1:9";

// Never let a test reach a real database, mail server or WhatsApp.
//
// These are BLANKED, not deleted: app.js runs dotenv.config() when it is
// imported, and dotenv fills in any key that is missing from process.env
// from server/.env, which would hand the tests the developer's real Gmail
// App Password or Atlas URI. dotenv never overwrites a key that exists, even
// an empty one. Tests that need a provider set their own values (pointing at
// local fakes) or replace the provider with a mock.
const NEVER_FROM_DOTENV = [
  "MONGO_URI",
  "SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_SECURE",
  "EMAIL_FROM_ADDRESS", "EMAIL_FROM_NAME", "EMAIL_REPLY_TO", "CONTACT_INBOX",
  "PUBLIC_APP_URL", "NOTIFY_WHATSAPP_ENABLED", "NOTIFY_EMAIL_REQUIRE_VERIFIED",
  "WHATSAPP_ACCESS_TOKEN", "WHATSAPP_API_BASE_URL", "WHATSAPP_API_VERSION", "WHATSAPP_APP_SECRET",
  "WHATSAPP_BUSINESS_ACCOUNT_ID", "WHATSAPP_OTP_TEMPLATE_LANGUAGE", "WHATSAPP_OTP_TEMPLATE_NAME",
  "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_TEMPLATE_LANGUAGE", "WHATSAPP_TEMPLATE_NAME",
  "WHATSAPP_TEMPLATE_URL_BUTTON", "WHATSAPP_TIMEOUT_MS", "WHATSAPP_WEBHOOK_VERIFY_TOKEN",
];
for (const k of NEVER_FROM_DOTENV) process.env[k] = "";
for (const k of Object.keys(process.env)) if (k.startsWith("WHATSAPP_")) process.env[k] = "";

// Sandbox delivery and no background worker: tests drive
// processDueDeliveries() themselves.
process.env.NOTIFICATION_DELIVERY_MODE = "sandbox";
process.env.DELIVERY_WORKER = "off";
