require("dotenv").config();
const Sentry = require("@sentry/node");

let integrations = [];
try {
  const { nodeProfilingIntegration } = require("@sentry/profiling-node");
  integrations.push(nodeProfilingIntegration());
} catch (e) {
  console.warn("Sentry  profiling-node failed to load. Profiling will be disabled.");
}

if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    debug: process.env.NODE_ENV === "development",
    enabled: true,
    integrations,
    tracesSampleRate: 1.0,
    profilesSampleRate: 1.0,
  });
} else {
  console.warn("SENTRY_DSN is missing. Sentry is disabled.");
}