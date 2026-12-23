import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { AlertCircle, X } from "lucide-react";
import { Dialogs } from "./Dialogs";
import { Header, Meter, Footer } from "./Header";
import { Setup } from "./Setup";
import { useBench } from "./useBench";
import { Workspace } from "./Workspace";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./style.css";

function App() {
  const b = useBench();
  const ready = useRef(false);
  useEffect(() => {
    if (
      import.meta.env.DEV ||
      ready.current ||
      !b.device?.debug ||
      b.busy ||
      !b.preview?.total
    )
      return;
    const frame = requestAnimationFrame(() => {
      const plot =
        document.querySelector<HTMLCanvasElement>(".plotArea canvas");
      if (plot && plot.clientWidth > 0 && plot.clientHeight > 0) {
        ready.current = true;
        void invoke("desktop_ready").catch(b.error);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [b.busy, b.device, b.preview]);
  const [large, enlarge] = useState(false),
    [wide, expand] = useState(false);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === "Escape" && b.active && !b.modal) void b.control("stop");
      if (e.key === "Escape" && !b.active && !b.modal) b.setProblem("");
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [b.active, b.modal]);
  return (
    <div className={"app" + (b.settings.dark ? " dark" : "")}>
      <Header b={b} />
      <Meter b={b} enlarge={large} toggle={() => enlarge(!large)} />
      <main>
        {b.setup && <Setup b={b} wide={wide} toggle={() => expand(!wide)} />}
        <Workspace b={b} />
      </main>
      <Footer b={b} />
      {(b.problem || b.notice) && !b.modal && (
        <div
          role={b.problem ? "alert" : "status"}
          className={"toast " + (b.problem ? "warning" : "")}
        >
          {b.problem && <AlertCircle />}
          {b.problem || b.notice}
          {b.problem && (
            <button title="Dismiss" onClick={() => b.setProblem("")}>
              <X />
            </button>
          )}
        </div>
      )}
      <Dialogs b={b} />
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
