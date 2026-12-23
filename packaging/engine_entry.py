"""Console-mode PyInstaller entry. The Tauri parent owns the hidden pipes."""

from happymeasure.engine import main

if __name__ == "__main__":
    raise SystemExit(main())
