import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import {
  ciArtifacts,
  verifyInstaller,
} from "../../packaging/windows/ci-artifacts.mjs";

const repo = "Xiaolong-6/HappyMeasure";
const sha = "a".repeat(40);
const env = {
  GITHUB_REPOSITORY: repo,
  GITHUB_REF: "refs/heads/main",
  GITHUB_SHA: sha,
};
const push = {
  id: 123,
  run_attempt: 1,
  path: ".github/workflows/ci.yml",
  repository: { full_name: repo },
  head_repository: { full_name: repo },
  head_branch: "main",
  event: "push",
  head_sha: sha,
  status: "completed",
  conclusion: "success",
};
const zip = "HappyMeasure-1.2b26-windows-portable.zip";
const setup = "HappyMeasure-1.2b26-windows-x64-setup.exe";
const manifest = "release-artifacts.json";
const pkg = JSON.stringify({ version: "1.2.0-beta.26" });
const hash = (data) => createHash("sha256").update(data).digest("hex");

// Keep fake archives and credentials entirely out of the build workspace.
function fixture(t) {
  const files = {
    "desktop/package.json": pkg,
    "desktop/package-lock.json": pkg,
    ["dist/" + zip]: "zip",
    ["dist/" + setup]: "setup",
    ["dist/" + manifest]: JSON.stringify({
      version: "1.2b26",
      commit: sha,
      artifacts: [{ name: zip, zip_bytes: 3, sha256: hash("zip") }],
    }),
  };
  t.mock.method(fs, "existsSync", () => false);
  t.mock.method(fs, "readFileSync", (path) => files[path]);
  t.mock.method(fs, "writeFileSync", (path, data) => (files[path] = data));
  t.mock.method(fs, "lstatSync", (path) => ({
    size: files[path].length,
    isFile: () => true,
  }));
  t.mock.method(fs, "readdirSync", (dir) =>
    Object.keys(files)
      .filter((name) => name.startsWith(dir + "/"))
      .map((name) => name.slice(dir.length + 1)),
  );
  return files;
}

test("the audit binds both files to the checked-out desktop and commit", async (t) => {
  const files = fixture(t);
  await assert.rejects(ciArtifacts("check", env));
  await ciArtifacts("record", env);
  await ciArtifacts("check", env);
  const audit = JSON.parse(files["dist/" + manifest]);
  assert.deepEqual(audit.installer, {
    name: setup,
    bytes: 5,
    sha256: hash("setup"),
  });
  files["candidate/" + setup] = "setup";
  verifyInstaller(audit, "candidate/" + setup);
  assert.throws(() => verifyInstaller(audit, "candidate/other.exe"));
  for (const change of [
    { commit: "b".repeat(40) },
    { version: "1.2b25" },
    { artifacts: [{ ...audit.artifacts[0], zip_bytes: 4 }] },
    { installer: { ...audit.installer, bytes: 6 } },
    { installer: { ...audit.installer, name: "other.exe" } },
  ]) {
    files["dist/" + manifest] = JSON.stringify({ ...audit, ...change });
    await assert.rejects(ciArtifacts("check", env));
  }
  files["dist/" + manifest] = JSON.stringify(audit);
  for (const [file, invalid] of [
    [zip, "ZIP"],
    [setup, "SETUP"],
    ["latest.json", "old"],
  ]) {
    const saved = files["dist/" + file];
    files["dist/" + file] = invalid;
    await assert.rejects(ciArtifacts("check", env));
    if (file === zip) await assert.rejects(ciArtifacts("record", env));
    if (saved) files["dist/" + file] = saved;
  }
});

test("wait for a single main push, then fetch its two exact artifacts", async (t) => {
  fixture(t);
  await ciArtifacts("record", env);
  const downloads = [];
  const gh = (...args) => {
    if (args[0] === "run") return downloads.push(args);
    if (args[1].endsWith("/runs/123")) return JSON.stringify(push);
    assert.equal(
      args[1],
      `repos/${repo}/actions/workflows/ci.yml/runs?branch=main&event=push&head_sha=${sha}&per_page=1`,
    );
    return JSON.stringify({
      workflow_runs: [{ ...push, status: "in_progress", conclusion: null }],
    });
  };
  const wait = t.mock.fn();
  await ciArtifacts("retrieve", env, gh, wait);
  assert.equal(wait.mock.callCount(), 1);
  assert.deepEqual(
    downloads,
    ["portable", "setup"].map((kind) => [
      "run",
      "download",
      "123",
      "--repo",
      repo,
      "--name",
      `windows-${kind}-${sha}`,
      "--dir",
      "dist",
    ]),
  );
});

test("never download a failed push, fork, PR or another commit", async (t) => {
  fixture(t);
  let downloads = 0;
  for (const change of [
    { conclusion: "failure" },
    { event: "pull_request" },
    { event: "workflow_dispatch" },
    { head_repository: { full_name: "someone/fork" } },
    { repository: { full_name: "someone/fork" } },
    { path: ".github/workflows/other.yml" },
    { head_sha: "b".repeat(40) },
    { head_branch: "other" },
  ]) {
    const gh = (op) => {
      if (op === "run") downloads++;
      return JSON.stringify({ workflow_runs: [{ ...push, ...change }] });
    };
    await assert.rejects(ciArtifacts("retrieve", env, gh));
  }
  assert.equal(downloads, 0);
});

test("a missing or stalled push cannot fall back to another run", async (t) => {
  fixture(t);
  const missing = () => JSON.stringify({ workflow_runs: [] });
  await assert.rejects(ciArtifacts("retrieve", env, missing), /No CI push/);
  let now = 0;
  t.mock.method(Date, "now", () => now);
  const queued = { ...push, status: "queued", conclusion: null };
  const gh = (op, path) => {
    assert.equal(op, "api");
    return JSON.stringify(
      path.endsWith("/runs/123") ? queued : { workflow_runs: [queued] },
    );
  };
  await assert.rejects(
    ciArtifacts("retrieve", env, gh, () => {
      now += 20 * 60_000;
    }),
    /Timed out/,
  );
});

test("a replacement attempt during download invalidates the package pair", async (t) => {
  fixture(t);
  await ciArtifacts("record", env);
  const gh = (op, path) => {
    if (op === "run") return;
    return JSON.stringify(
      path.endsWith("/runs/123")
        ? { ...push, run_attempt: 2 }
        : { workflow_runs: [push] },
    );
  };
  await assert.rejects(ciArtifacts("retrieve", env, gh), /CI run changed/);
});
