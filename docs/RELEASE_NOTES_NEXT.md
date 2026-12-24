# HappyMeasure 1.2b27

The Windows package includes offline recovery instructions and corrected connection guidance. Classic diagnostics now check the backup locations used by both editions.

- The first-run and hardware guides distinguish the installed, portable and classic editions. The preflight instructions match the supported model list and identify the target before sending OFF.
- Windows CI runs independent checks in parallel. Signing reuses the tested installer and verifies the exact commit and package hashes. Publishing an update still requires separate approval.
- Historical SQLite archives can be inspected read-only. Missing outcomes and settings remain unknown. New database rows preserve interrupted runs and event history. The normal CSV workflow is unchanged.
- Classic settings keep the old cache keys for compatibility and no longer promise periodic saves. Diagnostics check the actual classic and React storage locations.
- The screenshot workflow captures React for README review. Classic simulator checks use separate working directories and leave personal backups alone.

The desktop and serial paths still need a no-DUT check on the intended instrument. See [validation limits](VALIDATION_STATUS.md) before deployment.
