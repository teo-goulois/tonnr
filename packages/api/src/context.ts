import type { Session } from "@repo/auth";
import type { AppleRevocation } from "@repo/auth/apple-revocation";
import type { Verification } from "@repo/auth/verification";
import type { Forecasts } from "@repo/conditions/forecasts/forecasts";
import type { Database } from "@repo/db";
import type { Storage } from "@repo/media/storage";

import type { Analytics, AnalyticsRequest } from "./analytics";
import type { Clients } from "./clients";
import type { Ideas } from "./ideas";
import type { Places } from "./places";
import type { PrivateCatalogue } from "./private-catalogue";
import type { Usage, Way } from "./usage";
import type { Webcams } from "./webcams";

export type Context = {
  session: Session | null;
  analytics?: Analytics | undefined;
  analyticsRequest?: AnalyticsRequest | undefined;
  db: Database;
  // The request's Authorization header, where a program gives its API key. Null without one.
  authorization: string | null;
  // The site the request says it comes from, in `Origin` or else in `Referer`. Null when it
  // says none.
  site: string | null;
  // The sites whose pages may run the instance: the admin app's, or the API's own on an
  // instance that has no admin app.
  adminSites: readonly string[];
  // The address the request comes from, as the proxy says it: `clientAddressOf`. It names a
  // visitor for the limits of decision 053, and nothing keeps it. Null when nothing says it.
  address?: string | null;
  // Where the calls are counted.
  usage: Usage;
  // The way the call came in, which it is counted with: the MCP server says `mcp`, and the
  // API's own transports say nothing. Decision 045.
  way?: Way;
  // What sends an account the mail that checks its address. Decision 026.
  verification: Verification;
  // What sends whoever makes the product the ideas sent from the landing. Without it, an idea is
  // answered as an instance that sends no mail answers it. Decision 026.
  ideas?: Ideas | undefined;
  // What revokes at Apple's the tokens of an account that signed in with Apple, as the account
  // is deleted. Left out on an instance that does not offer Sign in with Apple, which asks
  // Apple nothing. Decisions 070 and 071.
  apple?: AppleRevocation | undefined;
  // What a procedure says of its answer beyond its body. The program that serves it reads it.
  reply: {
    // After how many seconds a caller that was told to wait may ask again.
    retryAfterSeconds?: number;
  };
  // The forecasts of this program: kept in its memory, then in the database, and asked of the
  // provider within the instance's budget. Decision 023.
  forecasts: Forecasts;
  // The search of places by name, which asks the service the instance names. Decision 030.
  places: Places;
  // Nearby webcams from Windy Webcams API v3, when the instance holds a key. Decision 082.
  webcams?: Webcams | undefined;
  // The bucket the photos and the videos are kept in. Left out on an instance that keeps none,
  // which then takes none. Decision 066.
  storage?: Storage | null | undefined;
  // Optional separate reader of private provider research. Only admin RPC procedures use it.
  privateCatalogue?: PrivateCatalogue | undefined;
  // The process that answers, as the state of the instance shows it: when it started, and the
  // web app's address as it holds it. Both are the server's to say.
  // `revision` is the commit the program was built from, null or left out where it does not
  // know: a program that runs from its sources. `pushKey` is the public key of the pair the
  // instance sends push with, which a browser subscribes with: an instance without one sends
  // no push. Decision 031.
  // `appOrigins` are the origins the instance's apps for phones name themselves by, which make
  // a request of theirs one of the instance's own, as the web app's, and `clients` the builds of
  // those apps it answers, which its settings say: decision 069.
  // `appPush` says which of those apps the instance pushes to: on iOS the bundle its pushes go
  // under, `APNS_TOPIC`, and on Android the Firebase project, `FCM_PROJECT_ID`. One that is
  // left out is pushed to by no worker of the instance. Decision 072.
  server: {
    startedAt: Date;
    webOrigin: string;
    appOrigins?: readonly string[];
    clients?: Clients;
    revision?: string | null;
    pushKey?: string | undefined;
    appPush?: { ios?: string | undefined; android?: string | undefined };
  };
};
