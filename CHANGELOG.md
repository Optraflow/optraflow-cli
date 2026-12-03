# Changelog

## 0.1.0

First release.

- `login`, `logout`, `whoami` with API keys stored in the OS keychain
- `run suite` / `run chain`: start a run, wait for it, exit 1 if any test fails
- `status suite` / `status chain` by execution ID, with optional `--wait`
- `prod` and `dev` profiles, plus custom profiles
- Text and JSON output; CI-friendly exit codes
