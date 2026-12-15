import assert from "node:assert/strict";
import { test } from "node:test";
import { MassCloneWorkflow } from "../src/workflows/mass-clone-workflow.mjs";
import { ImportWorkflow } from "../src/workflows/import-workflow.mjs";

const ACCOUNTS = [
  { id: "111", name: "Good A", raw: { account_status: 1, currency: "USD" } },
  { id: "222", name: "Good B", raw: { account_status: 1, currency: "USD" } },
];

function massHarness() {
  const state = {
    accounts: ACCOUNTS,
    cloneSourceAccountId: "111",
    cloneSourceCampaignId: "camp-1",
    cloneTargetAccountId: "",
    cloneCampaignName: "",
    cloneAsDraft: true,
    cloneStatus: "PAUSED",
    clonePixelMappings: {},
    massTargets: {
      111: { selected: true },
      222: { selected: true },
    },
    massMode: "DRAFT",
    massNameTemplate: "{source} — {account}",
    massRunning: false,
    massStop: false,
    massResults: [],
    massActiveAccountId: "",
    lastOperationReport: null,
    deleteDraftsOnError: true,
  };
  const deleted = [];
  const logs = [];
  const packageData = {
    source: { campaignName: "Source Campaign" },
    campaign: { name: "Source Campaign" },
    adsets: [],
    ads: [{}],
    creatives: [],
    catalogs: [],
  };
  const workflow = new MassCloneWorkflow({
    state,
    logging: { log: (level, message) => logs.push({ level, message }) },
    graphClient: {
      graphFetch: async (path) => {
        deleted.push(path);
        return { success: true };
      },
    },
    draftRepository: { clearDraftById: async () => ({ deletedCount: 0 }) },
    currencyRateService: { metaRate: async () => ({ ok: true, rate: 1 }) },
    cloneWorkflow: { ensureClonePackageLoaded: async () => packageData },
    renderMassClone: () => {},
    runOperation: async () => true,
  });
  return { workflow, state, deleted, logs };
}

test("mass clone keeps created drafts when deleting drafts on error is off", async () => {
  const { workflow, state, deleted } = massHarness();
  state.deleteDraftsOnError = false;
  workflow.dependencies.runOperation = async () => {
    state.lastOperationReport = {
      status: "failed",
      created: [
        { type: "campaign", id: "c", draftId: "draft-9", fragmentId: "fr-c" },
        { type: "adset", id: "s", draftId: "draft-9", fragmentId: "fr-s" },
        { type: "ad", id: "a", draftId: "draft-9", fragmentId: "fr-a" },
      ],
      issues: [{ message: "boom" }],
    };
    return false;
  };
  const result = await workflow.run();
  assert.equal(result, false);
  assert.deepEqual(deleted, [], "nothing is deleted");
  for (const row of state.massResults) {
    assert.equal(row.status, "failed");
    assert.deepEqual(row.rollback, { deleted: 0, failed: 0, skipped: true });
    assert.match(row.message, /kept/i);
  }
});

test("mass clone still deletes created drafts by default", async () => {
  const { workflow, state, deleted } = massHarness();
  workflow.dependencies.runOperation = async () => {
    state.lastOperationReport = {
      status: "failed",
      created: [
        { type: "campaign", id: "c", draftId: "draft-9", fragmentId: "fr-c" },
        { type: "ad", id: "a", draftId: "draft-9", fragmentId: "fr-a" },
      ],
      issues: [{ message: "boom" }],
    };
    return false;
  };
  await workflow.run();
  assert.deepEqual(deleted, ["fr-a", "fr-c", "fr-a", "fr-c"]);
  for (const row of state.massResults) {
    assert.equal(row.rollback.deleted, 2);
    assert.equal(row.rollback.skipped, undefined);
  }
});

test("a transient draft error is not retried when deletion is off", async () => {
  const { workflow, state, deleted } = massHarness();
  state.deleteDraftsOnError = false;
  let attempts = 0;
  workflow.dependencies.runOperation = async () => {
    attempts += 1;
    state.lastOperationReport = {
      status: "partial",
      created: [
        { type: "ad", id: "a-t", draftId: "draft-t", fragmentId: "fragment-t" },
      ],
      issues: [{ message: "Draft publishing error, retry the write" }],
      validation: {
        invalid: 1,
        errors: [
          {
            ad_object_type: "ad",
            active_errors: [
              { error_type: "AD_DRAFT_PUBLISHING", error_code: 999 },
            ],
          },
        ],
      },
    };
    return false;
  };
  await workflow.run();
  assert.equal(attempts, 2, "one attempt per target, no retry");
  assert.deepEqual(deleted, []);
  assert.ok(state.massResults.every((row) => row.retried !== true));
});

