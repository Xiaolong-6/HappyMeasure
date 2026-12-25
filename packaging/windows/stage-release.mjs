// Download immutable CI artifacts for the read-only Windows upgrade job.
// No signing credentials, arbitrary asset URLs or publication in this step.
import assert from "node:assert/strict";
import { checkNotes } from "./update-notes.mjs";
import { verifyInstaller } from "./ci-artifacts.mjs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";

const {
  VERSION: version,
  GITHUB_SHA: commit,
  SIGNED_RUN,
  PREVIOUS_RUN,
} = process.env;
const repo = "Xiaolong-6/HappyMeasure";
const gh = (...args) => execFileSync("gh", args, { encoding: "utf8" });
const read = (file) => readFileSync(file, "utf8").replace(/^\uFEFF/, "");
const json = (file) => JSON.parse(read(file));

function download(run, dir, candidate) {
  assert.match(run, /^[1-9]\d+$/);
  const info = JSON.parse(gh("api", `repos/${repo}/actions/runs/${run}`));
  assert.equal(info.path, ".github/workflows/ci.yml");
  assert.equal(info.head_repository.full_name, repo);
  assert.equal(info.head_branch, "main");
  assert.equal(info.event, "workflow_dispatch");
  assert.equal(info.conclusion, "success");
  if (candidate) assert.equal(info.head_sha, commit);
  const get = (kind) =>
    gh(
      "run",
      "download",
      run,
      "--repo",
      repo,
      "--name",
      `windows-${kind}-${info.head_sha}`,
      "--dir",
      dir,
    );
  get("setup");
  if (candidate) get("portable");
}

assert.equal(process.env.GITHUB_REPOSITORY, repo);
assert.match(version, /^\d+\.\d+(?:\.\d+)?(?:b\d+)?$/);
assert.equal(
  json("desktop/package.json").version,
  json("desktop/package-lock.json").version,
);
download(SIGNED_RUN, "candidate", true);
const audit = json("candidate/release-artifacts.json");
const manifest = json("candidate/latest.json");
assert.equal(audit.version, version);
assert.equal(audit.commit, commit);
checkNotes(manifest.notes);
assert.equal(manifest.version, json("desktop/package.json").version);
const setup = `HappyMeasure-${version}-windows-x64-setup.exe`;
const portable = `HappyMeasure-${version}-windows-portable.zip`;
assert.deepEqual(
  readdirSync("candidate").sort(),
  [
    setup,
    setup + ".sig",
    "latest.json",
    portable,
    "release-artifacts.json",
  ].sort(),
);
verifyInstaller(audit, "candidate/" + setup);
const asset = manifest.platforms["windows-x86_64"];
assert.equal(
  asset.url,
  `https://github.com/${repo}/releases/download/v${version}/${setup}`,
);
assert.ok(asset.signature);
assert.equal(asset.signature, read(`candidate/${setup}.sig`).trim());
assert.equal(audit.artifacts[0].name, portable);
const zip = readFileSync(`candidate/${portable}`);
assert.equal(zip.length, audit.artifacts[0].zip_bytes);
assert.equal(
  createHash("sha256").update(zip).digest("hex"),
  audit.artifacts[0].sha256,
);

if (PREVIOUS_RUN) download(PREVIOUS_RUN, "previous", false);
else
  gh(
    "release",
    "download",
    "--repo",
    repo,
    "--pattern",
    "HappyMeasure-*-windows-x64-setup.exe*",
    "--pattern",
    "latest.json",
    "--dir",
    "previous",
  );
console.log("Staged signed Windows update", version, commit);
