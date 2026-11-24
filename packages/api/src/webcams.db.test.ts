import { call } from "@orpc/server";
import type { Session } from "@repo/auth";
import { testForecasts } from "@repo/conditions/forecasts/testing";
import { operator, operatorAction } from "@repo/db/schema/access";
import { user } from "@repo/db/schema/auth";
import { spot, surfBreak } from "@repo/db/schema/spots";
import { webcam } from "@repo/db/schema/webcams";
import { createTestDatabase, TEST_DATABASE_URL } from "@repo/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Context } from "./context";
import { v1Router } from "./routers/index";
import { testPlaces, testVerification, testWebcams } from "./testing";
import { createUsage, type Usage } from "./usage";

const ADMIN = "https://admin.example.org";
const WEB = "https://app.example.org";

function sessionOf(account: { id: string; email: string; name: string }): Session {
  const now = new Date();
  return {
    session: {
      id: `sess-${account.id}`,
      userId: account.id,
      token: `tok-${account.id}`,
      createdAt: now,
      updatedAt: now,
      expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
      ipAddress: null,
      userAgent: null,
    },
    user: {
      id: account.id,
      email: account.email,
      name: account.name,
      username: null,
      emailVerified: true,
      image: null,
      createdAt: now,
      updatedAt: now,
    },
  };
}