function importHarness() {
  const state = {
    accounts: ACCOUNTS,
    importAccountId: "222",
    importAsDraft: true,
    importStatus: "PAUSED",
    importPageMappings: {},
    importPixelMappings: {},
    importCatalogMappings: {},
    importCampaignName: "Imported",
    importPackage: {
      campaign: { id: "c1", name: "C" },
      adsets: [{ id: "s1", name: "S", targeting: {} }],
      ads: [{ id: "a1", name: "A", adset: { id: "s1" }, creative: { id: "cr1" } }],
      creatives: [{ id: "cr1", raw: { object_story_spec: { page_id: "p1" } } }],
    },
    operationReport: null,
    deleteDraftsOnError: true,
  };
  const logs = [];
  let rollbacks = 0;
  const workflow = new ImportWorkflow({
    state,
    logging: { log: (level, message) => logs.push({ level, message }) },
    panelView: { setBusy: () => {} },
    sessionService: { initializeSession: async () => {} },
    accountContextService: { fetchAccountContext: async () => ({}) },
    mappingController: {
      enforceImportModeConstraints: () => {},
      refreshImportAccountContext: async () => {},
    },
    mediaPreflight: {
      runMediaPreflightAndApplyDecision: async (packageData) => ({
        proceed: true,
        packageData,
      }),
    },
    identityService: {
      resetPageIdentityProvisionCache: () => {},
      preflightImportCreativeIdentities: async () => {},
    },
    scheduleService: { shiftPackageScheduleForImport: (packageData) => packageData },
    creativeService: {
      resolveCreativeImport: async () => "cr-new",
      resolveCreativeDraftPayload: async () => ({ id: "cr-new" }),
    },
    directWriter: {
      createCampaign: async () => "c",
      createAdset: async () => "s",
      createAd: async () => "a",
      updateAdsetCreativeSequence: async () => {},
      activateCampaign: async () => {},
    },
    draftRepository: { getCurrentDraftId: async () => "draft-1" },
    draftRecovery: {
      rollbackDraftImport: async () => {
        rollbacks += 1;
        return { deletedCount: 1, ownedCount: 1 };
      },
    },
    draftValidation: {
      ensureDraftInstagramIdentityParity: async () => ({ unresolvedCount: 0 }),
      logDraftValidation: async () => ({ invalid: 0, pending: 0, errors: [] }),
    },
    draftWriter: {
      createCampaignDraft: async () => {
        throw new Error("draft write failed");
      },
      createAdsetDraft: async () => "s",
      createAdDraft: async () => "a",
    },
    pixelService: { resolvePixelMap: async () => ({}) },
    catalogMappingService: {
      planCatalogMappingsForImport: async () => [],
      prepareCatalogMappingsForImport: async () => ({
        catalogMappings: {},
        productSetMappings: {},
      }),
    },
    dialogs: { askToReloadResult: () => {} },
  });
  return { workflow, state, logs, rollbackCount: () => rollbacks };
}

test("a failed draft import rolls its fragments back by default", async () => {
  const { workflow, state, rollbackCount } = importHarness();
  const result = await workflow.importPackage({});
  assert.equal(result, false);
  assert.equal(rollbackCount(), 1);
  assert.equal(state.operationReport.issues.length > 0, true);
});

test("a failed draft import keeps its fragments when deletion is off", async () => {
  const { workflow, state, logs, rollbackCount } = importHarness();
  state.deleteDraftsOnError = false;
  const result = await workflow.importPackage({});
  assert.equal(result, false);
  assert.equal(rollbackCount(), 0, "nothing is deleted");
  assert.ok(
    state.operationReport.notices.some((notice) => /kept/i.test(notice.message)),
    "the report says the fragments were kept",
  );
  assert.ok(logs.some((entry) => /kept/i.test(entry.message)));
});

test("the option lives in the settings menu and survives a remount", async () => {
  const { JSDOM } = await import("jsdom");
  const { createServices } = await import("../src/app/create-services.mjs");
  const { AdReplicaState } = await import("../src/state/ad-replica-state.mjs");
  const browser = new JSDOM(
    "<!doctype html><html><head></head><body></body></html>",
    {
      url: "https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=100000",
    },
  );
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    localStorage: globalThis.localStorage,
  };
  Object.assign(globalThis, {
    window: browser.window,
    document: browser.window.document,
    localStorage: browser.window.localStorage,
  });
  try {
    const state = new AdReplicaState();
    state.sessionReady = true;
    const dom = {};
    const services = createServices({
      state,
      dom,
      logger: { log() {} },
      overrides: { sessionService: { initializeSession: async () => {} } },
    });
    services.panelController.mount();
    const menu = dom.root.querySelector("#fb-sk-ad-replica-service-menu");
    const box = menu.querySelector("#fb-sk-ad-replica-delete-drafts-on-error");
    assert.ok(box, "the checkbox is inside the settings menu");
    assert.equal(
      dom.root.querySelector("#fb-sk-ad-replica-clone-footer").contains(box),
      false,
      "it is not in the clone footer",
    );
    assert.equal(box.checked, true, "deleting drafts is on by default");
    box.checked = false;
    box.dispatchEvent(new browser.window.Event("change"));
    assert.equal(state.deleteDraftsOnError, false);
    assert.equal(
      browser.window.localStorage.getItem(
        "adreplica.panel.deleteDraftsOnError.v1",
      ),
      "0",
    );
    services.panelController.destroy();
    services.panelController.mount();
    const remounted = dom.root.querySelector(
      "#fb-sk-ad-replica-delete-drafts-on-error",
    );
    assert.equal(remounted.checked, false, "the choice survives a remount");
    assert.equal(state.deleteDraftsOnError, false);
    services.panelController.destroy();
  } finally {
    Object.assign(globalThis, previous);
    browser.window.close();
  }
});
