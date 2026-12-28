import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  auth: true,
  dataApi: true,
  buckets: { activities: { access: "private" } },
  functions: {
    api: {
      name: "Training API",
      source: "./functions/api.ts",
      env: {
        GARMIN_PERSONAL_API_KEY: { value: process.env.GARMIN_PERSONAL_API_KEY, required: true },
        SYNC_USER_ID: { value: process.env.SYNC_USER_ID, required: true },
        ALLOWED_ORIGINS: { value: process.env.ALLOWED_ORIGINS, required: true, type: "config" },
      },
    },
  },
  triggers: {
    // 04:15 and 19:15 UTC: after the night's sleep is uploaded, and after an afternoon ride.
    "garmin-sync": { type: "schedule", function: "api", cron: "15 4,19 * * *", functionPath: "/jobs/sync" },
  },
});
