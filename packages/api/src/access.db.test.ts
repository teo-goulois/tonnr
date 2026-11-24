import { call, isLazy, isProcedure, lazy, unlazy } from "@orpc/server";
import type { Session } from "@repo/auth";
import { testForecasts } from "@repo/conditions/forecasts/testing";

import { testPlaces, testVerification } from "./testing";
import {
  apiKey,
  apiUsage,
  developer,
  errorReportPause,
  operator,
  operatorAction,
  visitorClosure,
} from "@repo/db/schema/access";
import { user } from "@repo/db/schema/auth";
import { providerCalls } from "@repo/db/schema/forecasts";
import { workerProcess } from "@repo/db/schema/instance";
import { spot, surfBreak, surfBreakListing } from "@repo/db/schema/spots";
import { createTestDatabase, TEST_DATABASE_URL } from "@repo/db/testing";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { Context } from "./context";
import { publicProcedure } from "./index";
import { procedureName } from "./procedures";
import { appRouter, v1Router } from "./routers/index";
import { createUsage, type Usage } from "./usage";
import { STRONG_DEMAND_AT } from "./visitors";

const KEY = /^key_[A-Za-z0-9_-]{43}$/;
const AT = new Date("2026-10-09T08:00:00Z");
// Where a request says it comes from: the admin app, the web app, or the API's own pages.
const ADMIN = "https://admin.example.org";
const WEB = "https://app.example.org";

type Named = [name: string, procedure: never];

// Every procedure of a router, with its path. None of them is named here: a procedure added
// later is checked without anyone thinking of it. A part of the router that is loaded only when
// it is called is loaded here, so that it hides nothing.
async function proceduresOf(router: object, path: string[] = []): Promise<Named[]> {
  const found: Named[] = [];
  for (const [key, value] of Object.entries(router)) {
    const node: object = isLazy(value) ? (await unlazy(value)).default : value;
    if (isProcedure(node)) found.push([[...path, key].join("."), node as never]);
    else found.push(...(await proceduresOf(node, [...path, key])));
  }
  return found;
}

const everyProcedure = await proceduresOf(appRouter);
const everyName = everyProcedure.map(([name]) => name);

// The procedures a key may call: the data everyone shares. Each is named, so that a new
// procedure answers a key only once someone adds it here on purpose.
// The procedures that answer anyone: the two health checks, what the link of an alert mail
// does, which carries a key of its own (decision 031), what opens the link of a shared list,
// which is its own key too (decision 035), and what says whether the instance answers the
// visitors of its web app (decision 039).
const ANSWERS_ANYONE = [
  "healthCheck",
  "v1.instance.health",
  "v1.alerts.mailOff",
  "v1.alerts.mailOffPage",
  "v1.shared.open",
  "v1.visitors.get",
  // Whether the web app sends error reports, which it asks before it sends one: decision 054.
  "v1.errorReports.get",
  // Whose link this is, said to whoever was given the link: decision 041.
  "v1.friends.open",
  // The name of a break or a station, said where its short address is shown: decision 056.
  "v1.breaks.named",
  "v1.stations.named",
  // Which builds of its apps for phones the instance answers, which an app asks before it has
  // an account, and while the instance is closed to visitors too: decision 069.
  "v1.clients.get",
];
// A visitor of the web app, who has no account, is answered by the same ones, while the
// instance is open to visitors.
const ANSWERS_A_KEY = [
  "v1.activity.record",
  "v1.breaks.get",
  "v1.breaks.list",
  "v1.breaks.search",
  // How big a break's waves run against the forecast, from the sessions surfed there, as one
  // figure and a count: decision 062.
  "v1.breaks.sizeFactor",
  "v1.forecasts.get",
  // A guide is what everyone reads of a break, with the usernames of who wrote it: decision 041.
  "v1.guides.get",
  "v1.maps.waveHeight",
  // What the public pages of the web app read of the catalogue: decision 057.
  "v1.pages.break",
  "v1.pages.countries",
  "v1.pages.country",
  "v1.pages.region",
  "v1.pages.hubs",
  "v1.pages.listed",
  // The sea at a few places from what is kept, for a phone's widgets: a break and a station are
  // everyone's, and a spot is answered only to whoever reads it elsewhere. Decision 074.
  "v1.places.now",
  // The reports of the waves at a break, which everyone reads: decision 067.
  "v1.reports.list",
  // What a browser counts of the reports it saw: a key is answered, and counts nothing.
  // Decision 068.
  "v1.reports.opened",
  "v1.reports.seen",
  "v1.stations.get",
  "v1.stations.list",
  "v1.stations.readings",
  "v1.tides.extremes",
  "v1.tides.timeline",
  // Webcams at a break, a point, or a spot the caller is allowed to read: decision 082.
  "v1.webcams.forPlace",
  "v1.webcams.inArea",
];
// What a person sends from the pages of the web app, a visitor or an account, and no key or
// link: an idea for whoever makes the product (decision 026). It is named with an account's too.
const ANSWERS_A_PERSON = ["v1.ideas.send"];
const takesASession = everyProcedure.filter(
  ([name]) => !ANSWERS_ANYONE.includes(name) && !ANSWERS_A_KEY.includes(name),
);

