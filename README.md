# OptraFlow CLI

Run [OptraFlow](https://optraflow.com) test suites and request chains from your terminal and CI/CD pipelines, and fail the build when tests fail.

```bash
npm install -g @optraflow/cli
optraflow login
optraflow run suite <testSuiteId>
```

Requires Node.js 22 or newer.

## Getting an API key

1. Sign in at [optraflow.com](https://optraflow.com) and open your workspace's **CI/CD** settings.
2. Create an API key and copy it (it is shown only once).
3. Copy your **Workspace ID**.

API keys belong to one workspace and expire after 90 days.

## Use it on your machine

```bash
optraflow login                 # prompts for the API key (hidden) and workspace ID
optraflow whoami                # confirm which workspace and key you're using
optraflow run suite <testSuiteId>
optraflow run chain <requestChainId>
```

`login` checks the key with OptraFlow before saving it. The key is stored in your OS keychain (macOS Keychain, Windows Credential Manager, Linux Secret Service). If no keychain is available, it is stored in a file only your user can read.

## Use it in CI/CD

You don't need `login` in CI. Store the key in your CI tool's secret store and set two environment variables:

| Variable | Value |
|---|---|
| `OPTRAFLOW_API_KEY` | Your API key (keep it secret) |
| `OPTRAFLOW_WORKSPACE_ID` | Your workspace ID |

```yaml
# GitHub Actions
- name: Run OptraFlow tests
  env:
    OPTRAFLOW_API_KEY: ${{ secrets.OPTRAFLOW_API_KEY }}
    OPTRAFLOW_WORKSPACE_ID: ${{ secrets.OPTRAFLOW_WORKSPACE_ID }}
  run: npx --yes @optraflow/cli@0 run suite YOUR_TEST_SUITE_ID
```

More examples for GitLab CI, Jenkins and Azure DevOps are in [`examples/`](examples/).

## Commands

| Command | What it does |
|---|---|
| `optraflow login` | Save an API key for a profile (verified first) |
| `optraflow logout` | Remove the saved key from this machine |
| `optraflow whoami` | Show the workspace, key, scopes and expiry in use |
| `optraflow run suite <id>` | Start a test suite and wait for the result |
| `optraflow run chain <id>` | Start a request chain and wait for the result |
| `optraflow status suite <executionId>` | Get a test suite execution's status |
| `optraflow status chain <executionId>` | Get a request chain execution's status |
| `optraflow config show` | Show the active profile and saved profiles |
| `optraflow config use <profile>` | Set the default profile |

### Options for `run` and `status`

| Option | Default | Description |
|---|---|---|
| `--timeout <duration>` | `15m` | Maximum time to wait (`30s`, `15m`, `1h`) |
| `--interval <duration>` | `5s` | Time between status checks (min `1s`) |
| `--no-wait` | | `run` only: queue the run, print the execution ID and exit |
| `--wait` | | `status` only: keep checking until the run finishes |
| `--allow-empty` | | Pass when no tests were executed |
| `-o, --output json` | `text` | Machine-readable output on stdout |

### Global options

| Option | Description |
|---|---|
| `-p, --profile <name>` | `prod` (default), `dev`, or a custom profile |
| `-q, --quiet` | Only print results and errors |
| `--verbose` | Print debug details (secrets are always redacted) |

Progress messages go to **stderr** and results go to **stdout**, so you can pipe the output:

```bash
optraflow run suite <id> -o json | jq '.totals'
EXECUTION_ID=$(optraflow run suite <id> --no-wait)
```

## Exit codes

| Code | Meaning |
|---|---|
| `0` | Run completed and every test passed |
| `1` | Tests failed, no tests ran, or the run ended as failed/cancelled |
| `2` | Invalid command, option or ID |
| `3` | Authentication problem (missing, invalid or expired key, wrong workspace) |
| `4` | Timed out waiting (the run continues on OptraFlow) |
| `5` | Network or server error |
| `130` | Interrupted with Ctrl+C (the run continues on OptraFlow) |

## Profiles and environment variables

| Variable | Description |
|---|---|
| `OPTRAFLOW_API_KEY` | API key; overrides any saved key |
| `OPTRAFLOW_WORKSPACE_ID` | Workspace ID |
| `OPTRAFLOW_PROFILE` | Profile to use (`prod`, `dev`, …) |
| `OPTRAFLOW_BASE_URL` | Override the API host (HTTPS only, except localhost) |
| `OPTRAFLOW_CONFIG_DIR` | Override where settings are stored |
| `OPTRAFLOW_NO_KEYCHAIN=1` | Never use the OS keychain |
| `NO_COLOR=1` | Disable colours |

Built-in profiles: `prod` → `https://api.optraflow.com`, `dev` → `https://apibackenddev.onrender.com`.

## Security

- The API key is never accepted as a command-line argument (arguments show up in shell history and process lists).
- Keys are stored in the OS keychain, or a `0600` file as a fallback; they are masked in all output, including `--verbose`.
- Only HTTPS is allowed (plain HTTP only for `localhost`), and redirects are never followed, so the key can't be sent to another host.
- IDs are validated before they reach a URL.
- No telemetry.

Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## Development

```bash
npm ci
npm run check      # typecheck + lint + tests
npm run build      # → dist/index.js
node dist/index.js --help
```

## License

MIT
