# Sources

## Data sources

None are built yet. Each gets an entry here, with terms, limits, documentation link and date checked, after its current official documentation has been read and before its adapter is written. The limits in the project instructions have not been checked yet.

## Platform

| Service | What was checked | Documentation | Checked |
|---|---|---|---|
| Workers Free | 10 ms CPU, 100,000 requests a day, 50 external subrequests, 5 cron triggers, 6 simultaneous connections | [Limits](https://developers.cloudflare.com/workers/platform/limits/) | 2026-12-30 |
| Static assets | Requests that run the Worker first count toward the daily limit, and get a 429 once it is used up | [Billing and limitations](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) | 2026-12-30 |
| D1 Free | 5 million rows read and 100,000 written a day, 500 MB per database. Stops with errors at the limit and does not bill | [Pricing](https://developers.cloudflare.com/d1/platform/pricing/), [Limits](https://developers.cloudflare.com/d1/platform/limits/) | 2026-12-30 |
| Access (Zero Trust Free) | Payment details required at sign-up, not charged | [Setup](https://developers.cloudflare.com/cloudflare-one/setup/) | 2026-12-30 |
| Access tokens | RS256, issuer, audience, `type`, `email`; keys rotate about every 6 weeks | [Validate JWTs](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/), [Application token](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/application-token/) | 2026-12-30 |
