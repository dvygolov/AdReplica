import assert from "node:assert/strict";
import test from "node:test";

import { CampaignExporter } from "../src/export/campaign-exporter.mjs";
import { AdReplicaState } from "../src/state/ad-replica-state.mjs";
import { DirectWriter } from "../src/writers/direct-writer.mjs";
import { DraftWriter } from "../src/writers/draft-writer.mjs";

const promotedObject = {
  application_id: "1669004798342554",
  custom_event_type: "SUBSCRIBE",
  object_store_url: "http://itunes.apple.com/app/id6812247956",
};

function campaignFixture() {
  return {
    id: "source-campaign",
    name: "iOS campaign",
    objective: "APP_INSTALLS",
    is_skadnetwork_attribution: true,
    promoted_object: promotedObject,
  };
}

test("campaign export requests and preserves iOS 14+ attribution and app", async () => {
  const previousWindow = globalThis.window;
  globalThis.window = {
    location: { origin: "https://adsmanager.facebook.com" },
  };
  let requestedFields = "";
  try {
    const exporter = new CampaignExporter({
      state: {
        accounts: [{ id: "account", name: "Source account" }],
      },
      logging: { log() {} },
      graphClient: {
        graphFetch: async (_id, options) => {
          requestedFields = options.query.fields;
          return campaignFixture();
        },
        graphGetAll: async () => [],
      },
      catalogDiscovery: {
        fetchDpaCatalogHintsForAds: async () => ({
          catalogs: [],
          productSets: [],
        }),
        filterDpaCatalogHintsToPackageReferences: (_pkg, hints) => hints,
      },
      catalogExporter: {
        fetchCatalogExportsForPackage: async () => [],
      },
    });

    const pkg = await exporter.fetchCampaignExportPackage(
      "account",
      "source-campaign",
    );

    assert.ok(requestedFields.split(",").includes("is_skadnetwork_attribution"));
    assert.ok(requestedFields.split(",").includes("promoted_object"));
    assert.equal(pkg.campaign.is_skadnetwork_attribution, true);
    assert.deepEqual(pkg.campaign.promoted_object, promotedObject);
  } finally {
    if (previousWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = previousWindow;
    }
  }
});

test("direct and draft campaign writers preserve iOS 14+ attribution and app", async () => {
  let directBody;
  const direct = new DirectWriter({
    state: new AdReplicaState(),
    graphClient: {
      graphFetch: async (_path, options) => {
        directBody = options.body;
        return { id: "target-campaign" };
      },
    },
  });
  await direct.createCampaign("target-account", campaignFixture());
  assert.equal(directBody.is_skadnetwork_attribution, true);
  assert.deepEqual(directBody.promoted_object, promotedObject);

  let draftBody;
  const draft = new DraftWriter({
    state: new AdReplicaState(),
    sessionService: { getDraftApplicationId: () => "app" },
    draftRecovery: {
      createDraftFragmentWithRecovery: async (_draftId, body) => {
        draftBody = body;
        return { id: "fragment", ad_object_id: "draft-campaign" };
      },
    },
  });
  await draft.createCampaignDraft(
    "target-account",
    "draft",
    campaignFixture(),
  );
  const fields = new Map(
    draftBody.values.map((item) => [item.field, item.new_value]),
  );
  assert.equal(fields.get("is_skadnetwork_attribution"), true);
  assert.deepEqual(fields.get("promoted_object"), promotedObject);
});
