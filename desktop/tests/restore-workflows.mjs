import assert from "node:assert/strict";

// The session holds the original measurement and an imported copy. Opening,
// filtering and cancelling a batch must leave both untouched.
export async function checkRestore(page) {
  const dialog = page.locator("dialog[open]");
  const rows = page.locator(".trace-table tbody tr");
  const before = await rows.count();
  const button = (name) => dialog.getByRole("button", { name, exact: true });
  const search = dialog.getByLabel("Search backups");
  await page
    .locator("header")
    .getByRole("button", { name: "Restore", exact: true })
    .click();
  await dialog
    .getByRole("img", { name: "Current vs voltage preview" })
    .waitFor();
  assert.match(
    await dialog.locator(".backupDetail").innerText(),
    /Step · 21 points/,
  );
  assert.equal(await rows.count(), before);
  await search.fill("missing file name");
  await dialog.getByText("No matching backups").waitFor();
  await search.fill("r3");
  await dialog.getByRole("img").waitFor();
  await dialog.locator(".backupEntry input").first().check();
  await button("Restore selected (1)").waitFor();
  await dialog.getByLabel("Backup date").fill("1990-01-01");
  await dialog.getByText("No matching backups").waitFor();
  await button("Clear filters").click();
  await button("Restore trace").waitFor();
  await button("Refresh").click();
  await dialog.getByRole("img").waitFor();
  await dialog.locator(".backupEntry input").first().check();
  await button("Restore selected (1)").click();
  await button("Cancel").click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await rows.count(), before);
  console.log(
    "HM_RESTORE_OK preview, search, date, refresh, batch selection, duplicate cancellation",
  );
}
