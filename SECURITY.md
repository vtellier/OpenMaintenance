# Security policy

## Supported versions

Only the latest release gets security fixes (v2.0.x once v2.0.0 is out). A fix ships as a new release: update to it.

v1.x has no accounts, so anyone who can reach the server can read and change everything, and it gets no fixes. Do not run it on a network you do not trust.

## Reporting a vulnerability

Report it privately. Please do not open a public issue or pull request for it.

1. Open the repository's **Security** tab and press **Report a vulnerability**, or go straight to <https://github.com/vtellier/OpenMaintenance/security/advisories/new>. This is GitHub's private vulnerability reporting: only you and the maintainer see the report.
2. Describe the problem. The more of these you can give, the faster it is fixed:
   - the version (the release tag, or the name of the binary you downloaded) and how you run it (behind HTTPS or not, with accounts or not)
   - what an attacker can do, and what they need first (an account, network access, a link)
   - the steps to reproduce it, or a proof of concept
   - a fix, if you have one in mind

## What to expect

- OpenMaintenance has one maintainer, so there is no guaranteed response time. The aim is to acknowledge a report within a week.
- You will hear whether it is accepted as a vulnerability, and be kept informed as it is fixed.
- The fix ships in a new release, with a security advisory on GitHub. Please keep the details private until then.
- You are credited in the advisory, unless you prefer not to be. Say so in the report.

## Running an instance safely

To put an instance on a network, read [doc/security.md](./doc/security.md): what the app protects, what it does not, and how to set up HTTPS, accounts and a hardened service.
