---
title: Official Sources
description: Where this build's installers, packages and updates come from, and how to spot an impersonation attempt.
---

# Official Sources

This build ships for an internal deployment. Source, installers, packages and updates all come from one place: the company GitLab repository.

## Official sources

| Address | What it is |
|---|---|
| [gitlab.cyberwing.cn/iia/llmaip/superagent/super-hermes](https://gitlab.cyberwing.cn/iia/llmaip/superagent/super-hermes) | Source, releases, documentation, and the `install.sh` / `install.ps1` installers |
| The local gateway (`http://127.0.0.1:<port>`) | The backend this client talks to |

## Installing from an official source

The script installers are served from the repository's raw endpoint:

```bash
# Linux / macOS / WSL2
curl -fsSL https://gitlab.cyberwing.cn/iia/llmaip/superagent/super-hermes/-/raw/main/scripts/install.sh | bash
```

```powershell
# Windows (native)
iex (irm https://gitlab.cyberwing.cn/iia/llmaip/superagent/super-hermes/-/raw/main/scripts/install.ps1)
```

If an installer, package, or update feed is hosted anywhere other than the repository above, treat it as untrusted.

## Not official

- **Any domain other than `gitlab.cyberwing.cn`**, even when it copies the branding or claims to "point to the official docs".
- **Unsolicited messages** offering builds, credits, or alternate download links. Genuine announcements come through the repository, not through DMs.

## If you receive a suspicious message

1. **Don't click** shortened or off-domain links; don't enter credentials.
2. **Check the host name** against the table above.
3. **Report it** to the repository's issue tracker so others see it.
