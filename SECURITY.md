# Security

autoswitch acts on your GitHub account, so please report problems privately using GitHub's "Report a vulnerability" button on the repo's Security tab, rather than in a public issue.

- The GitHub token is kept in an HttpOnly, SameSite=Lax cookie (Secure in production). All GitHub calls go through `/api/*`.
- `src/middleware.ts` refuses cross-site requests that change data; repo names and file paths are validated (`src/lib/security.ts`).
- Pages can't be framed.
- Run `npm audit` before each deployment, and keep Next.js up to date.

What users should know is on the app's `/privacy` page.
