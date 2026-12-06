# 青逝痕 Tenkinoko 制作
"""Lightweight pure-stdlib battle report capture worker for standalone telemetry builds."""
import os
import sys


def _parse_worker_args(argv: list[str]) -> tuple[str | None, str | None]:
    mode: str | None = None
    catalog_dir: str | None = None
    idx = 0
    while idx < len(argv):
        arg = argv[idx]
        if arg in ("--battle-report", "--battle-report-check"):
            if mode is not None:
                return None, None
            mode = arg
            idx += 1
        elif arg == "--catalog-dir":
            if idx + 1 >= len(argv):
                return None, None
            catalog_dir = argv[idx + 1]
            idx += 2
        elif arg.startswith("--catalog-dir="):
            catalog_dir = arg.split("=", 1)[1]
            idx += 1
        else:
            return None, None
    return mode, catalog_dir


if __name__ == "__main__":
    mode, catalog_dir = _parse_worker_args(sys.argv[1:])
    if mode is None:
        raise SystemExit("Expected --battle-report or --battle-report-check")

    effective_catalog_dir = (catalog_dir or os.environ.get("PRTS_CATALOG_DIR") or "").strip()
    if effective_catalog_dir:
        from prts_battle_core.operator_catalog import reload_catalog_from_dir

        reload_catalog_from_dir(effective_catalog_dir)

    from prts_battle_core.live import self_check, serve

    if mode == "--battle-report-check":
        self_check()
    else:
        serve()
