// Run with node --test scripts/export.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");

function coursePage(status, message) {
  const requests = [];
  const context = vm.createContext({
    document: { addEventListener: (_, init) => init() },
    Alpine: { data: (_, factory) => { context.app = factory(); } },
    localStorage: { getItem: key => key === "ics_creds" ? '{"token":"test"}' : null },
    setTimeout() {},
    async fetch(url, options) {
      requests.push({ url, body: JSON.parse(options.body) });
      return new Response(message ? JSON.stringify({ message }) : null, { status });
    },
  });
  context.window = context;
  for (const file of ["github.js", "app.js"]) {
    vm.runInContext(readFileSync(join(__dirname, "../frontend/js", file), "utf8"), context);
  }
  const { app } = context;
  app.repoOwner = "student";
  app.repoName = "notes";
  app.currentCourse = { course_id: 123, title: "数学" };
  app.lectures = [
    { sub_id: 20, summary: "A" }, { sub_id: 21, summary: "B" },
    { sub_id: 22, summary: "C" }, { sub_id: 23, summary: "  " },
  ];
  app.openExportDialog();
  app.toggleLectureSelection(21, false);
  return { app, requests };
}

test("disabled Actions offers recovery on the correct fork and keeps the selection", async () => {
  const { app, requests } = coursePage(422, "Actions has been disabled for this repository.");
  await app.exportSelectedToPdf();
  assert.equal(app.actionsHelpUrl, "https://github.com/student/notes/actions");
  assert.equal(app.exportDialogOpen, true);
  assert.equal(app.exportingPdf, false);
  assert.equal(app.selectedExportCount(), 2);
  assert.equal(requests.length, 1);
  assert.ok(!app.toast);
  app.closeExportDialog();
  app.openExportDialog();
  assert.ok(!app.actionsHelpUrl);
});

test("other 422 responses retain GitHub's actual diagnostic", async () => {
  const { app } = coursePage(422, "No ref found for main");
  await app.exportSelectedToPdf();
  assert.ok(!app.actionsHelpUrl);
  assert.match(app.toast, /No ref found for main/);
});

for (const status of [200, 204]) {
  test("successful dispatch " + status + " sends only selected summaries once", async () => {
    const { app, requests } = coursePage(status);
    await app.exportSelectedToPdf();
    assert.deepEqual(requests, [{
      url: "https://api.github.com/repos/student/notes/actions/workflows/export.yml/dispatches",
      body: { ref: "main", inputs: { course_id: "123", export_type: "PDF", sub_ids: "20,22" } },
    }]);
    assert.equal(app.exportDialogOpen, false);
    assert.equal(app.toastType, "success");
  });
}
