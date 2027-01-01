# Web Security Scanner (`:scan`)

Run asynchronous passive or active security audits on web targets directly from the Neovim command line (`:`).

## Syntax

```text
:scan <url> [--full] [--forms] [--delay <ms>] [--timeout <secs>] [--note "<text>"]
```

## Flags

| Flag | Default | Purpose |
| :--- | :--- | :--- |
| `<url>` | Required | Target domain or URL (`https://` prepended if omitted) |
| `--full` | `false` | Active checks for exposed paths (`.env`, `.git/HEAD`, backups, admin panels) |
| `--forms` | `false` | Active HTML form probes (XSS, SQLi, open redirects — requires `--full`) |
| `--delay <ms>` | `200` | Throttle delay before each outbound HTTP request |
| `--timeout <secs>` | `10` | Per-request network timeout |
| `--note "<text>"` | None | Audit label saved with the report |

## Examples

```text
:scan example.com
:scan https://staging.myapp.dev --full --note "Pre-launch review"
:scan https://staging.myapp.dev --full --forms --delay 500 --timeout 15
```

## What It Checks

- **Passive (default)**: Security headers (`HSTS`, `CSP`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`), `Set-Cookie` flags (`Secure`, `HttpOnly`, `SameSite`), and TLS certificate validity/expiry.
- **Active (`--full` / `--forms`)**: Sensitive path disclosure and form input probes.
- **Scoring**: Graded `A+`/`A` (90–100%), `B` (80–89%), `C` (70–79%), `D` (60–69%), `F` (<60%).

## History & Export

Run `:scans` to browse saved local reports (navigate with `j`/`k`, open with `Enter`), or `:export` inside a report to save a Markdown summary. All reports stay local with zero telemetry.
