// SPDX-License-Identifier: Apache-2.0
// Shared positive and near-miss cases for rules.test.ts and privacy.test.ts. All key-shaped text is generated.
import { breakLuhn, gen, group, makeCard, rs } from "./generate";

export interface PositiveCase {
  rule: string;
  name: string;
  text: string;
  /** What must never come back out of the filter. */
  secret: string;
  type?: "text" | "markdown";
}

export interface NegativeCase {
  name: string;
  text: string;
}

export const POSITIVES: PositiveCase[] = [];

function add(rule: string, name: string, text: string, secret: string, type?: "text" | "markdown"): void {
  POSITIVES.push({ rule, name, text, secret, type });
}

// private-key-pem
{
  const rsa = gen("PEM_RSA_KEY", 1);
  add("private-key-pem", "RSA block alone", rsa.text, rsa.secret);
  add("private-key-pem", "RSA block inside an email", `Hi, here is the key you asked for:\n\n${rsa.text}\n\nPlease delete this mail.`, rsa.secret);
  add("private-key-pem", "RSA block with CRLF and indentation", rsa.text.split("\n").map((l) => `    ${l}`).join("\r\n"), rsa.secret);
  const pkcs8 = gen("PEM_PKCS8_KEY", 1);
  add("private-key-pem", "PKCS#8 block", pkcs8.text, pkcs8.secret);
  const ec = gen("PEM_EC_KEY", 1);
  add("private-key-pem", "EC block in markdown", "```\n" + ec.text + "\n```", ec.secret, "markdown");
  const enc = gen("PEM_ENCRYPTED_KEY", 1);
  add("private-key-pem", "encrypted PKCS#8 block", enc.text, enc.secret);
  const head = gen("PEM_HEADER_ONLY", 0);
  add("private-key-pem", "header line only (a truncated copy)", head.text, "");
}
// openssh-private-key
{
  const k = gen("OPENSSH_KEY", 1);
  add("openssh-private-key", "OpenSSH block", k.text, k.secret);
  add("openssh-private-key", "OpenSSH block in a chat message", `ssh key for the build box:\n${k.text}`, k.secret);
}
// pgp-private-key
{
  const k = gen("PGP_KEY", 1);
  add("pgp-private-key", "PGP private block", k.text, k.secret);
  add("pgp-private-key", "PGP private block after a comment", `# exported with gpg --export-secret-keys\n${k.text}`, k.secret);
}
// aws-access-key
{
  const a = gen("AWS_ACCESS_KEY", 1);
  add("aws-access-key", "AKIA key alone", a.text, a.text);
  add("aws-access-key", "AKIA key in a credentials file", `[default]\naws_access_key_id = ${a.text}\nregion = us-east-1`, a.text);
  const s = gen("AWS_SESSION_KEY", 1);
  add("aws-access-key", "ASIA temporary key in an export", `export AWS_ACCESS_KEY_ID=${s.text}`, s.text);
}
// github-token
{
  const p = gen("GITHUB_TOKEN", 1);
  add("github-token", "ghp_ token alone", p.text, p.text);
  add("github-token", "ghp_ token in a curl command", `curl -H "Authorization: token ${p.text}" https://api.example.test/user`, p.text);
  const o = gen("GITHUB_OAUTH_TOKEN", 1);
  add("github-token", "gho_ token", o.text, o.text);
  const s = gen("GITHUB_SERVER_TOKEN", 1);
  add("github-token", "ghs_ token in a log line", `2026-12-13T03:04:05Z auth ok token=${s.text} scope=repo`, s.text);
  const f = gen("GITHUB_PAT", 1);
  add("github-token", "github_pat_ fine-grained token", f.text, f.text.slice("github_pat_".length));
  add("github-token", "known token wins over credential-pair (api_key=)", `api_key=${p.text}`, p.text);
}
// anthropic-key
{
  const a = gen("ANTHROPIC_KEY", 1);
  add("anthropic-key", "sk-ant- key alone", a.text, a.text);
  add("anthropic-key", "sk-ant- key in an .env line (wins over credential-pair and openai-key)", `ANTHROPIC_API_KEY=${a.text}`, a.text);
}
// openai-key
{
  const a = gen("OPENAI_KEY", 1);
  add("openai-key", "sk- key alone", a.text, a.text);
  add("openai-key", "sk- key in a sentence", `Use ${a.text} for the staging run, then rotate it.`, a.text);
  const p = gen("OPENAI_PROJECT_KEY", 1);
  add("openai-key", "sk-proj- key", p.text, p.text);
}
// slack-token
{
  const b = gen("SLACK_TOKEN", 1);
  add("slack-token", "xoxb- bot token", b.text, b.text);
  const u = gen("SLACK_USER_TOKEN", 1);
  add("slack-token", "xoxp- user token in JSON", `{"slack": "${u.text}"}`, u.text);
}
// stripe-live-key
{
  const s = gen("STRIPE_KEY", 1);
  add("stripe-live-key", "sk_live_ key", s.text, s.text);
  const r = gen("STRIPE_RESTRICTED_KEY", 1);
  add("stripe-live-key", "rk_live_ restricted key in code", `const stripe = new Stripe("${r.text}");`, r.text);
}
// google-api-key
{
  const g = gen("GOOGLE_KEY", 1);
  add("google-api-key", "AIza key alone", g.text, g.text);
  add("google-api-key", "AIza key in a URL", `https://maps.example.test/api?key=${g.text}&q=demo`, g.text);
}
// tailscale-key
{
  const t = gen("TAILSCALE_KEY", 1);
  add("tailscale-key", "tskey-auth- key alone", t.text, t.text);
  add("tailscale-key", "tskey-auth- key in a command", `tailscale up --authkey=${t.text}`, t.text);
}
// headscale-preauth-key
{
  const h = gen("HEADSCALE_KEY", 1);
  add("headscale-preauth-key", "--authkey with 48 hex", `tailscale up --login-server=https://hs.example.test --authkey ${h.text}`, h.text);
  const h2 = gen("HEADSCALE_KEY", 2);
  add("headscale-preauth-key", "--auth-key= form", `tailscale up --auth-key=${h2.text}`, h2.text);
  const h3 = gen("HEADSCALE_KEY", 3);
  const h4 = gen("HEADSCALE_KEY", 4);
  add("headscale-preauth-key", "preauth-key: with a space and single quotes (YAML)", `preauth-key: '${h4.text}'`, h4.text);
  const h5 = gen("HEADSCALE_KEY", 5);
  add("headscale-preauth-key", "authkey = with spaces around the equals sign", `authkey = ${h5.text}`, h5.text);
  add("headscale-preauth-key", "HEADSCALE_PREAUTHKEY variable, quoted", `HEADSCALE_PREAUTHKEY="${h3.text}"`, h3.text);
}
// jwt
{
  const j = gen("JWT", 1);
  add("jwt", "JWT alone", j.text, j.text);
  add("jwt", "JWT in an Authorization header", `Authorization: Bearer ${j.text}`, j.text);
}
// credential-pair
{
  const v = gen("CRED_VALUE", 1);
  add("credential-pair", "password= in an env file", `DB_PASSWORD=${v.text}`, v.text);
  const v2 = gen("CRED_VALUE", 2);
  add("credential-pair", "JSON password with quotes", `{"user": "demo", "password": "${v2.text}"}`, v2.text);
  const v3 = gen("CRED_VALUE", 3);
  add("credential-pair", "YAML pwd: with single quotes", `db:\n  pwd: '${v3.text}'`, v3.text);
  const v4 = gen("CRED_VALUE", 4);
  add("credential-pair", "client_secret with spaces around =", `client_secret = ${v4.text}`, v4.text);
  const v5 = gen("CRED_VALUE", 5);
  add("credential-pair", "capitalised Password: in prose", `Login is demo, Password: ${v5.text} (change it).`, v5.text);
  const v6 = gen("CRED_VALUE", 6);
  add("credential-pair", "api_key=", `curl "https://api.example.test/v1/items?api_key=${v6.text}"`, v6.text);
  const v7 = gen("CRED_VALUE", 7);
  add("credential-pair", "access_token:", `access_token: ${v7.text}`, v7.text);
  const v8 = gen("CRED_VALUE", 8);
  add("credential-pair", "password in a JDBC query", `jdbc:example://db.example.test/app?user=demo&password=${v8.text}`, v8.text);
}
// connection-string-password
{
  const p = gen("CONN_PASSWORD", 1);
  add("connection-string-password", "postgres URL", `postgres://app_user:${p.text}@db.example.test:5432/appdb`, p.text);
  const p2 = gen("CONN_PASSWORD", 2);
  add("connection-string-password", "mongodb+srv URL in code", `const uri = "mongodb+srv://svc:${p2.text}@cluster0.example.test/app?retryWrites=true";`, p2.text);
  const p3 = gen("CONN_PASSWORD", 3);
  add("connection-string-password", "redis URL with empty user", `REDIS_URL=redis://:${p3.text}@cache.example.test:6379/0`, p3.text);
  const p4 = gen("CONN_PASSWORD", 4);
  add("connection-string-password", "https basic auth in the URL", `git clone https://deploy:${p4.text}@git.example.test/team/repo.git`, p4.text);
}
// payment-card
{
  const v = gen("CARD_VISA", 1);
  add("payment-card", "16 digits, no separators", `Card ${v.text} exp 12/29`, v.secret);
  const s = gen("CARD_VISA_SPACED", 1);
  add("payment-card", "16 digits in groups of four", `Card: ${s.text}`, s.secret);
  const d = gen("CARD_VISA_DASHED", 1);
  add("payment-card", "16 digits with dashes", d.text, d.secret);
  const m = gen("CARD_MASTERCARD", 1);
  add("payment-card", "Mastercard-style number", `pay with ${m.text} today`, m.secret);
  const a = gen("CARD_AMEX", 1);
  add("payment-card", "15-digit Amex-style number (4-6-5)", `amex ${a.text}`, a.secret);
}
// us-ssn
{
  const s = gen("SSN", 1);
  add("us-ssn", "SSN alone", s.text, s.text);
  const s2 = gen("SSN", 2);
  add("us-ssn", "SSN in a sentence", `Her SSN is ${s2.text}.`, s2.text);
}
// high-entropy-token
{
  const t = gen("TOKEN_32", 1);
  add("high-entropy-token", "32-char mixed token in a sentence", `The deploy secret is ${t.text} please rotate`, t.text);
  const t2 = gen("TOKEN_24", 1);
  add("high-entropy-token", "24-char token in quotes", `"${t2.text}"`, t2.text);
  const t3 = gen("AWS_SECRET", 1);
  add("high-entropy-token", "40-char base64 (AWS secret shape) with + and /", t3.text, t3.text);
  const t4 = gen("TOKEN_43_URLSAFE", 1);
  add("high-entropy-token", "43-char URL-safe token after Bearer", `Authorization: Bearer ${t4.text}`, t4.text);
  const t5 = gen("TOKEN_64", 1);
  add("high-entropy-token", "64-char token alone", t5.text, t5.text);
  add("high-entropy-token", "exactly 20 characters", rs(77, 20), rs(77, 20));
}

