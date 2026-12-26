import assert from "node:assert/strict";

// Run after the last simulated measurement. Opening twice is intentional.
export async function checkExperiment(
  page,
  resize,
  snapshot,
  theme = "Light",
  sizes,
) {
  const dialog = page.locator("dialog[open]");
  const review = async (state, original) => {
    if (!sizes) return snapshot(theme + "-" + state, ["dialog[open] .primary"]);
    for (const size of sizes) {
      await resize(size);
      await snapshot(
        theme + "-" + state + "-" + size[0],
        ["dialog[open] .primary"],
        { stable: true },
      );
    }
    await resize(original);
  };
  const button = (name) => dialog.getByRole("button", { name, exact: true });
  const open = async () => {
    await resize([1366, 768, 1]);
    await page
      .locator("header")
      .getByRole("button", { name: "Restore", exact: true })
      .click();
    await button("Workspace").click();
    await button("Open workspace…").waitFor();
  };
  const editor = page
    .locator(".editor")
    .getByLabel(/^Comment$/)
    .first();
  const rows = page.locator(".trace-table tbody tr");
  const before = await rows.count();
  const savedComment = await editor.inputValue();
  const handle = await page.evaluateHandle(() => {
    const save = window.__hmTestSave;
    const exchange = window.__hmTestExchange;
    const calls = [];
    let payload,
      rejectDraft = false;
    window.__hmTestSave = async (name, bytes) => {
      payload = { name, bytes };
      return name;
    };
    window.__hmTestExchange = (req) => {
      calls.push(req.op);
      if (rejectDraft && req.op === "preview" && req.config?.operator) {
        rejectDraft = false;
        return Promise.resolve({
          id: req.id,
          ok: false,
          error: "Incompatible program.",
        });
      }
      return exchange(req);
    };
    return {
      get: () => payload,
      blockNextDraft() {
        rejectDraft = true;
      },
      countUploads() {
        return calls.filter((op) => op === "import_begin").length;
      },
      finish() {
        window.__hmTestSave = save;
        window.__hmTestExchange = exchange;
        return calls;
      },
    };
  });
  try {
    assert.ok(before > 0);
    await open();
    await review("Workspace-save", [1366, 768, 1]);
    await button("Save workspace…").click();
    await dialog.waitFor({ state: "hidden" });
    const { name, bytes } = await handle.evaluate((h) => h.get());
    assert.match(name, /\.hmwork$/);
    const buffer = Buffer.from(bytes);
    const { layout } = JSON.parse(buffer.toString("utf8").split("\n")[0]);
    assert.equal(layout.traces.length, before);
    assert.equal(layout.draft.operator, savedComment);
    await editor.fill("Keep unsaved edit");
    await editor.press("Tab");
    for (const apply of [false, true]) {
      await open();
      await dialog.locator("input[type=file]").setInputFiles({
        name,
        buffer,
        mimeType: "application/octet-stream",
      });
      const replace = dialog.getByRole("checkbox", {
        name: /Replace the current draft/,
      });
      await replace.waitFor();
      assert.equal(await replace.isChecked(), false);
      if (apply) await replace.check();
      await resize([800, 600, 1]);
      await review(
        apply ? "Workspace-replace" : "Workspace-review",
        [800, 600, 1],
      );
      if (apply && savedComment) {
        const uploads = await handle.evaluate((h) => h.countUploads());
        await handle.evaluate((h) => h.blockNextDraft());
        await button("Add to session").click();
        await dialog.getByText(/Incompatible program/).waitFor();
        assert.equal(await handle.evaluate((h) => h.countUploads()), uploads);
        assert.equal(await editor.inputValue(), "Keep unsaved edit");
        assert.equal(await rows.count(), before * 2);
      }
      await button("Add to session").click();
      await dialog.waitFor({ state: "hidden" });
      await resize([1366, 768, 1]);
      assert.equal(await rows.count(), before * (apply ? 3 : 2));
      // Shared X subtracts the lower trace number from the higher one.
      // The newest-first file order must survive fresh ID allocation.
      const numbers = (
        await rows.locator(".trace-name > span").allTextContents()
      )
        .slice(0, before)
        .map(Number);
      assert.equal(numbers.length, before);
      assert.ok(numbers.every((n, i) => n > 0 && (!i || numbers[i - 1] > n)));
      const restored = await rows.evaluateAll((list) =>
        list.map((r) => ({
          selected: r.getAttribute("aria-selected") === "true",
          visible: r.dataset.visible === "true",
          count: Number(r.querySelector("[data-count]").dataset.count),
          reference:
            r.querySelector(".pinTrace").getAttribute("aria-pressed") ===
            "true",
        })),
      );
      assert.deepEqual(
        restored.slice(0, before),
        layout.traces.map((t, i) => ({
          selected: i === layout.selected,
          visible: t.visible,
          count: t.count,
          reference: i === layout.reference,
        })),
      );
      assert.ok(
        restored
          .slice(before)
          .every((t) => !t.visible && !t.selected && !t.reference),
      );
      assert.equal(
        await editor.inputValue(),
        apply ? savedComment : "Keep unsaved edit",
      );
    }
  } finally {
    const calls = await handle.evaluate((h) => h.finish());
    assert.ok(
      !calls.some((op) => ["connect", "start", "export_saved"].includes(op)),
    );
  }
  console.log(
    "HM_WORKSPACE_OK full save, review, add copies, preserve draft, explicit replacement",
  );
}
