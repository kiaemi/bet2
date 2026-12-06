# Aviator Dashboard on Vercel

This repository contains the Next.js dashboard, its API routes, and the shared PostgreSQL schema. The Playwright worker runs on the VPS. The two processes communicate through PostgreSQL.

1. Push this directory to a new GitHub repository and import it into Vercel as a Next.js project. Use the repository root and Node.js 24.
2. Connect a PostgreSQL integration such as Neon from Vercel Marketplace.
3. Set these **Production** environment variables on the Vercel project.

   | Variable | Value |
   | --- | --- |
   | `DATABASE_URL` | The provider’s PostgreSQL URL. Use the pooled URL if the provider offers one for serverless apps. |
   | `DASHBOARD_PASSWORD` | A strong dashboard password. The username is `aviator`. This enables the reconnect button. |

4. If you want to keep existing VPS round history, follow the worker repository’s migration instructions before initializing the new database. Apply `database/schema.sql` in the provider’s SQL console or use the worker repository’s `npm run db:setup`. The worker’s `DATABASE_URL` must point at the same database.
5. Redeploy if you added variables after the initial deployment. The dashboard should show the worker’s heartbeat and stored rounds.

**Reconnect browser** queues a refresh in PostgreSQL. The VPS worker picks it up and reopens the game in the saved browser session. The status shows when the VPS last checked in and when it last refreshed. BetForward signup, sign-in, and feed configuration remain in the private VPS browser and worker files.