/** Near misses: every one must come back clean. */
export function buildNegatives(): NegativeCase[] {
  const list: NegativeCase[] = [];
  const n = (name: string, text: string): void => {
    list.push({ name, text });
  };
  // OpenAI / Anthropic prefixes in ordinary prose
  n("sk- in ordinary prose", "Skiing tips: the sk-8 slope is steep, sk-learn is a Python library, a task-list helps, and ask-me-anything runs weekly.");
  n("sk-ant- prefix mentioned in prose", "Anthropic keys start with sk-ant- followed by a long random string; never paste one in chat.");
  n("sk- inside a longer word", "See the risk-assessmentofallcomponents document for details.");
  // payment cards
  const failing = breakLuhn(makeCard("4", 16, 1));
  n("16-digit number failing Luhn", `Reference ${failing} for the order`);
  n("16-digit number failing Luhn, grouped", `Reference ${group(failing, [4, 4, 4, 4], " ")}`);
  n("15-digit number failing Luhn", `ID ${breakLuhn(makeCard("37", 15, 3))}`);
  n("phone numbers", "Call +1 555 010 1234 or 555-010-1234 before 5pm.");
  n("order number and date", "Order 2026-12-13-0042-A shipped on 2026-12-13 10:20:30.");
  n("12-digit number (under the card length)", "Account 123456789012 is closed.");
  // credential pairs
  n("password= with no value", "username=demo\npassword=\nhost=example.test\n");
  n("password: with nothing after it", "Settings\npassword: \n\nnext line");
  n("password= with an environment placeholder", "password=${DB_PASSWORD}");
  n("password: with an angle-bracket placeholder", "password: <your-password>");
  n("JSON password with a placeholder", '{"password": "<your-password>"}');
  n("template token", "token = {{TOKEN}}");
  n("percent placeholder", "secret=%SECRET%");
  n("already-masked value", "password: ********");
  n("value shorter than six characters", "password=abc\nsecret: yes\n");
  n("token_count and max_tokens are not credentials", "token_count: 42\nmax_tokens=4096\ntokens: 5\n");
  n("the word password in prose", "Your password must contain at least twelve characters and a symbol.");
  // URLs
  n("https URL with a path", "https://example.test/docs/getting-started?lang=en");
  n("URL with a user but no password", "https://user@example.test/team/repo.git");
  n("postgres URL without a password", "postgres://user@db.example.test:5432/appdb");
  n("URL with a port and no userinfo", "redis://cache.example.test:6379/0");
  n("IPv6 URL", "http://[::1]:8080/health");
  n("ssh URL with the git user", "ssh://git@example.test:22/team/repo.git");
  n("URL with a placeholder password", "postgres://user:${DB_PASSWORD}@db.example.test/appdb");
  // identifiers and hashes
  n("lowercase UUID", "id: 3f2b8c1e-9d4a-4e7b-8a55-1c2d3e4f5a6b");
  n("uppercase UUID", "ID 3F2B8C1E-9D4A-4E7B-8A55-1C2D3E4F5A6B");
  n("git commit sha in a sentence", "Fixed in commit 9fceb02d0ae598e95dc970b74767f19372d61af8 on main.");
  n("sha256 hex digest", "sha256: 3b4a1f0c9d8e7a6b5c4d3e2f1a0b9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3a2b");
  n("short git sha", "reverted abc1234 yesterday");
  n("long English words", "internationalization and Pneumonoultramicroscopicsilicovolcanoconiosis are long words.");
  n("camelCase identifier", "call getUserAccountPreferencesHandlerFactory before render");
  n("long snake_case identifier", "def very_long_function_name_with_many_parts_and_more(): pass");
  n("low-entropy repeating mixed token", "Abc123Abc123Abc123Abc123Abc123");
  n("19-character mixed token (under the 20-character floor)", `ref ${rs(55, 19)} done`);
  n("long uppercase constant", "MAX_RETRY_COUNT_FOR_DEPLOYMENT_PIPELINE_2026");
  // paths and headers
  n("POSIX path", "/home/user/project-files/2026/q4/report-final.pdf");
  n("Windows path", "C:\\Users\\Public\\Documents\\Notes 2026\\report.docx");
  n("config path", "~/.config/netting/agent.json");
  n("base64 data-URL header only", 'src="data:image/png;base64,"');
  n("data-URL header in prose", "The src begins with data:image/jpeg;base64, followed by the payload.");
  // SSN near misses
  n("SSN with area 000", "000-12-3456");
  n("SSN with area 666", "666-12-3456");
  n("SSN with area 9xx", "900-12-3456");
  n("SSN with group 00", "123-00-4567");
  n("SSN with serial 0000", "123-45-0000");
  n("3-3-4 phone number", "555-123-4567");
  n("SSN shape inside a longer digit run", "1234-56-7890");
  n("ISO date", "2026-12-13");
  n("nine digits without dashes", "123456789");
  n("version numbers", "Version 10.0.19045.5247 build 2026.12.13");
  // known-token prefixes mentioned without a key
  n("AWS prefixes in prose", "AKIA prefixes mark long-term AWS access key ids; ASIA marks temporary ones, and ASIAN markets differ.");
  n("AKIA followed by too many characters", `id ${"AK" + "IA" + "ABCDEFGH23456789X"}`);
  n("short AKIA string", `${"AK" + "IA"}SHORT123`);
  n("GitHub prefixes in prose", "Personal access tokens start with ghp_ and fine-grained ones with github_pat_.");
  n("short ghp_ string", `${"gh" + "p_"}A1b2C3d4`);
  n("Slack prefixes in prose", "xoxo, see you soon! Slack tokens start with xoxb- or xoxp-.");
  n("Stripe prefixes in prose", "Use sk_live and rk_live keys only on the server; sk_live_ alone is a prefix.");
  n("Google key prefix in prose", "Google API keys start with AIzaSy and are 39 characters long.");
  n("Tailscale prefix in prose", "Tailscale auth keys start with tskey-auth- and expire after 90 days.");
  n("48 hex without a key context", "Checksum 0123456789abcdef0123456789abcdef0123456789abcdef is not a key.");
  n("--authkey with an environment variable", "tailscale up --authkey $TS_AUTHKEY");
  n("JWT prefix in prose", "Tokens that start with eyJ are base64 JSON; there are three parts.");
  n("two-part short eyJ string", "eyJhbGci.eyJzdWIi");
  // key blocks: public, certificates, prose
  const dashes = "-".repeat(5);
  n("public key block", `${dashes}${"BEG" + "IN"} PUBLIC KEY${dashes}\n(omitted)\n${dashes}${"E" + "ND"} PUBLIC KEY${dashes}`);
  n("certificate block", `${dashes}${"BEG" + "IN"} CERTIFICATE${dashes}\n(omitted)\n${dashes}${"E" + "ND"} CERTIFICATE${dashes}`);
  n("PGP public block", `${dashes}${"BEG" + "IN"} PGP PUBLIC KEY BLOCK${dashes}\nVersion: 1\n\n${dashes}${"E" + "ND"} PGP PUBLIC KEY BLOCK${dashes}`);
  n("private key mentioned in prose", "Never share your RSA private key or paste a PRIVATE KEY block into chat.");
  n("ssh-keygen command", "ssh-keygen -t ed25519 -f ~/.ssh/id_demo -C demo");
  return list;
}