// The procedures any account may call with its session: what the account owns.
const ANSWERS_AN_ACCOUNT = [
  // The keyboard's shortcuts, which the web app alone keeps, outside any version: decision 069.
  "preferences.getShortcuts",
  "preferences.saveShortcuts",
  "privateData",
  // An account deletes itself, with its password again or a fresh sign-in: decision 071.
  "v1.account.delete",
  "v1.account.get",
  "v1.account.sendVerification",
  // The assistants an account signed in, and its word taken back: decision 047.
  "v1.agents.disconnect",
  "v1.agents.list",
  // An alert and an account's settings are their owner's alone: decision 031.
  "v1.alerts.create",
  "v1.alerts.delete",
  "v1.alerts.get",
  "v1.alerts.getSettings",
  "v1.alerts.list",
  "v1.alerts.pauseToday",
  "v1.alerts.preview",
  "v1.alerts.update",
  "v1.alerts.updateSettings",
  // The accounts an account blocked are its own: decision 071.
  "v1.blocks.add",
  "v1.blocks.list",
  "v1.blocks.remove",
  // What a member of a developer account reads of it. The door is an account's: who is a
  // member of what is held by each of them, and tested with them.
  "v1.console.breakdown",
  "v1.console.get",
  "v1.console.series",
  // What an account writes of a break, and what it says of what others wrote: decision 041.
  "v1.contributions.confirm",
  "v1.contributions.contest",
  "v1.contributions.mine",
  "v1.contributions.propose",
  "v1.contributions.withdraw",
  "v1.guides.answer",
  "v1.guides.mine",
  ...ANSWERS_A_PERSON,
  // An account's link, and the friends it made: decision 041.
  "v1.friends.accept",
  "v1.friends.get",
  "v1.friends.link",
  "v1.friends.list",
  "v1.friends.remove",
  "v1.friends.renewLink",
  "v1.lists.addBreak",
  "v1.lists.addSpot",
  "v1.lists.addStation",
  "v1.lists.create",
  "v1.lists.delete",
  "v1.lists.leave",
  "v1.lists.list",
  "v1.lists.removeBreak",
  "v1.lists.removeSpot",
  "v1.lists.removeStation",
  "v1.lists.renewShare",
  // Whether the reports at a list's breaks are told to the caller: decision 068.
  "v1.lists.reports",
  "v1.lists.share",
  "v1.lists.unshare",
  "v1.lists.update",
  "v1.lists.view",
  "v1.notifications.list",
  "v1.notifications.markRead",
  // What an account was told of the reports at the breaks it keeps: decision 068.
  "v1.reportNotices.list",
  "v1.reportNotices.markRead",
  "v1.places.search",
  // An account's units and density, which every app reads (decisions 033 and 061), and what it
  // looked at last, its own to read and to clear (decision 042).
  "v1.preferences.clearRecents",
  "v1.preferences.getDisplay",
  "v1.preferences.getRecents",
  "v1.preferences.getUnits",
  "v1.preferences.saveDisplay",
  "v1.preferences.saveRecent",
  "v1.preferences.saveUnits",
  // What an account said of itself as a surfer is its own: decision 063.
  "v1.profile.get",
  "v1.profile.putOff",
  "v1.profile.save",
  // The photos and the videos of an account's sessions are its own: decision 066.
  "v1.media.discard",
  "v1.media.prepare",
  "v1.media.sessions",
  "v1.media.status",
  "v1.media.uploaded",
  // What an account sends of the waves at a break, deletes, or flags: decision 067.
  "v1.reports.create",
  "v1.reports.delete",
  "v1.reports.flag",
  // The browsers an account's alerts are pushed to are its own: decision 031, "Push". So are
  // the phones: decision 072.
  "v1.push.activityEnded",
  "v1.push.activityStarted",
  "v1.push.devices",
  "v1.push.forget",
  "v1.push.forgetApp",
  "v1.push.key",
  "v1.push.registerApp",
  "v1.push.remove",
  "v1.push.renew",
  "v1.push.renewApp",
  "v1.push.subscribe",
  // An account's log of its sessions is its own: decision 043.
  "v1.sessions.create",
  "v1.sessions.delete",
  "v1.sessions.get",
  "v1.sessions.list",
  "v1.sessions.recap",
  "v1.sessions.update",
  // Keeping the list a link opens takes an account: decision 035.
  "v1.shared.join",
  // A spot is its owner's alone, and so is what they ask of it: decision 034.
  "v1.spots.cancelPublication",
  "v1.spots.create",
  "v1.spots.delete",
  "v1.spots.get",
  "v1.spots.list",
  "v1.spots.requestPublication",
  "v1.spots.update",
];
// The procedures that take an operator's session, from the web app as well: what the instance
// keeps to its operator. None does since decision 024 gave the catalogue every break.
const ANSWERS_AN_OPERATOR: string[] = [];
// Every other procedure runs the instance, and takes an operator's session from the admin's
// site. None is named: a procedure added later is held to that until someone names it above.
const named = [...ANSWERS_ANYONE, ...ANSWERS_A_KEY, ...ANSWERS_AN_ACCOUNT, ...ANSWERS_AN_OPERATOR];
const runsTheInstance = everyProcedure.filter(([name]) => !named.includes(name));
const keptFromAnAccount = everyProcedure.filter(
  ([name]) =>
    !ANSWERS_ANYONE.includes(name) && ![...ANSWERS_A_KEY, ...ANSWERS_AN_ACCOUNT].includes(name),
);
// What a procedure does with a caller it accepts and no input: it answers, or refuses the input.
const PAST_THE_DOOR = ["answered", "BAD_REQUEST", "NOT_FOUND"];

const wait = (milliseconds: number) =>
  new Promise<"waiting">((resolve) => setTimeout(() => resolve("waiting"), milliseconds));

