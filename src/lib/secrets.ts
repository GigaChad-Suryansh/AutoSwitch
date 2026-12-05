// Catches the most common kinds of keys before they land in a repo. It can't catch everything.

const KNOWN: [string, RegExp][] = [
  ["a GitHub token", /\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})\b/],
  ["an AWS access key", /\bAKIA[0-9A-Z]{16}\b/],
  ["a Google API key", /\bAIza[0-9A-Za-z_-]{35}/],
  ["an AI provider API key", /\b(sk-(ant-|proj-|or-v1-)?[A-Za-z0-9_-]{32,}|gsk_[A-Za-z0-9]{40,}|xai-[A-Za-z0-9]{40,})/],
  ["a Stripe secret key", /\b[sr]k_live_[A-Za-z0-9]{20,}/],
  ["a Slack token", /\bxox[abprs]-[A-Za-z0-9-]{20,}/],
  ["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["a database address with a password", /\b(postgres(ql)?|mysql|mongodb(\+srv)?|redis):\/\/[^\s:@/]+:[^\s:@/<>${}]{6,}@/],
];

const ASSIGNED = /(api[_-]?key|secret|passw(or)?d|access[_-]?token|auth[_-]?token)["']?\s*[:=]\s*["']([^"'\s]{12,})["']/i;
const PLACEHOLDER = /your|example|sample|dummy|change.?me|placeholder|xxxx|\*\*\*\*|<|\$\{|process\.env/i;

/** What looks like a secret, with the line it's on. The secret itself is never repeated. */
export function findSecrets(text: string): { kind: string; line: number }[] {
  const found: { kind: string; line: number }[] = [];
  text.split("\n").forEach((l, i) => {
    const known = KNOWN.find(([, r]) => r.test(l));
    if (known) return found.push({ kind: known[0], line: i + 1 });
    const value = l.match(ASSIGNED)?.[3];
    if (value && !PLACEHOLDER.test(value) && /\d/.test(value) && /[A-Za-z]/.test(value)) {
      found.push({ kind: "a hard-coded password or key", line: i + 1 });
    }
  });
  return found;
}

export const secretWarning = (s: { kind: string; line: number }) =>
  `Line ${s.line} looks like ${s.kind}. Remove it before committing; if it's real and was ever shared, replace it.`;