describe.skipIf(!TEST_DATABASE_URL)("webcams router", () => {
  let db: Awaited<ReturnType<typeof createTestDatabase>>["db"];
  let drop: () => Promise<void>;
  let usage: Usage;

  beforeAll(async () => {
    const made = await createTestDatabase();
    db = made.db;
    drop = made.drop;
    usage = createUsage(db);
  });

  afterAll(async () => {
    await usage.stop();
    await drop();
  });

  beforeEach(async () => {
    await db.delete(webcam);
    await db.delete(spot);
    await db.delete(surfBreak);
    await db.delete(operatorAction);
    await db.delete(operator);
    await db.delete(user);
  });

  function contextOf(overrides: Partial<Context> = {}): Context {
    return {
      db,
      session: null,
      authorization: null,
      site: WEB,
      adminSites: [ADMIN],
      usage,
      forecasts: testForecasts().forecasts,
      places: testPlaces().places,
      webcams: testWebcams().webcams,
      verification: testVerification(db).verification,
      reply: {},
      server: { startedAt: new Date(), webOrigin: WEB },
      ...overrides,
    };
  }

  async function seedUsers() {
    const op = { id: "op-1", email: "op@example.org", name: "Operator" };
    const alice = { id: "user-1", email: "alice@example.org", name: "Alice" };
    const bob = { id: "user-2", email: "bob@example.org", name: "Bob" };
    await db.insert(user).values([
      { ...op, emailVerified: true },
      { ...alice, emailVerified: true },
      { ...bob, emailVerified: true },
    ]);
    await db.insert(operator).values({ userId: op.id });
    return { op, alice, bob };
  }

  async function seedBreak(id = "break-biarritz") {
    await db.insert(surfBreak).values({
      id,
      name: "Grande Plage",
      latitude: 43.4832,
      longitude: -1.5586,
      slug: "grande-plage",
      countrySlug: "france",
      regionSlug: "nouvelle-aquitaine",
    });
    return id;
  }

  it("creates, lists, updates, and deletes curated webcams with operator action records", async () => {
    const { op } = await seedUsers();
    const breakId = await seedBreak();
    const adminCtx = contextOf({ session: sessionOf(op), site: ADMIN });

    const yt = await call(
      v1Router.webcams.create,
      {
        breakId,
        name: "Biarritz Live",
        pageUrl: "https://www.youtube.com/watch?v=abcdefghijk",
        latitude: 43.4832,
        longitude: -1.5586,
      },
      { context: adminCtx },
    );
    expect(yt.provider).toBe("youtube");
    expect(yt.mode).toBe("embed");
    expect(yt.embedUrl).toBe(
      "https://www.youtube-nocookie.com/embed/abcdefghijk?rel=0&modestbranding=1",
    );
    expect(yt.breakName).toBe("Grande Plage");

    const gosurf = await call(
      v1Router.webcams.create,
      {
        breakId,
        name: "Biarritz — GoSurf",
        pageUrl: "https://gosurf.fr/webcam/fr/biarritz",
        latitude: 43.4832,
        longitude: -1.5586,
      },
      { context: adminCtx },
    );
    expect(gosurf.provider).toBe("gosurf");
    expect(gosurf.mode).toBe("link");
    expect(gosurf.embedUrl).toBeNull();

    // Refuses framing GoSurf as an embed.
    await expect(
      call(
        v1Router.webcams.create,
        {
          breakId,
          name: "GoSurf Embed Attempt",
          provider: "gosurf",
          mode: "embed",
          pageUrl: "https://gosurf.fr/webcam/fr/biarritz",
          embedUrl: "https://gosurf.fr/webcam/fr/biarritz",
          latitude: 43.4832,
          longitude: -1.5586,
        },
        { context: adminCtx },
      ),
    ).rejects.toThrow();

    const listed = await call(v1Router.webcams.list, {}, { context: adminCtx });
    expect(listed.webcams).toHaveLength(2);

    const hidden = await call(
      v1Router.webcams.update,
      { id: gosurf.id, status: "hidden" },
      { context: adminCtx },
    );
    expect(hidden.status).toBe("hidden");

    await call(v1Router.webcams.remove, { id: yt.id }, { context: adminCtx });
    const actions = await db.select().from(operatorAction);
    expect(actions.map((row) => row.action)).toEqual([
      "webcam.create",
      "webcam.create",
      "webcam.update",
      "webcam.delete",
    ]);
  });

  it("aggregates curated and Windy webcams for breaks and authorized private spots", async () => {
    const { op, alice, bob } = await seedUsers();
    const breakId = await seedBreak();
    const adminCtx = contextOf({ session: sessionOf(op), site: ADMIN });

    await call(
      v1Router.webcams.create,
      {
        breakId,
        name: "Grande Plage — GoSurf",
        pageUrl: "https://gosurf.fr/webcam/fr/biarritz",
        latitude: 43.4832,
        longitude: -1.5586,
      },
      { context: adminCtx },
    );

    const windyStub = testWebcams({
      webcams: [
        {
          webcamId: 501,
          title: "Biarritz Phare",
          status: "active",
          location: { latitude: 43.493, longitude: -1.554 },
          player: { live: "https://webcams.windy.com/webcams/public/embed/player/501/live" },
          urls: { detail: "https://www.windy.com/webcams/501" },
        },
      ],
    });

    const visitorRes = await call(
      v1Router.webcams.forPlace,
      { breakId },
      { context: contextOf({ webcams: windyStub.webcams }) },
    );
    expect(visitorRes.webcams).toHaveLength(2);
    expect(visitorRes.webcams[0]?.provider).toBe("gosurf");
    expect(visitorRes.webcams[0]?.direct).toBe(true);
    expect(visitorRes.webcams[1]?.provider).toBe("windy");
    expect(visitorRes.attribution.windy).toBe(true);

    // Private spot created from the break inherits its curated webcams for its owner alone.
    await db.insert(spot).values({
      id: "spot-alice",
      userId: alice.id,
      breakId,
      name: "Secret Peak",
      latitude: 43.484,
      longitude: -1.559,
    });

    const ownerRes = await call(
      v1Router.webcams.forPlace,
      { spotId: "spot-alice" },
      { context: contextOf({ session: sessionOf(alice), webcams: windyStub.webcams }) },
    );
    expect(ownerRes.webcams).toHaveLength(2);

    // Bob cannot read Alice's private spot's webcams.
    await expect(
      call(
        v1Router.webcams.forPlace,
        { spotId: "spot-alice" },
        { context: contextOf({ session: sessionOf(bob), webcams: windyStub.webcams }) },
      ),
    ).rejects.toThrow();

    // Ensure hidden curated webcams are not returned to callers.
    const [cam] = await db.select().from(webcam).where(eq(webcam.breakId, breakId));
    expect(cam).toBeDefined();
    if (cam) {
      await db.update(webcam).set({ status: "hidden" }).where(eq(webcam.id, cam.id));
    }
    const afterHide = await call(
      v1Router.webcams.forPlace,
      { breakId },
      { context: contextOf({ webcams: windyStub.webcams }) },
    );
    expect(afterHide.webcams.map((item) => item.provider)).toEqual(["windy"]);
  });
});
