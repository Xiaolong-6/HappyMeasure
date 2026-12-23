"""Navigation hooks for the two saved-data tools."""

from __future__ import annotations

from keith_ivt.ui.mixin_typing import UiMixinTyping
from keith_ivt.ui.workbench.tools import build_preset, build_restore


class PresetRestorePanelMixin(UiMixinTyping):
    def _build_preset_panel(self, parent) -> None:
        build_preset(self, parent)

    def _build_restore_panel(self, parent) -> None:
        build_restore(self, parent)
