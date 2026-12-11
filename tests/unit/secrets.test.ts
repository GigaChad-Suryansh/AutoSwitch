import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { entropy, findSecrets } from "@/lib/secrets";

// Built from pieces so these fake keys don't trip GitHub's own secret scanner.
const random = (n: number, seed = 7) => {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  let x = seed;
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) % 2 ** 31;
    s += abc[(x >>> 16) % abc.length];
  }
  return s;
};
const pemBody = Array.from({ length: 6 }, (_, i) => random(64, i + 1)).join("\n");
const kinds = (text: string) => findSecrets(text).map((f) => f.kind);

describe("entropy", () => {
  it("scores random strings far above words", () => {
    expect(entropy(random(40))).toBeGreaterThan(4.3);
    expect(entropy("helloworldhelloworldhello")).toBeLessThan(3.5);
  });
});

describe("private keys", () => {
  it.each(["RSA ", "EC ", "OPENSSH ", "ENCRYPTED ", ""])("finds a %sPRIVATE KEY header", (kind) => {
    expect(kinds(`-----BEGIN ${kind}PRIVATE KEY-----\n${pemBody}`)).toContain("a private key");
  });

  it("finds a PGP key block and a PuTTY key", () => {
    expect(kinds("-----BEGIN PGP PRIVATE KEY BLOCK-----")).toEqual(["a private key"]);
    expect(kinds("PuTTY-User-Key-File-3: ssh-ed25519")).toEqual(["a private key"]);
  });

  it("finds a key body pasted without its header, once", () => {
    const found = findSecrets(`const k = \`\n${pemBody}\n\``);
    expect(found).toEqual([{ kind: "a private key", line: 2 }]);
  });

  it("leaves certificates and public keys alone", () => {
    expect(findSecrets(`-----BEGIN CERTIFICATE-----\n${pemBody}\n-----END CERTIFICATE-----`)).toEqual([]);
    expect(findSecrets(`-----BEGIN PUBLIC KEY-----\n${pemBody}\n-----END PUBLIC KEY-----`)).toEqual([]);
  });
});

describe("random-looking values", () => {
  it("finds a key with no known prefix next to a key-ish name", () => {
    expect(kinds(`const client_secret = "${random(28)}";`)).toHaveLength(1);
    expect(kinds(`const sessionToken = ${JSON.stringify(random(28))}`)).toEqual(["a random-looking key or token"]);
    expect(kinds(`Authorization: "Bearer ${random(40)}"`)).toHaveLength(1);
    expect(kinds(`headers: { "x-token": '${random(24)}' }`)).toHaveLength(1);
  });

  it("finds a long random value even without a key-ish name", () => {
    expect(kinds(`const cfg = { value: "${random(48)}" }`)).toEqual(["a random-looking key or token"]);
  });

  it("finds JWTs and new key formats", () => {
    const jwt = `eyJ${random(20)}.eyJ${random(30)}.${random(40)}`;
    expect(kinds(`token: ${jwt}`)).toEqual(["a signed token (JWT)"]);
    expect(kinds(`//registry.npmjs.org/:_authToken=npm_${random(36)}`)).toEqual(["an npm token"]);
  });

  it.each([
    ['"integrity": "sha512-' + random(86) + '=="', "lockfile hashes"],
    ['const id = "3f2b8c1e-9d4a-4b7e-8f21-0c6d5e4a3b2c";', "UUIDs"],
    ['ref: "a94a8fe5ccb19ba61c4c0873d391e987982fbbd3"', "commit ids"],
    ['src="data:image/png;base64,' + random(60) + '"', "data URIs"],
    ['import x from "./components/SomethingVeryLongNamed.tsx"', "file paths"],
    ['const tokenKey = "autoswitch_session_token_name";', "readable names"],
    ['apiKey: "YOUR_API_KEY_GOES_HERE_1234"', "placeholders"],
  ])("ignores %s (%s)", (line) => {
    expect(findSecrets(line)).toEqual([]);
  });
});

describe("false positives on real code", () => {
  // The app's own source has plenty of long names, hashes and test data; none of it is a secret.
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|tsx|mjs|json|md|css)$/.test(name) && !p.includes("secrets")) files.push(p);
    }
  };
  walk("src");
  walk("tests/e2e");
  files.push("package.json", "README.md");

  it.each(files)("%s has no findings", (file) => {
    expect(findSecrets(readFileSync(file, "utf8"))).toEqual([]);
  });

  it("stays quiet on package-lock.json", () => {
    expect(findSecrets(readFileSync("package-lock.json", "utf8"))).toEqual([]);
  });
});
