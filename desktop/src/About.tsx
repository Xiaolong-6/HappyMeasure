import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  BookOpen,
  ShieldAlert,
  ChartSpline,
  ExternalLink,
  Grid2X2,
} from "lucide-react";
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
  guide:
    "https://github.com/Xiaolong-6/HappyMeasure/blob/main/docs/REACT_DESKTOP.md",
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
        <img src={mark} width="46" height="46" alt="" />
        <div>
          <h2>
            HappyMeasure <span>{b.info.version}</span>
          </h2>
          <p>I–V and time measurements for Keithley source meters</p>
        </div>
      </section>
      <Updates b={b} />
      <section className="projectLinks" aria-label="Project and analysis tools">
        <div>
          <strong>Resources</strong>
          <button {...link("guide")}>
            <BookOpen /> User guide <ExternalLink />
          </button>
          <button {...link("repository")}>
            GitHub repository <ExternalLink />
          </button>
        </div>
        <div>
          <strong>Web tools</strong>
          <button {...link("fitter")}>
            <ChartSpline /> IV Fitter <ExternalLink />
          </button>
          <button {...link("map")}>
            <Grid2X2 /> Map Reconstruction <ExternalLink />
          </button>
        </div>
      </section>
      <details className="aboutTech">
        <summary>Technical details</summary>
        <p>
          React and TypeScript interface · Tauri desktop host · Python
          measurement engine
        </p>
      </details>
      <div className="aboutCaution">
        <ShieldAlert aria-hidden="true" />
        <div>
          <b>Hardware qualification pending</b>
          <br />
          Development build. Confirm output at the instrument before handling a
          device.
        </div>
      </div>
    </>
  );
}
