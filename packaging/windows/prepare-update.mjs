// Prepare an offline release candidate. This tool cannot create a tag or
// publish to GitHub. A private key is passed only to the pinned Tauri signer.
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runtimeLabel } from "./version.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const desktop = join(root, "desktop");
const cli = join(desktop, "node_modules/@tauri-apps/cli/tauri.js");
const variant = process.argv[2];
const compiled = variant === "--test-compiled";
const smoke = variant === "--test" || compiled;
const signOnly = variant === "--ci-sign";
if (process.argv.length > 3 || (variant && !smoke && !signOnly))
  throw Error("Unexpected signing mode.");
if (
  signOnly &&
  (process.env.GITHUB_ACTIONS !== "true" ||
    process.env.GITHUB_REF !== "refs/heads/main" ||
    process.env.GITHUB_EVENT_NAME !== "workflow_dispatch")
)
  throw Error(
    "Separate signing and verification require a manual main workflow.",
  );
const { version } = JSON.parse(
  readFileSync(join(desktop, "package.json"), "utf8"),
);
const label = runtimeLabel(version);
const dist = join(root, "dist");
const audit = JSON.parse(
  readFileSync(join(dist, "release-artifacts.json"), "utf8").replace(
    /^\uFEFF/,
    "",
  ),
);
if (audit.version !== label)
  throw Error("Version does not match the audited build.");
const name = `HappyMeasure-${label}-windows-x64-setup.exe`;
const scratch = mkdtempSync(join(tmpdir(), "happymeasure-sign-"));
const setup = join(scratch, name);
const feed = join(scratch, "latest.json");
const env = { ...process.env };
for (const key of [
  "TAURI_SIGNING_PRIVATE_KEY",
  "TAURI_SIGNING_PRIVATE_KEY_PATH",
  "TAURI_SIGNING_PRIVATE_KEY_PASSWORD",
])
  delete env[key];

function sign(args, secrets) {
  // Do not stream signer output or private material to Actions logs.
  try {
    execFileSync(process.execPath, [cli, "signer", ...args], {
      env: { ...env, ...secrets },
      stdio: "ignore",
      timeout: 90000,
    });
  } catch {
    throw Error("Tauri signing failed. Check the key and password.");
  }
}

try {
  copyFileSync(join(dist, name), setup);
  const testKey = join(scratch, "test.key");
  if (smoke) sign(["generate", "--ci", "-w", testKey], {});
  else if (
    !process.env.TAURI_SIGNING_PRIVATE_KEY &&
    !process.env.TAURI_SIGNING_PRIVATE_KEY_PATH
  )
    throw Error("A release signing key is required.");
  sign(
    ["sign", "--app-version", version, setup],
    smoke ? { TAURI_SIGNING_PRIVATE_KEY_PATH: testKey } : process.env,
  );
  const signature = readFileSync(setup + ".sig", "utf8").trim();
  const [heading, summary] = readFileSync(
    join(root, "docs/RELEASE_NOTES_NEXT.md"),
    "utf8",
  ).split(/\r?\n\r?\n/);
  const notes = heading === `# HappyMeasure ${label}` ? summary : "";
  const url = `https://github.com/Xiaolong-6/HappyMeasure/releases/download/v${label}/${name}`;
  writeFileSync(
    feed,
    JSON.stringify(
      {
        version,
        notes: process.env.HAPPYMEASURE_UPDATE_NOTES || notes || "",
        pub_date: new Date().toISOString(),
        platforms: { "windows-x86_64": { url, signature } },
      },
      null,
      2,
    ) + "\n",
  );
  if (smoke) {
    execFileSync(
      compiled
        ? join(desktop, "test-results", "native", "desktop-tests.exe")
        : "cargo",
      compiled
        ? []
        : ["test", "--release", "--locked", "--target-dir", "target"],
      {
        cwd: join(desktop, "src-tauri"),
        stdio: "inherit",
        env: {
          ...env,
          HM_TEST_FEED: scratch,
          HM_TEST_PUBLIC: readFileSync(testKey + ".pub", "utf8").trim(),
        },
      },
    );
    console.log("Verified a disposable signature. No release files retained.");
  } else {
    // In CI a separate step runs the retrieved desktop without signing secrets.
    if (!signOnly)
      execFileSync(
        join(dist, "HappyMeasure", "HappyMeasure.exe"),
        ["--verify-update", scratch],
        { env, stdio: "ignore", timeout: 30000 },
      );
    for (const file of [setup + ".sig", feed])
      copyFileSync(file, join(dist, basename(file)));
    console.log(
      signOnly
        ? `Signed ${name}. Desktop verification pending.`
        : `Verified ${name}. Upload the installer, its .sig and latest.json together for v${label}.`,
    );
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
