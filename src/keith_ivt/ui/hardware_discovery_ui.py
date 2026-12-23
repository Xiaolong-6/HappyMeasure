from __future__ import annotations

from keith_ivt.ui.mixin_typing import UiMixinTyping
from keith_ivt.ui.workbench.tools import build_hardware


class HardwareDiscoveryUiMixin(UiMixinTyping):
    """Add an explicit COM detection control to the Hardware panel."""

    def _build_hardware_panel(self, parent) -> None:
        build_hardware(self, parent)

    def _update_run_button_states(self) -> None:
        super()._update_run_button_states()
        state = getattr(self, "_run_state", "idle")
        can_detect = bool(
            not getattr(self, "_connected", False)
            and not self.debug.get()
            and state in {"idle", "stopped", "completed", "aborted"}
        )
        self._safe_configure("detect_btn", state="normal" if can_detect else "disabled")
