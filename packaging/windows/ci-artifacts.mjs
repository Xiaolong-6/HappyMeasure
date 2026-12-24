// Only the audited main push supplies binaries for manual update signing.
// Run from the repository root. No signing secrets are needed here.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { basename } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { runtimeLabel } from "./version.mjs";

const repo = "Xiaolong-6/HappyMeasure";
const manifest = "release-artifacts.json";
const json = (file) =>
  JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));

function digest(file) {
  const stat = fs.lstatSync(file);
  assert.ok(stat.isFile() && stat.size > 0, `Invalid file: ${file}`);
  const sha256 = createHash("sha256")
    .update(fs.readFileSync(file))
    .digest("hex");
  return { name: basename(file), bytes: stat.size, sha256 };
}

export function verifyInstaller(audit, setupPath) {
  assert.equal(
    basename(setupPath),
    `HappyMeasure-${audit.version}-windows-x64-setup.exe`,
  );
  assert.deepEqual(digest(setupPath), audit.installer, "Installer mismatch");
}

function verify(commit, record) {
  const { version } = json("desktop/package.json");
  assert.equal(version, json("desktop/package-lock.json").version);
  const label = runtimeLabel(version);
  const setup = `HappyMeasure-${label}-windows-x64-setup.exe`;
  const zip = `HappyMeasure-${label}-windows-portable.zip`;
  const path = "dist/" + manifest;
  if (!record)
    assert.deepEqual(
      fs.readdirSync("dist").sort(),
      [setup, zip, manifest].sort(),
    );
  assert.ok(fs.lstatSync(path).isFile());
  const audit = json(path);
  assert.equal(audit.commit, commit);
  assert.equal(audit.version, label);
  assert.ok(Array.isArray(audit.artifacts) && audit.artifacts.length === 1);
  const [portable] = audit.artifacts;
  assert.deepEqual(
    digest("dist/" + zip),
    { name: portable.name, bytes: portable.zip_bytes, sha256: portable.sha256 },
    "Portable ZIP mismatch",
  );
  if (record) {
    audit.installer = digest("dist/" + setup);
    fs.writeFileSync(path, JSON.stringify(audit, null, 2) + "\n");
  } else {
    verifyInstaller(audit, "dist/" + setup);
  }
  console.log(
    `Verified ${label} for ${commit}, installer SHA-256 ${audit.installer.sha256}`,
  );
}

function github(...args) {
  return execFileSync("gh", args, { encoding: "utf8", timeout: 120000 });
}

async function retrieve(commit, gh, wait) {
  if (fs.existsSync("dist")) assert.deepEqual(fs.readdirSync("dist"), []);
  const api = (path) => JSON.parse(gh("api", `repos/${repo}/actions/${path}`));
  const [source] = api(
    `workflows/ci.yml/runs?branch=main&event=push&head_sha=${commit}&per_page=1`,
  ).workflow_runs;
  assert.ok(source, "No CI push found for this main commit");
  const id = source.id;
  assert.ok(Number.isSafeInteger(id) && id > 0);
  function validate(run) {
    assert.equal(run.id, id);
    assert.ok(Number.isSafeInteger(run.run_attempt) && run.run_attempt > 0);
    assert.equal(run.path, ".github/workflows/ci.yml");
    assert.equal(run.repository.full_name, repo);
    assert.equal(run.head_repository.full_name, repo);
    assert.equal(run.head_branch, "main");
    assert.equal(run.event, "push");
    assert.equal(run.head_sha, commit);
    if (run.status !== "completed") return false;
    assert.equal(run.conclusion, "success", `CI push ${id} did not pass`);
    return true;
  }
  let run = source;
  const deadline = Date.now() + 20 * 60_000;
  while (!validate(run)) {
    assert.ok(Date.now() < deadline, `Timed out waiting for CI push ${id}`);
    console.log(`Waiting for CI push ${id} (${run.status})`);
    await wait(20_000);
    run = api("runs/" + id);
  }
  console.log(`Reusing https://github.com/${repo}/actions/runs/${id}`);
  for (const kind of ["portable", "setup"]) {
    gh(
      "run",
      "download",
      String(id),
      "--repo",
      repo,
      "--name",
      `windows-${kind}-${commit}`,
      "--dir",
      "dist",
    );
  }
  // A rerun keeps the run ID but can replace artifacts during the transfer.
  const after = api("runs/" + id);
  assert.ok(
    validate(after) && after.run_attempt === run.run_attempt,
    "CI run changed",
  );
}

export async function ciArtifacts(
  mode,
  env = process.env,
  gh = github,
  wait = sleep,
) {
  assert.ok(["record", "retrieve", "check"].includes(mode));
  const commit = env.GITHUB_SHA;
  assert.match(commit, /^[0-9a-f]{40}$/);
  if (mode === "retrieve") {
    assert.equal(env.GITHUB_REPOSITORY, repo);
    assert.equal(env.GITHUB_REF, "refs/heads/main");
    await retrieve(commit, gh, wait);
  }
  verify(commit, mode === "record");
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  assert.equal(process.argv.length, 3, "Expected record, retrieve or check");
  await ciArtifacts(process.argv[2]);
}
