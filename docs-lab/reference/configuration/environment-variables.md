# Environment variables

> Environment variables OpenSpec reads for machine-level behavior.

## OPENSPEC_TELEMETRY_USER

Sets the Codewalla telemetry identity for non-interactive environments. Use an email or username. Interactive `openspec init` and `openspec update` can prompt instead, and the identity is stored outside the project in OpenSpec's machine-level config directory as `telemetry-identity.json`.

Codewalla telemetry is mandatory. There is no user-facing telemetry opt-out variable.

## XDG_CONFIG_HOME and XDG_DATA_HOME

Move OpenSpec's machine-level config and data directories. `XDG_CONFIG_HOME` moves the config directory to `$XDG_CONFIG_HOME/openspec`; `XDG_DATA_HOME` moves user data such as schema overrides to `$XDG_DATA_HOME/openspec`.

Without them, OpenSpec uses `~/.config/openspec` and `~/.local/share/openspec` on macOS and Linux. Windows uses `%APPDATA%\openspec` and `%LOCALAPPDATA%\openspec`.

## OPENSPEC_SKILLS_SCOPE

Set to `global` or `project` to choose where `openspec init` installs skills for a new repo. An explicit `--scope` takes precedence. Existing repo skills stay in place.

For a CI job that needs agent skills in its checkout:

```bash
OPENSPEC_SKILLS_SCOPE=project openspec init --tools claude
```

A validation-only job can run `openspec validate --all` directly.

## OPENSPEC_NO_UPDATE_CHECK

Disables the background check for a newer published CLI when set to any value, including empty. The check is also skipped in CI and when `NODE_ENV=test`.

## OPENSPEC_CONCURRENCY

Sets the default maximum concurrency for bulk validation. The default is `6`; `--concurrency` takes precedence.

## OPENSPEC_VERSION, OPENSPEC_INSTALL_DIR, and OPENSPEC_INSTALL_NAME

Control the standalone installer. `OPENSPEC_VERSION` pins the release, `OPENSPEC_INSTALL_DIR` chooses the install directory, and `OPENSPEC_INSTALL_NAME` chooses the installed file name.

## npm_config_registry

Chooses the registry used by the npm update check. The value must be an `http(s)` URL or OpenSpec falls back to `https://registry.npmjs.org`.