describe.skipIf(!TEST_DATABASE_URL)("who the API answers", () => {
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let usage: Usage;
  // No test asks the forecast provider: a function stands for it.
  const { forecasts } = testForecasts();

  beforeAll(async () => {
    database = await createTestDatabase();
    // Counted in memory, and written only when a test asks.
    usage = createUsage(database.db, { every: null });
  });
  afterAll(() => database?.drop());
  beforeEach(async () => {
    const { db } = database;
    await db.delete(surfBreak);
    // Their keys and their counts go with the developer accounts.
    await db.delete(developer);
    // Their spots, keys and operator rows go with the accounts.
    await db.delete(user);
    // An instance answers the visitors of its web app until an operator closes it to them.
    await db.delete(visitorClosure);
    // And sends the web app's error reports until one turns them off.
    await db.delete(errorReportPause);
    await db.delete(operatorAction);
    // Nor has the instance asked its forecast provider anything today.
    await db.delete(providerCalls);
    await db.insert(user).values([
      { id: "owner", name: "Owner", email: "owner@example.org" },
      { id: "second", name: "Second", email: "second@example.org" },
      { id: "visitor", name: "Visitor", email: "visitor@example.org" },
    ]);
    await db.insert(operator).values([{ userId: "owner" }, { userId: "second" }]);
  });

  // A session as the sign-in library gives it, for one of the accounts above.
  function sessionOf(id: string): Session {
    const account = { id, name: id, email: `${id}@example.org`, emailVerified: false, image: null };
    const session = { id: `session-${id}`, userId: id, token: `token-${id}`, expiresAt: AT };
    const dates = { createdAt: AT, updatedAt: AT };
    return {
      user: { ...account, ...dates },
      session: { ...session, ...dates, ipAddress: null, userAgent: null },
    } as Session;
  }
  // A request comes from the admin's site unless a test says otherwise.
  type By = { session?: string; authorization?: string; site?: string | null };
  const context = (by: By = {}): Context => ({
    db: database.db,
    session: by.session ? sessionOf(by.session) : null,
    authorization: by.authorization ?? null,
    site: by.site === undefined ? ADMIN : by.site,
    adminSites: [ADMIN],
    usage,
    server: { startedAt: AT, webOrigin: WEB },
    forecasts,
    places: testPlaces().places,
    // An instance that sends no mail: no test sends one.
    verification: testVerification(database.db, { on: false }).verification,
    reply: {},
  });
  const bySession = (id: string, site?: string | null) => ({
    context: context({ session: id, site }),
  });
  const byKey = (key: string) => ({ context: context({ authorization: `Bearer ${key}` }) });
  // Made when a test runs: the database is not there before.
  const anonymous = () => ({ context: context() });
  // A request that names no one, from the site it says it comes from: the web app's is a
  // visitor's.
  const fromSite = (site: string | null) => ({ context: context({ site }) });
  const openToVisitors = (open: boolean, by = "owner") =>
    call(v1Router.visitors.update, { open }, bySession(by));

  const makeDeveloper = (name = "a developer", callsPerHour: number | null = null) =>
    call(v1Router.developers.create, { name, callsPerHour }, bySession("owner"));
  // A key of a developer account made for it, unless the test names one.
  const makeKey = async (by = "owner", name = "a program", developerId?: string) =>
    call(
      v1Router.keys.create,
      { name, developerId: developerId ?? (await makeDeveloper()).id },
      bySession(by),
    );
  const stations = (options: { context: Context }) => call(v1Router.stations.list, {}, options);
  const refusal = (code: string) => expect.objectContaining({ code });

  describe("without a caller", () => {
    it("answers the health check", async () => {
      expect(await call(appRouter.healthCheck, undefined, anonymous())).toBe("OK");
    });

    it("says since when the API and the worker run, and nothing else of the instance", async () => {
      const { db } = database;
      await db.delete(workerProcess);
      expect(await call(v1Router.instance.health, undefined, anonymous())).toEqual({
        at: expect.any(Date),
        // A program that runs from its sources does not know its commit.
        api: { startedAt: new Date("2026-10-09T08:00:00Z"), revision: null },
        worker: null,
      });

      // The worker that started last is the one a deployment started. An answer is kept a few
      // seconds: the next call is made as if they had passed.
      await db.insert(workerProcess).values([
        {
          id: "before",
          startedAt: sql`now() - interval '2 hours'`,
          readyAt: sql`now() - interval '2 hours'`,
          seenAt: sql`now() - interval '1 hour'`,
        },
        {
          id: "after",
          startedAt: sql`now() - interval '5 minutes'`,
          readyAt: null,
          seenAt: sql`now() - interval '10 seconds'`,
          revision: "b".repeat(40),
        },
      ]);
      const later = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 10_000);
      const built = anonymous();
      built.context.server = { ...built.context.server, revision: "a".repeat(40) };
      const { api, worker } = await call(v1Router.instance.health, undefined, built);
      later.mockRestore();
      // Each says the commit its image was built from.
      expect(api.revision).toBe("a".repeat(40));
      expect(worker).toMatchObject({ readyAt: null, running: true, revision: "b".repeat(40) });
      expect(Date.now() - worker!.startedAt.getTime()).toBeLessThan(10 * 60 * 1000);
      await db.delete(workerProcess);
    });

    it.each(everyProcedure.filter(([name]) => !ANSWERS_ANYONE.includes(name)))(
      "refuses %s",
      async (_, procedure) => {
        await expect(call(procedure, undefined as never, anonymous())).rejects.toEqual(
          refusal("UNAUTHORIZED"),
        );
      },
    );

    it("checks every procedure there is", () => {
      expect(everyProcedure.length).toBeGreaterThan(30);
      expect(everyName).toContain("v1.stations.list");
    });

    it("finds the procedures of a part of the router that loads late", async () => {
      const late = lazy(async () => ({
        default: { deep: { open: publicProcedure.handler(() => "open") } },
      }));

      expect((await proceduresOf({ early: {}, late })).map(([name]) => name)).toEqual([
        "late.deep.open",
      ]);
    });
  });

  describe("with a session", () => {
    it("answers any account with the data everyone shares", async () => {
      expect(await stations(bySession("visitor"))).toEqual({ stations: [] });
      expect(await call(v1Router.breaks.list, {}, bySession("visitor"))).toEqual({
        breaks: [],
        next: null,
      });
    });

    it("tells an account who it is, and whether it runs the instance", async () => {
      expect(await call(v1Router.account.get, undefined, bySession("owner"))).toEqual({
        id: "owner",
        name: "owner",
        username: null,
        email: "owner@example.org",
        isOperator: true,
        emailVerified: false,
        checksAddresses: false,
        hasPassword: false,
        signsInWith: [],
      });
      expect(await call(v1Router.account.get, undefined, bySession("visitor"))).toMatchObject({
        id: "visitor",
        isOperator: false,
      });
    });
  });

  describe("with the session of an account that is no operator", () => {
    it.each(everyProcedure.filter(([name]) => ANSWERS_AN_ACCOUNT.includes(name)))(
      "gets past the door of %s, from the web app",
      async (_, procedure) => {
        const outcome = await call(procedure, undefined as never, bySession("visitor", WEB)).then(
          () => "answered",
          (error: { code?: string }) => error.code,
        );
        expect(PAST_THE_DOOR).toContain(outcome);
      },
    );

    it.each(keptFromAnAccount)("is refused %s, from the admin's site too", async (_, procedure) => {
      for (const site of [ADMIN, WEB]) {
        await expect(
          call(procedure, undefined as never, bySession("visitor", site)),
        ).rejects.toEqual(refusal("FORBIDDEN"));
      }
    });

    it("is named for every procedure it may call", () => {
      const all = [...ANSWERS_AN_ACCOUNT, ...ANSWERS_AN_OPERATOR];
      expect(all.filter((name) => !everyName.includes(name))).toEqual([]);
    });
  });

  describe("with the session of an operator", () => {
    it.each(everyProcedure.filter(([name]) => ANSWERS_AN_OPERATOR.includes(name)))(
      "gets past the door of %s, from the web app",
      async (_, procedure) => {
        const outcome = await call(procedure, undefined as never, bySession("owner", WEB)).then(
          () => "answered",
          (error: { code?: string }) => error.code,
        );
        expect(PAST_THE_DOOR).toContain(outcome);
      },
    );

    it("finds what runs the instance, and nothing that a later change left unnamed by mistake", () => {
      expect(runsTheInstance.map(([name]) => name)).toEqual([
        "v1.accounts.list",
        "v1.accounts.get",
        "v1.accounts.signOut",
        "v1.accounts.update",
        "v1.accounts.removeUsername",
        "v1.actions.list",
        "v1.candidates.list",
        "v1.candidates.get",
        "v1.candidates.image",
        "v1.candidates.add",
        "v1.candidates.merge",
        "v1.candidates.ignore",
        "v1.candidates.later",
        "v1.candidates.reopen",
        "v1.catalogue.map",
        "v1.catalogue.get",
        "v1.catalogue.update",
        "v1.catalogue.merge",
        "v1.catalogue.remove",
        "v1.developers.list",
        "v1.developers.create",
        "v1.developers.update",
        "v1.developers.delete",
        "v1.developers.members",
        "v1.developers.addMember",
        "v1.developers.removeMember",
        "v1.errorReports.update",
        "v1.instance.overview",
        "v1.instance.state",
        "v1.keys.list",
        "v1.keys.create",
        "v1.keys.revoke",
        "v1.media.uploads",
        "v1.privateCatalogue.summary",
        "v1.privateCatalogue.records",
        "v1.privateCatalogue.record",
        "v1.privateCatalogue.claims",
        "v1.privateCatalogue.resources",
        "v1.privateCatalogue.snapshot",
        "v1.publications.list",
        "v1.publications.accept",
        "v1.publications.refuse",
        "v1.reports.waiting",
        "v1.reports.review",
        "v1.reports.decide",
        "v1.reviews.list",
        "v1.reviews.accept",
        "v1.reviews.refuse",
        "v1.reviews.keep",
        "v1.usage.series",
        "v1.usage.breakdown",
        "v1.visitors.update",
      ]);
    });

    it.each(runsTheInstance)(
      "gets past the door of %s from the admin's site",
      async (_, procedure) => {
        const outcome = await call(procedure, undefined as never, bySession("owner", ADMIN)).then(
          () => "answered",
          (error: { code?: string }) => error.code,
        );
        expect(PAST_THE_DOOR).toContain(outcome);
      },
    );

    it.each(runsTheInstance)(
      "is refused %s from the web app, from a site it does not know, and from none",
      async (_, procedure) => {
        // `null` in words is what a page without an origin of its own sends.
        for (const site of [WEB, "https://elsewhere.example", "null", `${ADMIN}.example`, null]) {
          await expect(
            call(procedure, undefined as never, bySession("owner", site)),
          ).rejects.toEqual(refusal("FORBIDDEN"));
        }
      },
    );

    it("makes nothing and changes nothing from the web app", async () => {
      const made = await makeDeveloper();
      const fromWeb = bySession("owner", WEB);

      await expect(
        call(v1Router.keys.create, { name: "mine", developerId: made.id }, fromWeb),
      ).rejects.toEqual(refusal("FORBIDDEN"));
      await expect(
        call(v1Router.developers.update, { id: made.id, suspended: true }, fromWeb),
      ).rejects.toEqual(refusal("FORBIDDEN"));
      await expect(call(v1Router.developers.delete, { id: made.id }, fromWeb)).rejects.toEqual(
        refusal("FORBIDDEN"),
      );

      expect(await database.db.select().from(apiKey)).toEqual([]);
      expect(await database.db.select().from(developer)).toMatchObject([
        { id: made.id, suspendedAt: null },
      ]);
    });
  });

  describe("a visitor of the web app, who has no account", () => {
    // The map's procedure takes no input, so calling it would ask the forecast provider.
    it.each(
      everyProcedure.filter(([name]) => ANSWERS_A_KEY.includes(name) && !name.includes("maps")),
    )("gets past the door of %s", async (_, procedure) => {
      const outcome = await call(procedure, undefined as never, fromSite(WEB)).then(
        () => "answered",
        (error: { code?: string }) => error.code,
      );
      expect(["answered", "BAD_REQUEST"]).toContain(outcome);
    });

    it.each(takesASession.filter(([name]) => !ANSWERS_A_PERSON.includes(name)))(
      "is refused %s, which takes a session",
      async (_, procedure) => {
        await expect(call(procedure, undefined as never, fromSite(WEB))).rejects.toEqual(
          refusal("UNAUTHORIZED"),
        );
      },
    );

    it.each(everyProcedure.filter(([name]) => ANSWERS_A_PERSON.includes(name)))(
      "gets past the door of %s, which a person sends",
      async (_, procedure) => {
        await expect(call(procedure, undefined as never, fromSite(WEB))).rejects.toMatchObject({
          code: "BAD_REQUEST",
        });
      },
    );

    it("is whoever comes from the web app, and from no other site", async () => {
      expect(await stations(fromSite(WEB))).toEqual({ stations: [] });

      // `null` in words is what a page without an origin of its own sends.
      for (const site of [ADMIN, "https://elsewhere.example", "null", `${WEB}.example`, null]) {
        const refused = await stations(fromSite(site)).catch((error: unknown) => error);
        expect(refused).toMatchObject({ code: "UNAUTHORIZED" });
        // The instance is open: nothing says that an account would be let in where they are not.
        expect(refused).not.toHaveProperty("data.visitors");
      }
    });

    it("is answered no more once an operator closes the instance, and is told why", async () => {
      expect(await call(v1Router.visitors.get, undefined, fromSite(WEB))).toEqual({ open: true });

      expect(await openToVisitors(false)).toEqual({
        open: false,
        closedAt: expect.any(Date),
        busy: false,
      });

      await expect(stations(fromSite(WEB))).rejects.toMatchObject({
        code: "UNAUTHORIZED",
        data: { visitors: "closed" },
      });
      // Asked from anywhere, with no name: the web app asks before it draws the map.
      for (const site of [WEB, null]) {
        expect(await call(v1Router.visitors.get, undefined, fromSite(site))).toEqual({
          open: false,
        });
      }
    });

    it("leaves an account, a key and a shared list's reader as they were", async () => {
      const { key } = await makeKey();
      await openToVisitors(false);

      expect(await stations(bySession("visitor", WEB))).toEqual({ stations: [] });
      expect(await stations(byKey(key))).toEqual({ stations: [] });
    });

    it("is answered again once the instance is opened", async () => {
      await openToVisitors(false);

      expect(await openToVisitors(true, "second")).toEqual({
        open: true,
        closedAt: null,
        busy: false,
      });
      expect(await stations(fromSite(WEB))).toEqual({ stations: [] });
    });

    it("records who closed the instance and who opened it, once for each change", async () => {
      await openToVisitors(true);
      await openToVisitors(false);
      const { closedAt } = await openToVisitors(false, "second");
      await openToVisitors(true, "second");
      await openToVisitors(true);

      const done = await database.db.select().from(operatorAction).orderBy(operatorAction.at);
      expect(done.map((action) => [action.action, action.operatorId])).toEqual([
        ["visitors.close", "owner"],
        ["visitors.open", "second"],
      ]);
      // Closed twice, it is closed since the first time.
      expect(closedAt).toEqual(done[0]?.at);
    });

    it("tells the operator since when the instance is closed", async () => {
      const before = await call(v1Router.instance.state, undefined, bySession("owner"));
      expect(before.visitors).toEqual({ closedAt: null, busy: false, closesAt: 2000 });

      const { closedAt } = await openToVisitors(false);
      const after = await call(v1Router.instance.state, undefined, bySession("owner"));
      expect(after.visitors).toEqual({ closedAt, busy: false, closesAt: 2000 });
    });

    describe("while demand is strong", () => {
      // What the instance counted of its requests to the forecast provider, in a bucket, in the
      // day that holds the present moment or in one before.
      const counted = (bucket: string, calls: number, daysAgo = 0) =>
        database.db.insert(providerCalls).values({
          provider: "open-meteo",
          bucket,
          start: sql`date_trunc('day', now(), 'UTC') - make_interval(days => ${daysAgo})`,
          calls,
        });

      it("is four fifths of the day's requests for the people who look", () => {
        expect(STRONG_DEMAND_AT).toBe(2000);
      });

      it("is answered up to it, and no more from it on, with no operator", async () => {
        await counted("day:people", STRONG_DEMAND_AT - 1);
        expect(await stations(fromSite(WEB))).toEqual({ stations: [] });
        expect(await call(v1Router.visitors.get, undefined, fromSite(WEB))).toEqual({
          open: true,
        });

        await database.db.update(providerCalls).set({ calls: STRONG_DEMAND_AT });
        await expect(stations(fromSite(WEB))).rejects.toMatchObject({
          code: "UNAUTHORIZED",
          data: { visitors: "closed" },
        });
        expect(await call(v1Router.visitors.get, undefined, fromSite(null))).toEqual({
          open: false,
        });
        // Nobody closed it, and nothing is recorded: it opens again by itself.
        expect(await database.db.select().from(visitorClosure)).toEqual([]);
        expect(await database.db.select().from(operatorAction)).toEqual([]);
      });

      it("leaves an account and a key as they were", async () => {
        const { key } = await makeKey();
        await counted("day:people", STRONG_DEMAND_AT);

        expect(await stations(bySession("visitor", WEB))).toEqual({ stations: [] });
        expect(await stations(byKey(key))).toEqual({ stations: [] });
      });

      it("is not what the alerts asked, nor what was asked the day before", async () => {
        await counted("day:alerts", 2500);
        await counted("hour", 4000);
        await counted("day:people", 2500, 1);

        expect(await stations(fromSite(WEB))).toEqual({ stations: [] });
      });

      it("tells the operator, who opens the instance and finds it closed still", async () => {
        await counted("day:people", STRONG_DEMAND_AT);

        const state = await call(v1Router.instance.state, undefined, bySession("owner"));
        expect(state.visitors).toEqual({ closedAt: null, busy: true, closesAt: 2000 });
        expect(await openToVisitors(true)).toEqual({ open: false, closedAt: null, busy: true });

        // Closed by an operator as well, it stays closed when the day turns.
        const closed = await openToVisitors(false);
        expect(closed).toEqual({ open: false, closedAt: expect.any(Date), busy: true });
        await database.db.delete(providerCalls);
        await expect(stations(fromSite(WEB))).rejects.toMatchObject({ code: "UNAUTHORIZED" });
      });
    });

    it("is counted apart from a request that comes from nowhere", async () => {
      await usage.flush();
      await database.db.delete(apiUsage);

      await stations(fromSite(WEB));
      await openToVisitors(false);
      await stations(fromSite(WEB)).catch(() => {});
      await stations(fromSite(null)).catch(() => {});
      await usage.flush();

      const counted = await database.db.select().from(apiUsage);
      expect(
        counted
          .filter((row) => row.procedure === "v1.stations.list")
          .map(({ via, outcome, calls }) => ({ via, outcome, calls }))
          .sort((a, b) => `${a.via}${a.outcome}`.localeCompare(`${b.via}${b.outcome}`)),
      ).toEqual([
        { via: "none", outcome: "refused", calls: 1 },
        { via: "visitor", outcome: "answered", calls: 1 },
        { via: "visitor", outcome: "refused", calls: 1 },
      ]);
    });
  });

  describe("the web app's error reports", () => {
    const turn = (on: boolean, by = "owner") =>
      call(v1Router.errorReports.update, { on }, bySession(by));

    it("are on until an operator turns them off, and say so to anyone", async () => {
      expect(await call(v1Router.errorReports.get, undefined, fromSite(WEB))).toEqual({
        on: true,
      });
      const { pausedAt } = await turn(false);
      expect(pausedAt).toBeInstanceOf(Date);
      expect(await call(v1Router.errorReports.get, undefined, fromSite(null))).toEqual({
        on: false,
      });
      expect(await turn(true, "second")).toEqual({ pausedAt: null });
      expect(await call(v1Router.errorReports.get, undefined, anonymous())).toEqual({ on: true });
    });

    it("records who turned them off and on, once for each change", async () => {
      await turn(true);
      const first = await turn(false);
      const again = await turn(false, "second");
      await turn(true, "second");
      await turn(true);

      const done = await database.db.select().from(operatorAction).orderBy(operatorAction.at);
      expect(done.map((action) => [action.action, action.operatorId])).toEqual([
        ["errors.off", "owner"],
        ["errors.on", "second"],
      ]);
      // Off twice, they are off since the first time.
      expect(again.pausedAt).toEqual(first.pausedAt);
    });

    it("tell the operator since when they are off", async () => {
      const before = await call(v1Router.instance.state, undefined, bySession("owner"));
      expect(before.errorReports).toEqual({ pausedAt: null });

      const { pausedAt } = await turn(false);
      const after = await call(v1Router.instance.state, undefined, bySession("owner"));
      expect(after.errorReports).toEqual({ pausedAt });
    });
  });

  describe("a procedure's name", () => {
    it("is its place in the router, for every procedure", () => {
      for (const [name, procedure] of everyProcedure) expect(procedureName(procedure)).toBe(name);
    });
  });

  describe("with a key", () => {
    it("answers with the data everyone shares", async () => {
      const { key } = await makeKey();

      expect(await stations(byKey(key))).toEqual({ stations: [] });
      expect(await stations({ context: context({ authorization: `bearer ${key}` }) })).toEqual({
        stations: [],
      });
    });

    it.each(takesASession)("is refused %s, which takes a session", async (_, procedure) => {
      const { key } = await makeKey();

      await expect(call(procedure, undefined as never, byKey(key))).rejects.toEqual(
        refusal("FORBIDDEN"),
      );
    });

    it("is named for every procedure it may call", () => {
      expect(ANSWERS_A_KEY.filter((name) => !everyName.includes(name))).toEqual([]);
    });

    // The map's procedure takes no input, so calling it would ask the forecast provider.
    it.each(
      everyProcedure.filter(([name]) => ANSWERS_A_KEY.includes(name) && !name.includes("maps")),
    )("gets past the door of %s", async (_, procedure) => {
      const { key } = await makeKey();

      // No input is given: the procedure refuses that, or answers if it asks for none.
      const outcome = await call(procedure, undefined as never, byKey(key)).then(
        () => "answered",
        (error: { code?: string }) => error.code,
      );
      expect(["answered", "BAD_REQUEST"]).toContain(outcome);
    });

    it("is refused there even with the session of its maker beside it", async () => {
      const { key } = await makeKey();
      const both = { context: context({ session: "owner", authorization: `Bearer ${key}` }) };

      await expect(call(v1Router.keys.list, {}, both)).rejects.toEqual(refusal("FORBIDDEN"));
    });

    it("reads no spot, its maker's either", async () => {
      await database.db
        .insert(spot)
        .values({ id: "kept", userId: "owner", name: "Kept", latitude: 48, longitude: -4.5 });
      const { key } = await makeKey();

      // Alone, or with its maker's session beside it: a key is judged as a key.
      const both = { context: context({ session: "owner", authorization: `Bearer ${key}` }) };
      for (const caller of [byKey(key), both]) {
        await expect(call(v1Router.spots.get, { id: "kept" }, caller)).rejects.toEqual(
          refusal("FORBIDDEN"),
        );
        // Nor the sea there: a spot the caller does not read is left out (decision 074).
        expect(await call(v1Router.places.now, { spotIds: ["kept"] }, caller)).toMatchObject({
          places: [],
        });
      }
      expect(await call(v1Router.spots.get, { id: "kept" }, bySession("owner"))).toMatchObject({
        name: "Kept",
      });
    });

    it.each([
      ["a key nobody made", `Bearer key_${"a".repeat(43)}`],
      ["a key cut short", `Bearer key_${"a".repeat(42)}`],
      ["a key with a character no key has", `Bearer key_${"a".repeat(42)}!`],
      ["a key without its scheme", `key_${"a".repeat(43)}`],
      ["another scheme", "Basic b3duZXI6cGFzc3dvcmQ="],
      ["two keys", `Bearer key_${"a".repeat(43)} key_${"b".repeat(43)}`],
      ["a space after the key", `Bearer key_${"a".repeat(43)} `],
      ["two spaces before the key", `Bearer  key_${"a".repeat(43)}`],
      ["a session's token", "Bearer token-owner"],
      ["nothing after the scheme", "Bearer "],
      ["an empty header", ""],
      ["a header too long to be read", `Bearer ${"a".repeat(4000)}`],
    ])("refuses %s, and does not fall back on the session", async (_, authorization) => {
      await expect(stations({ context: context({ authorization }) })).rejects.toEqual(
        refusal("UNAUTHORIZED"),
      );
      await expect(
        stations({ context: context({ session: "owner", authorization }) }),
      ).rejects.toEqual(refusal("UNAUTHORIZED"));
      await expect(
        call(v1Router.lists.list, undefined, {
          context: context({ session: "owner", authorization }),
        }),
      ).rejects.toEqual(refusal("UNAUTHORIZED"));
    });

    it("stops working once revoked, for good", async () => {
      const made = await makeKey();
      await call(v1Router.keys.revoke, { id: made.id }, bySession("owner"));

      await expect(stations(byKey(made.key))).rejects.toEqual(refusal("UNAUTHORIZED"));
      await expect(call(v1Router.keys.revoke, { id: made.id }, bySession("owner"))).rejects.toEqual(
        refusal("NOT_FOUND"),
      );
    });

    it("stops working when its maker is no longer an operator", async () => {
      const { key } = await makeKey();
      await database.db.delete(operator).where(eq(operator.userId, "owner"));

      await expect(stations(byKey(key))).rejects.toEqual(refusal("UNAUTHORIZED"));
    });

    it("stops working when its maker's account is deleted", async () => {
      const { key } = await makeKey("second");
      await database.db.delete(user).where(eq(user.id, "second"));

      await expect(stations(byKey(key))).rejects.toEqual(refusal("UNAUTHORIZED"));
      expect(await database.db.select().from(apiKey)).toEqual([]);
    });
  });

  describe("the keys", () => {
    it("gives a key once, and stores only its hash", async () => {
      const made = await makeKey("owner", "  the tide clock ");

      expect(made).toEqual({
        id: expect.any(String),
        name: "the tide clock",
        prefix: made.key.slice(0, 8),
        developerId: expect.any(String),
        key: expect.stringMatching(KEY),
        createdAt: expect.any(Date),
        lastUsedAt: null,
        revokedAt: null,
      });
      const [stored] = await database.db.select().from(apiKey);
      expect(stored).toMatchObject({
        id: made.id,
        userId: "owner",
        developerId: made.developerId,
        prefix: made.prefix,
      });
      expect(stored?.keyHash).toMatch(/^[0-9a-f]{64}$/);
      expect(JSON.stringify(stored)).not.toContain(made.key);
      expect(JSON.stringify(stored)).not.toContain(made.key.slice(8));
    });

    it("makes no key for an operator whose rights are being taken away", async () => {
      const held = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      // Another connection holds the operator's row, then deletes it, as `job operator-remove` does.
      const removing = database.db.transaction(async (tx) => {
        await tx.select().from(operator).where(eq(operator.userId, "owner")).for("update");
        held.resolve();
        await release.promise;
        await tx.delete(operator).where(eq(operator.userId, "owner"));
      });
      await held.promise;

      const making = makeKey().then(
        () => "made",
        (error: { code?: string }) => error.code,
      );
      expect(await Promise.race([making, wait(300)])).toBe("waiting");
      release.resolve();
      await removing;

      expect(await making).toBe("FORBIDDEN");
      expect(await database.db.select().from(apiKey)).toEqual([]);
    });

    it("refuses a name with a character that is not one", async () => {
      const { id: developerId } = await makeDeveloper();
      for (const name of ["bad\u0000name", "two\nlines", "bell\u0007"]) {
        await expect(
          call(v1Router.keys.create, { name, developerId }, bySession("owner")),
        ).rejects.toEqual(refusal("BAD_REQUEST"));
      }
    });

    it("makes a key unlike any other", async () => {
      const keys = await Promise.all([makeKey(), makeKey(), makeKey()]);

      expect(new Set(keys.map((made) => made.key)).size).toBe(3);
    });

    it("lists to an operator the keys of the instance, another operator's too, without the keys", async () => {
      const first = await makeKey("owner", "first");
      const second = await makeKey("owner", "second");
      await makeKey("second", "someone else's");

      const { keys } = await call(v1Router.keys.list, {}, bySession("owner"));

      expect(keys.map((key) => key.name).sort()).toEqual(["first", "second", "someone else's"]);
      expect(JSON.stringify(keys)).not.toContain(first.key);
      expect(JSON.stringify(keys)).not.toContain(second.key.slice(8));
    });

    it("lists the keys of one developer account", async () => {
      const first = await makeKey("owner", "first");
      await makeKey("owner", "of another account");
      await makeKey("second", "second", first.developerId ?? undefined);

      const { keys } = await call(
        v1Router.keys.list,
        { developerId: first.developerId ?? undefined },
        bySession("owner"),
      );

      expect(keys.map((key) => key.name).sort()).toEqual(["first", "second"]);
    });

    it("lets an operator revoke a key another operator made", async () => {
      const theirs = await makeKey("second");

      const revoked = await call(v1Router.keys.revoke, { id: theirs.id }, bySession("owner"));

      expect(revoked).toMatchObject({ id: theirs.id, revokedAt: expect.any(Date) });
      await expect(stations(byKey(theirs.key))).rejects.toEqual(refusal("UNAUTHORIZED"));
    });

    it("makes no key for a developer account that does not exist", async () => {
      await expect(
        call(
          v1Router.keys.create,
          { name: "mine", developerId: crypto.randomUUID() },
          bySession("owner"),
        ),
      ).rejects.toEqual(refusal("NOT_FOUND"));
      expect(await database.db.select().from(apiKey)).toEqual([]);
    });

    it.each([
      [
        "making one",
        () =>
          call(
            v1Router.keys.create,
            { name: "mine", developerId: crypto.randomUUID() },
            bySession("visitor"),
          ),
      ],
      ["listing them", () => call(v1Router.keys.list, {}, bySession("visitor"))],
      [
        "revoking one",
        () => call(v1Router.keys.revoke, { id: crypto.randomUUID() }, bySession("visitor")),
      ],
    ])("refuses an account that is no operator %s", async (_, attempt) => {
      await expect(attempt()).rejects.toEqual(refusal("FORBIDDEN"));
      expect(await database.db.select().from(apiKey)).toEqual([]);
    });

    it("refuses a name that is empty or too long", async () => {
      const { id: developerId } = await makeDeveloper();
      for (const name of ["", "   ", "n".repeat(81)]) {
        await expect(
          call(v1Router.keys.create, { name, developerId }, bySession("owner")),
        ).rejects.toEqual(refusal("BAD_REQUEST"));
      }
    });
  });

  describe("the catalogue of breaks", () => {
    // Invented breaks: no list's data is in the tests.
    const ids = {
      north: "11111111-1111-4111-8111-111111111111",
      south: "22222222-2222-4222-8222-222222222222",
    };
    const unknown = {
      breakTypes: null,
      waveDirections: null,
      bottomTypes: null,
      abilityLevels: null,
      boardTypes: null,
      bestSeasons: null,
      bestTides: null,
      bestSwellDirections: null,
      bestWindDirections: null,
      sizeFactors: null,
      offshoreDirectionDegrees: null,
      waveSizeMeters: null,
    };

    beforeEach(async () => {
      const { db } = database;
      // A listing outlives its break.
      await db.delete(surfBreakListing);
      await db.insert(surfBreak).values([
        {
          id: ids.north,
          slug: ids.north,
          provider: "example",
          providerRef: "a1",
          name: "North jetty",
          latitude: 48,
          longitude: -4.5,
          breakTypes: ["beach", "jetty"],
          waveDirections: ["left"],
          bestSwellDirections: ["W", "WNW"],
          offshoreDirectionDegrees: 90,
          waveSizeMeters: { min: 1, max: 3 },
          location: ["France", "Finistère"],
          timezone: "Europe/Paris",
          description: "A jetty that holds a left.",
          descriptionLanguage: "en",
          sourceUrl: "https://example.org/a1",
          licenseType: "test",
          licenseUrl: "https://example.org/licence",
          attribution: "Test",
        },
        // A break of which only the place is known, from a list that names no source.
        { id: ids.south, slug: ids.south, name: "South reef", latitude: -33.9, longitude: 151.3 },
      ]);
      await db
        .insert(surfBreakListing)
        .values({ list: "example", ref: "a1", breakId: ids.north, details: { crowd: "kept" } });
    });

    it("gives an account and a key each break with what is known of it", async () => {
      const { key } = await makeKey();
      const north = {
        id: ids.north,
        name: "North jetty",
        latitude: 48,
        longitude: -4.5,
        characteristics: {
          ...unknown,
          breakTypes: ["beach", "jetty"],
          waveDirections: ["left"],
          bestSwellDirections: ["W", "WNW"],
          offshoreDirectionDegrees: 90,
          waveSizeMeters: { min: 1, max: 3 },
        },
        location: ["France", "Finistère"],
        timezone: "Europe/Paris",
        page: null,
        description: { text: "A jetty that holds a left.", language: "en" },
        // The row names a list. A public answer does not: decision 079.
        source: { provider: null, url: null, attribution: null, license: null },
      };
      const south = {
        id: ids.south,
        name: "South reef",
        latitude: -33.9,
        longitude: 151.3,
        characteristics: unknown,
        location: null,
        timezone: null,
        page: null,
        description: null,
        source: { provider: null, url: null, attribution: null, license: null },
      };

      for (const caller of [bySession("visitor"), byKey(key)]) {
        expect(await call(v1Router.breaks.list, {}, caller)).toEqual({
          breaks: [north, south],
          next: null,
        });
        expect(await call(v1Router.breaks.get, { id: ids.south }, caller)).toEqual(south);

        const boxed = await call(v1Router.breaks.list, { bbox: "-6,47,-4,49" }, caller);
        expect(boxed.breaks.map((found) => found.id)).toEqual([ids.north]);
        const named = await call(v1Router.breaks.list, { q: "REEF" }, caller);
        expect(named.breaks.map((found) => found.id)).toEqual([ids.south]);

        const first = await call(v1Router.breaks.list, { limit: 1 }, caller);
        expect(first).toMatchObject({ breaks: [{ id: ids.north }], next: ids.north });
        expect(
          await call(v1Router.breaks.list, { limit: 1, after: ids.north }, caller),
        ).toMatchObject({ breaks: [{ id: ids.south }], next: null });
      }
    });

    it("keeps to itself what a list said besides, for every caller", async () => {
      const { key } = await makeKey();

      for (const caller of [bySession("visitor"), bySession("owner"), byKey(key)]) {
        const whole = await call(v1Router.breaks.list, { limit: 2000 }, caller);
        const one = await call(v1Router.breaks.get, { id: ids.north }, caller);
        expect(JSON.stringify([whole, one])).not.toContain("kept");
      }
    });

    it("lets an account make a spot from a break", async () => {
      const made = await call(v1Router.spots.create, { breakId: ids.north }, bySession("visitor"));

      expect(made).toMatchObject({ breakId: ids.north, name: "North jetty", latitude: 48 });
    });
  });
});
