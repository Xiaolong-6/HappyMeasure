import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import { Download, ExternalLink, RefreshCw } from "lucide-react";
import { settingsHelp } from "./help/actions";
import { tip } from "./help/tip";
import { updateBlocker } from "./updatePolicy";
import type { Bench } from "./useBench";
import "./updates.css";

export function Updates({ b }: { b: Bench }) {
  const u = b.updates;
  const { release, checking, installing } = u;
  const [review, setReview] = useState("");
  if (!u.available)
    return <p>Update checks are available in the Windows desktop app.</p>;

  const blocked = updateBlocker(b);
  const automatic = release?.installed === true && release.installable === true;
  const confirm = automatic && review === release.version;

  function later() {
    u.defer();
    b.open("");
  }

  function proceed() {
    if (!release || !automatic || blocked || checking || installing) return;
    void b.guard(async () => {
      // The completed run may have auto-backup disabled. Ask the engine
      // before displaying confirmation as well as on the final click.
      if (confirm) u.setInstalling(true);
      try {
        const state = await b.reviewRecovery(true);
        if (state.outputAlert || state.pending.length) {
          u.setInstalling(false);
          return;
        }
        if (!confirm) return setReview(release.version);
        await invoke("install_update", { version: release.version });
      } catch (reason) {
        setReview("");
        u.setInstalling(false);
        throw reason;
      }
    });
  }

  return (
    <section className="updateSection" aria-label="Software updates">
      {!confirm && !installing && (
        <div className="between">
          <button
            className="outline"
            {...tip(settingsHelp.updates)}
            disabled={checking || b.busy || !!b.active}
            onClick={() => void u.check()}
          >
            <RefreshCw /> Check for updates
          </button>
          <span className="muted">
            {b.settings.autoUpdates ? "Daily when idle" : "Manual checks"}
          </span>
        </div>
      )}
      <div role="status" aria-atomic="true">
        {installing
          ? "Downloading and verifying the installer. HappyMeasure will close when the update is ready."
          : checking
            ? "Checking GitHub Releases…"
            : u.error ||
              (release
                ? "HappyMeasure " + release.version + " is available."
                : u.result?.status === "current"
                  ? "You’re up to date."
                  : u.result?.status === "unpublished"
                    ? "No update has been published for this desktop yet."
                    : "")}
      </div>
      {release && !installing && !checking && (
        <>
          {confirm ? (
            <p>
              HappyMeasure will close, install the update and restart. Save any
              program edits as a preset first. Open traces and the current draft
              will not reopen automatically.
            </p>
          ) : (
            release.notes && (
              <details>
                <summary>Release notes</summary>
                <p>{release.notes}</p>
              </details>
            )
          )}
          {!automatic && (
            <p>
              {release.installed
                ? "This build requires a manual update."
                : "This is a portable copy."}{" "}
              Download the new version from GitHub Releases.
            </p>
          )}
          {automatic && blocked && <p>{blocked}</p>}
          <div className="row">
            <button
              disabled={b.busy}
              {...tip(settingsHelp.later)}
              onClick={later}
            >
              Later
            </button>
            {automatic ? (
              <button
                className="primary"
                {...tip(
                  confirm && !blocked
                    ? settingsHelp.install
                    : settingsHelp.reviewUpdate(blocked),
                )}
                disabled={!!blocked}
                key={confirm ? "install" : "review"}
                onClick={(event) => {
                  // A double-click on Review must never confirm installation.
                  if (!confirm || event.detail < 2) proceed();
                }}
              >
                <Download /> {confirm ? "Install and restart" : "Review update"}
              </button>
            ) : (
              <button
                className="primary"
                {...tip(settingsHelp.releases)}
                disabled={b.busy || !!b.active}
                onClick={() =>
                  void b.guard(() => invoke<void>("open_releases"))
                }
              >
                <ExternalLink /> Open GitHub Releases
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
