import assert from "node:assert/strict";
import test from "node:test";
import {
  pilotPublicContent,
  pilotRobotsRules,
} from "./pilot-public-content.ts";

test("the unapproved pilot surface defaults every acquisition path off", () => {
  assert.equal(pilotPublicContent.status, "private-pilot-preparation");
  assert.equal(pilotPublicContent.bookingEnabled, false);
  assert.equal(pilotPublicContent.formsEnabled, false);
  assert.equal(pilotPublicContent.analyticsEnabled, false);
  assert.equal(pilotPublicContent.indexingEnabled, false);
  assert.deepEqual(pilotPublicContent.publishedServices, []);
  assert.deepEqual(pilotPublicContent.publishedServiceAreas, []);
  assert.deepEqual(pilotPublicContent.appStoreLinks, []);
});

test("robots allow crawlers to read the noindex page metadata", () => {
  assert.equal(pilotPublicContent.indexingEnabled, false);
  assert.deepEqual(pilotRobotsRules(), {
    userAgent: "*",
    allow: "/",
  });
});
