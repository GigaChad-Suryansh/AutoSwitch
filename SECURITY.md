# Security

autoswitch acts on your GitHub account, so please report problems privately using GitHub's "Report a vulnerability" button on the repo's Security tab, rather than in a public issue.

- The GitHub token is kept in an HttpOnly, SameSite=Lax cookie (Secure in production). All GitHub calls go through `/api/*`.
- The cookie lasts 7 days and isn't extended by use. Signing out deletes it and revokes OAuth tokens on GitHub (`DELETE /applications/{client_id}/token`). Personal access tokens can only be deleted by their owner; the app says so on sign-out.
- CSRF: `src/middleware.ts` refuses any API request that changes data unless it comes from this site *and* carries the `x-autoswitch: 1` header, which other sites can't send without a CORS preflight the API never answers.
- Every write first checks that the account can push to the repo and that it isn't archived (`requireWrite`).
- Server errors are logged through `logError`, which strips token shapes, `Bearer …` values and OAuth codes.
- API responses are `Cache-Control: no-store`. Repo names and file paths are validated (`src/lib/security.ts`).
- Pages can't be framed.
- Run `npm audit` before each deployment, and keep Next.js up to date.

What users should know is on the app's `/privacy` page.
