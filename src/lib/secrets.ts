// Catches the most common kinds of keys before they land in a repo. It can't catch everything.
// Three layers: known key formats, private keys (with or without their header line), and
// random-looking strings in places keys usually go (measured by entropy, not just a pattern).

const KNOWN: [string, RegExp][] = [
  ["a GitHub token", /\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})\b/],
  ["an AWS access key", /\b(AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["a Google API key", /\bAIza[0-9A-Za-z_-]{35}/],
  ["an AI provider API key", /\b(sk-(ant-|proj-|or-v1-)?[A-Za-z0-9_-]{32,}|gsk_[A-Za-z0-9]{40,}|xai-[A-Za-z0-9]{40,}|hf_[A-Za-z0-9]{30,})/],
  ["a Stripe secret key", /\b[sr]k_live_[A-Za-z0-9]{20,}/],
  ["a Slack token", /\bxox[abprs]-[A-Za-z0-9-]{20,}/],
  ["an npm token", /\bnpm_[A-Za-z0-9]{36}\b/],
  ["a SendGrid key", /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/],
  ["a private key", /-----BEGIN ((RSA|DSA|EC|OPENSSH|ENCRYPTED|PGP) )?PRIVATE KEY( BLOCK)?-----|PuTTY-User-Key-File-\d/],
  ["a signed token (JWT)", /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{20,}/],
  ["a database address with a password", /\b(postgres(ql)?|mysql|mongodb(\+srv)?|redis|amqps?):\/\/[^\s:@/]+:[^\s:@/<>${}]{6,}@/],
];

const KEYISH = /(api[_-]?key|secret|passw(or)?d|pwd|access[_-]?token|auth[_-]?token|bearer|private[_-]?key|client[_-]?secret|credentials?|token)/i;
const ASSIGNED = /(api[_-]?key|secret|passw(or)?d|access[_-]?token|auth[_-]?token)["']?\s*[:=]\s*["']([^"'\s]{12,})["']/i;
const PLACEHOLDER = /your|example|sample|dummy|change.?me|placeholder|xxxx|\*\*\*\*|<|\$\{|process\.env|redacted/i;

/** Obviously made up: only used for the random-looking check, where a real key would never read like this. */
const MADE_UP = /fake|dummy|test|1234|abcd/i;

/** Things that look random but are public: content hashes, data URIs, UUIDs, git commit ids. */
const PUBLIC = /^(sha(1|256|384|512)-|data:)|^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$|^[0-9a-f]{40}$|^[0-9a-f]{64}$/i;

/** Bits of randomness per character. Random base64 scores about 5-6, English words and code about 3-4. */
export function entropy(s: string): number {
  const counts = new Map<string, number>();
  for (const ch of s) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let h = 0;
  for (const n of counts.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

const classes = (s: string) => [/[a-z]/, /[A-Z]/, /[0-9]/].filter((r) => r.test(s)).length;

/**
 * A quoted or assigned value that looks machine-generated.
 * Next to a key-ish name, 20+ characters is enough; anywhere else it has to be long and very random.
 */
function randomLooking(line: string): boolean {
  const keyish = KEYISH.test(line);
  for (const m of line.matchAll(/(?:["'`=:]|\bBearer)\s*["'`]?([A-Za-z0-9+/_\-.=]{20,})["'`]?/gi)) {
    const v = m[1].replace(/=+$/, "");
    if (PUBLIC.test(v) || PLACEHOLDER.test(v) || MADE_UP.test(v) || /^[a-z_.-]+$/i.test(v) || (v.includes("/") && /\.[a-z]{2,4}$/i.test(v))) continue;
    const e = entropy(v);
    if (keyish && v.length >= 20 && classes(v) >= 2 && e >= 3.5) return true;
    if (v.length >= 32 && classes(v) === 3 && e >= 4.3) return true;
  }
  return false;
}

/** Base64 lines the length of a PEM body. Four in a row is a private key even if the BEGIN line was left out. */
const PEM_LINE = /^\s*[A-Za-z0-9+/]{60,76}={0,2}\s*$/;

/** What looks like a secret, with the line it's on. The secret itself is never repeated. */
export function findSecrets(text: string): { kind: string; line: number }[] {
  const found: { kind: string; line: number }[] = [];
  const lines = text.split("\n");
  let run = 0;
  let inCert = false;
  lines.forEach((l, i) => {
    if (/-----BEGIN (CERTIFICATE|PUBLIC KEY)/.test(l)) inCert = true;
    if (/-----END /.test(l)) inCert = false;
    run = PEM_LINE.test(l) && !inCert ? run + 1 : 0;
    if (run === 4 && !found.some((f) => f.kind === "a private key" && f.line >= i - 4)) {
      found.push({ kind: "a private key", line: i - 2 });
      return;
    }

    const known = KNOWN.find(([, r]) => r.test(l));
    if (known) return found.push({ kind: known[0], line: i + 1 });
    const value = l.match(ASSIGNED)?.[3];
    if (value && !PLACEHOLDER.test(value) && /\d/.test(value) && /[A-Za-z]/.test(value)) {
      return found.push({ kind: "a hard-coded password or key", line: i + 1 });
    }
    if (randomLooking(l)) found.push({ kind: "a random-looking key or token", line: i + 1 });
  });
  return found;
}

export const secretWarning = (s: { kind: string; line: number }) =>
  `Line ${s.line} looks like ${s.kind}. Remove it before committing; if it's real and was ever shared, replace it.`;
