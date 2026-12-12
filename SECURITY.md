# Security Policy

## Supported Versions

| Component | Status |
| --------- | ------ |
| Soroban Contract (`contracts/rosca`) | Testnet (pre-audit) |
| Backend API (`backend`) | Active development |
| Frontend (`frontend`) | Active development |

## Scope

Security reports are especially welcome for:

- **Soroban smart contract** (`contracts/rosca/src/lib.rs`): authorization bypasses, escrow accounting errors, arithmetic overflow, or cycle/refund lockups.
- **Backend API** (`backend/src/`): XDR tampering, validation bypasses, or unintended secret key exposure.
- **Frontend** (`frontend/`): Freighter XDR signing flow or XSS vulnerabilities.

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues.**

Instead, please report them privately via GitHub Security Advisories (`Security` tab -> `Report a vulnerability`) on `cybermax4200/stellar-rosca`.

Include:
1. A clear description of the vulnerability and affected component/file.
2. Steps to reproduce or a minimal proof of concept.
3. Potential impact and suggested remediation, if known.

You can expect an acknowledgment within 48 hours and regular updates until the issue is resolved.
