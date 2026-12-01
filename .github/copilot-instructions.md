# EVENT FAMILY EXPERIENCE — project guidance

## Preserve the existing application
- Extend the existing Node.js/Express, SQLite and static HTML/CSS/JS application. Avoid a rewrite or heavy framework unless a roadmap task justifies it.
- Keep the premium black/silver identity and preserve existing V2 journeys: reservation, Stripe test-mode webhook, tickets/QR, newsletter double opt-in, administration, reconciliation, and multi-event engine.
- Keep production payments disabled. Never introduce live Stripe keys, real SMTP delivery, or public deployment without explicit authorization.

## Data and secrets
- Never commit `.env`, SQLite databases, customer exports, ticket PDFs, backups, logs, or real credentials. Use `.env.example` with placeholders only.
- Never reveal, rotate, or change credentials as part of routine development. Use Codespaces Secrets only when a specific sandbox integration test requires them.
- Tests must use isolated temporary databases and mocked/test-only payment or email transports. Do not send real emails or create real payments.

## Implementation and validation
- Keep price, capacity, payment confirmation, ticket issuance, QR verification, and idempotency decisions server-side.
- Require signed Stripe webhooks before marking an order paid or issuing tickets.
- Preserve consent boundaries and avoid logging unnecessary personal data.
- Run `npm run check` and `npm test` for code changes. Add focused regression tests for behavior changes.
- Treat legal/event facts as unconfirmed until supplied by the organizer. Never fabricate venue, terms, schedules, or brand biographies.
- Work in small, reviewable changes and explain remaining manual configuration or end-to-end checks.
