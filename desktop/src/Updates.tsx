import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import { Download, ExternalLink, RefreshCw } from "lucide-react";
import { settingsHelp } from "./help/actions";
import { tip } from "./help/tip";
import { updateBlocker, versionLabel } from "./updatePolicy";
import type { Bench } from "./useBench";
import "./updates.css";

function localTime(ms: number) {
  const date = new Date(ms);
  return <time dateTime={date.toISOString()}>{date.toLocaleString()}</time>;
}

function updateStatus({ updates: u, info }: Bench) {
  if (u.installing)
    return "Downloading and verifying the installer. HappyMeasure will close when the update is ready.";
  if (u.checking) return "Checking GitHub Releases…";
  if (u.error) return u.error;
  if (u.release)
    return "HappyMeasure " + versionLabel(u.release.version) + " is available.";
  if (u.result?.status === "current")
    return versionLabel(u.result.version) === info.version
      ? "You’re up to date."
      : "The update feed reports an older version. Check again later.";
  if (u.history.status === "unpublished")
    return "The update feed is unavailable. Check again later or view GitHub Releases.";
  if (u.history.status === "failed")
    return "The last check failed. Check again to retry.";
  if (u.history.feed) return "Check again to refresh availability.";
  return "";
}

export function Updates({ b }: { b: Bench }) {
  const u = b.updates;
  const { release, checking, installing, history } = u;
  const [review, setReview] = useState("");
  if (!u.available)
    return <p>Update checks are available in the Windows desktop app.</p>;

  const blocked = updateBlocker(b);
  const automatic = release?.installed === true && release.installable === true;
  const confirm = automatic && review === release.version;

  const manual = !!release && !automatic;
  const releases = (
    <button
      className={manual ? "primary" : "releaseLink"}
      {...tip(settingsHelp.releases)}
      disabled={b.busy || !!b.active}
      onClick={() => void b.guard(() => invoke<void>("open_releases"))}
    >
      <ExternalLink /> Open GitHub Releases
    </button>
  );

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
        try {
          await invoke("install_update", { version: release.version });
        } catch (reason) {
          // A failed handoff can replace the sidecar. Keep the workbench
          // locked until its session identity has been checked again.
          const current = await b.reviewRecovery(true);
          if (current.engineId && current.engineId !== state.engineId)
            throw Error(
              "Installation failed. Measurement engine restarted. Reopen saved traces or restore backups and reconnect the instrument.",
            );
          throw reason;
        }
      } catch (reason) {
        setReview("");
        u.setInstalling(false);
        throw reason;
      }
    });
  }

  return (
    <section className="updateSection" aria-label="Software updates">
      <dl className="updateHistory">
        <div>
          <dt>Running</dt>
          <dd>{b.info.version}</dd>
        </div>
        <div>
          <dt>Last feed version</dt>
          <dd>
            {history.feed ? versionLabel(history.feed.version) : "Unknown"}
          </dd>
        </div>
        <div>
          <dt>Last check</dt>
          <dd>{history.checkedAt ? localTime(history.checkedAt) : "Never"}</dd>
        </div>
      </dl>
      <div
        role="status"
        aria-atomic="true"
        className={
          !checking && history.status === "failed" ? "updateError" : ""
        }
      >
        {updateStatus(b)}
        {history.feed && history.feed.seenAt !== history.checkedAt && (
          <small>
            Last successful check · {localTime(history.feed.seenAt)}
          </small>
        )}
      </div>
      {!confirm && !installing && (
        <div className="updateActions">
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
          {!manual && releases}
        </div>
      )}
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
              releases
            )}
          </div>
        </>
      )}
    </section>
  );
}
