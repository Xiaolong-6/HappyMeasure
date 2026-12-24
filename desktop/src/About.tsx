import { invoke, isTauri } from "@tauri-apps/api/core";
import { ChartSpline, ExternalLink, Grid2X2 } from "lucide-react";
import { projectHelp } from "./help/actions";
import { tip } from "./help/tip";
import mark from "./happymeasure.svg";
import { Updates } from "./Updates";
import type { Bench } from "./useBench";
import "./about.css";

// Browser previews have no native host. The desktop resolves the same
// project IDs in Rust and never navigates the measurement window.
const previewLinks = {
  repository: "https://github.com/Xiaolong-6/HappyMeasure",
  fitter: "https://xiaolong-6.github.io/HM-IV-Fitter/",
  map: "https://xiaolong-6.github.io/HM-Map-Reconstruction/",
};

export function About({ b }: { b: Bench }) {
  const disabled = b.updates.installing || b.packageTest;
  function link(project: keyof typeof previewLinks) {
    return {
      ...tip(projectHelp[project]),
      disabled,
      onClick() {
        if (disabled) return;
        if (import.meta.env.DEV && !isTauri()) {
          window.open(previewLinks[project], "_blank", "noopener,noreferrer");
          return;
        }
        void invoke("open_project_link", { project }).catch(b.error);
      },
    };
  }
  return (
    <>
      <section className="aboutIntro">
        <div className="between">
          <h2 className="row">
            <img src={mark} width="28" height="28" alt="" />
            HappyMeasure {b.info.version}
          </h2>
          <button {...link("repository")}>
            GitHub repository <ExternalLink />
          </button>
        </div>
        <p>
          General-purpose I–V and time measurements for Keithley source meters.
        </p>
        <small>React · TypeScript · Tauri · Python measurement engine</small>
      </section>
      <Updates b={b} />
      <section className="webTools" aria-label="Web tools">
        <strong>Web tools</strong>
        <button {...link("fitter")} className="outline">
          <ChartSpline /> IV Fitter <ExternalLink />
        </button>
        <button {...link("map")} className="outline">
          <Grid2X2 /> Map Reconstruction <ExternalLink />
        </button>
      </section>
      <p className="warning">
        Development build. Hardware qualification is pending. Confirm output at
        the instrument before handling a device.
      </p>
    </>
  );
}
