from __future__ import annotations

from keith_ivt.diagnostics.report import collect_diagnostics, write_diagnostics_report


def main() -> None:
    checks = collect_diagnostics()
    for check in checks:
        print(check.line())
    report = write_diagnostics_report(checks=checks)
    print(f"Diagnostics report written to: {report}")


if __name__ == "__main__":
    main()
