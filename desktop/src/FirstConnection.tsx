import { invoke } from "@tauri-apps/api/core";
import { BookOpen, ChevronDown, ExternalLink, MonitorCog } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { instrumentHelp } from "./help/measurement";
import { tip } from "./help/tip";

const drivers = {
  ftdi: "FTDI",
  prolific: "Prolific PL2303",
  wch: "WCH CH340/CH341",
  silabs: "Silicon Labs CP210x",
};

export function FirstConnection({ disabled }: { disabled: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const [failure, setFailure] = useState("");
  const id = useId();
  const guide = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = guide.current;
    if (!expanded || !panel) return;
    const reveal = () => panel.scrollIntoView({ block: "nearest" });
    reveal();
    // Reflow while the operator is using the guide, without dragging them
    // back to it after they return to the port fields or a connection error.
    const resize = () => {
      if (panel.contains(document.activeElement)) reveal();
    };
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [expanded, failure]);

  // The host chooses the executable and resolves a fixed manufacturer ID.
  // Never send a port description, URL or path to an external application.
  async function open(project?: string) {
    setFailure("");
    try {
      if (project) await invoke("open_project_link", { project });
      else await invoke("open_device_manager");
    } catch {
      setFailure(
        project
          ? "Could not open the driver page. Check your default browser or use the links in the desktop guide."
          : "Could not open Device Manager. Press Win + X and choose Device Manager.",
      );
    }
  }

  return (
    <div className="firstConnection" ref={guide}>
      <button
        className="guideToggle"
        aria-label="First-time setup"
        aria-expanded={expanded}
        aria-controls={id}
        disabled={disabled}
        {...tip(instrumentHelp.firstSetup)}
        onClick={() => {
          setFailure("");
          setExpanded(!expanded);
        }}
      >
        <BookOpen />
        First-time setup
        <span>RS-232 connection and Windows drivers</span>
        <ChevronDown />
      </button>
      <div id={id} hidden={!expanded}>
        <div className="guideContent">
          <ol>
            <li>
              <strong>Connect the meter.</strong> Use a straight-through RS-232
              cable or a USB-to-RS-232 adapter. No <span>NI-VISA</span> or
              Keithley driver is required.
            </li>
            <li>
              <strong>Find the COM number.</strong> In Device Manager, check{" "}
              <span>Ports (COM &amp; LPT)</span>. Select <span>Detect COM</span>{" "}
              here and choose the matching port.
              <button
                className="outline"
                disabled={disabled}
                {...tip(instrumentHelp.manager)}
                onClick={() => void open()}
              >
                <MonitorCog /> Open Device Manager
              </button>
            </li>
            <li>
              <strong>Verify with output off.</strong> On the meter, set RS-232
              and LF or CR+LF. Match the baud rate here and choose{" "}
              <b>Verify &amp; continue</b>.
            </li>
          </ol>
          <div className="driverPages">
            <strong>USB adapter drivers</strong>
            <p>
              Windows may install the driver automatically. If the port is
              missing, check the adapter chip and use its manufacturer’s page.
            </p>
            {Object.entries(drivers).map(([key, name]) => (
              <button
                key={key}
                disabled={disabled}
                {...tip(instrumentHelp.adapter)}
                onClick={() => void open(key)}
              >
                {name} <ExternalLink />
              </button>
            ))}
          </div>
        </div>
        {failure && (
          <p className="guideFailure" role="alert">
            {failure}
          </p>
        )}
      </div>
    </div>
  );
}
