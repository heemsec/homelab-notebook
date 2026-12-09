// Minimal Sentry bundle for Homelab Notebook: only what the opt-in crash reporter needs.
// No replay, tracing, feedback, breadcrumbs or session integrations are included.
import { init, close, captureException, globalHandlersIntegration } from '@sentry/browser';
window.HomelabSentrySDK = { init, close, captureException, globalHandlersIntegration };
