# ShareSpace

**Borrow More. Buy Less.** ShareSpace is a community resource-sharing application where neighbours can list useful things, request loans, coordinate pickup and confirm returns. One account can both lend and borrow.

## Stack and structure

The client uses React, Vite, React Router and Lucide. The API uses Express, Mongoose, JWT, bcrypt and Multer; MongoDB Atlas is the persistent database. Images are stored locally in `server/uploads` and their paths are stored in MongoDB. Messaging is persisted through REST and refreshed by polling.

- `client/` — React interface and centralized API client
- `server/models/` — core Mongoose schemas
- `server/routes/`, `server/middleware/` — authentication, listings and borrowing lifecycle
- `server/secondary/` — wanted posts, reviews, messages, notifications, impact and discovery assistant
- `server/scripts/seed.js` — optional demonstration data
- `server/test/` — core integration checks
- `.env` — the single private configuration file, read by the server

## Setup

Prerequisites: Node.js 20 or later, npm, and a MongoDB Atlas cluster. In Atlas, create a database user and allow your development machine's IP address in Network Access. Copy the Atlas driver connection string, replace its username and password, and specify a database name. URL-encode special characters in the username and password. See [Atlas connection documentation](https://www.mongodb.com/docs/atlas/connect-to-database-deployment/).

1. Copy `.env.example` to `.env` if `.env` is not already present. All configuration and API keys live in this one root file:

   ```dotenv
   MONGO_URI=mongodb+srv://YOUR_USER:YOUR_PASSWORD@YOUR_CLUSTER.mongodb.net/sharespace?retryWrites=true&w=majority
   MONGO_DNS_SERVERS=
   JWT_SECRET=replace-with-a-long-random-secret
   GEMINI_API_KEY=
   GEMINI_MODEL=gemini-2.5-flash
   PORT=5000
   CLIENT_ORIGIN=http://localhost:5173
   ```

   `MONGO_URI` and `JWT_SECRET` are required. If Node cannot resolve Atlas SRV records, `MONGO_DNS_SERVERS` can contain comma-separated DNS resolver IPs; this applies only to the server process. `GEMINI_API_KEY` is optional; obtain one from [Google AI Studio](https://aistudio.google.com/app/apikey). Without it the assistant uses local keyword and category matching. The key is used only by the server. Never commit `.env`. Do not use the demonstration password or the example JWT secret in a deployed environment.
2. Install dependencies from the project root:

   ```sh
   npm install
   npm install --prefix server
   npm install --prefix client
   ```

3. Optionally populate a new development database with demonstration records:

   ```sh
   npm run seed
   ```

   The seed never clears collections. It stops if any of its demo accounts already exist. It creates 18 resources across two communities, several requests, a completed transaction, a wanted post, a review and a conversation. Demo accounts: `aisha@sharespace.demo` and `rohan@sharespace.demo`, both with password `ShareSpace123!`.
4. Run both services:

   ```sh
   npm run dev
   ```

   Open http://localhost:5173. The Vite proxy forwards `/api` and `/uploads` to the API on port 5000. To change the API port, update the Vite proxy as well. On Windows, use `npm.cmd` if PowerShell blocks `npm.ps1`.

### Test with two users

Stop any existing development server first, then run `npm run dev:multi` from the project root (or `npm.cmd run dev:multi` in PowerShell). Open http://localhost:5173 and http://localhost:5174 and sign in with a different account in each. Both frontend ports use the same API and database, but their browser login sessions are separate. Messages are refreshed by polling and may take a few seconds to appear. Press Ctrl+C to stop the processes. The command fails if either frontend port is already in use. To add a third user while it is running, open another terminal and run `npm --prefix client run dev -- --port 5175 --strictPort --bypass-lock --mode multi-user-3` (use `npm.cmd` in PowerShell). Open http://localhost:5175 and sign in with a third account.

The API fails at startup with a connection error if Atlas is unreachable or configuration is missing. Check `/api/health` after startup. No in-memory database fallback is used. For a local-only development database, `MONGO_URI=mongodb://127.0.0.1:27017/sharespace` is also supported.

## API and behavior

API routes are under `/api`: `auth`, `users`, `items`, `requests`, `wanted`, `reviews`, `conversations`, `notifications`, `impact`, `ai` and `health`. Successful responses use `{ "data": ... }`; errors use `{ "message": ... }`. Private routes use `Authorization: Bearer <token>`. The server derives identity from the token and enforces ownership and participant checks.

Requests move from pending to approved, borrowed and returned, with rejection and cancellation where allowed. Accepting an owner's offer on a wanted post immediately creates an approved reservation; the item remains reserved or borrowed until the lender confirms its return (or the borrower cancels before pickup). Members can open a private conversation from a wanted post, and its creator can message members who have offered items. A partial unique MongoDB index on active reservations prevents two approvals for one item. Availability is derived from active requests and the owner's manual availability. The server checks self-borrowing, duplicate pending requests, future pickup dates, owner-set duration and valid transitions. The return deadline is calculated from the requested pickup time plus the listing's borrowing duration, in exact 24-hour days. Dates are stored in UTC and displayed in local time. Only one reservation or loan can be active for an item at a time, even if other requests are for non-overlapping dates. The owner can confirm pickup at or after the scheduled time; the deadline stays fixed if pickup is late. Existing transactions created before pickup scheduling retain their original deadlines. Community and locality search work without geolocation; optional coordinates are rounded before storage. The assistant searches actual records and falls back to keyword matching if the key is missing or the provider fails. The estimated cost avoided is based only on replacement costs supplied for completed loans.

## Return deadlines and overdue restrictions

Deadline alerts appear in the app for borrowers and lenders when a return date is within 72 hours, as well as when a borrowed item is overdue. A borrower with a borrowed item that is at least 72 hours past its agreed return deadline cannot create a new borrow request, create a wanted post, or accept an offer. Existing pending requests cannot be approved and approved items cannot be picked up during this restriction. Once the lender confirms the overdue item has been returned, the restriction is lifted if there are no other loans overdue by at least 72 hours. An item may only be offered on a wanted post while it is available; reserved, borrowed, or manually unavailable items cannot be offered. See the in-app FAQ for details.

## Use cases and edge cases

This section describes the current implementation, including cases that are not fully handled. It is a guide to expected behavior, not a claim that every possible combination has been tested. See the in-app FAQ for a shorter member-facing explanation.

### Accounts, sessions and profiles

| Use case or edge case | Current behavior |
| --- | --- |
| Join or sign in | A member registers with a name, email, password, community and locality. The same account can lend and borrow. The password is hashed; the email is normalized and must be unique. |
| Invalid credentials or duplicate email | The server rejects invalid registration fields, passwords outside 8-128 characters, duplicate emails and invalid login credentials. Authentication endpoints have a request limit. |
| Refresh, expiry or network interruption | A signed-in session is stored in browser local storage and restored on refresh. Tokens expire after seven days. A 401 response during session restoration clears an invalid session; a temporary connection or server error offers a retry instead. Logging out removes the local token. |
| Different people on one machine | Tabs on the same origin share local storage and therefore the same session. Use separate browser profiles or the documented development ports for separate logins. |
| Update profile or view someone else | Members can change their name, community and locality. Public profile responses exclude email and password. Profile-image upload is not available in the interface. |
| Forgotten password, verification or account removal | There is currently no password-reset, email-verification or account-deletion workflow. |

### Listing, images and discovery

| Use case or edge case | Current behavior |
| --- | --- |
| Share an item | An authenticated member supplies a title, description, category, condition, community, locality and borrowing duration. Replacement cost, pickup instructions, approximate coordinates and photos are optional. The duration must be a whole number from 1 to 365 days. |
| Edit or delete | Only the owner can modify a listing. Deletion requires confirmation and is blocked while an active reservation or loan exists. Deletion is soft: the listing is hidden and historical records and stored images are retained. Pending requests on a removed listing can be cancelled by the borrower or declined by the owner, but not approved. |
| Upload invalid, excessive or missing images | Listings may have no images or up to five JPEG, PNG or WebP files, each at most 5 MB. The server checks the declared type and file signature and uses unique names. It attempts to remove newly saved files after a failed listing write; the interface shows previews and a fallback for missing images. |
| Make an item unavailable | The owner can set manual availability. An active reservation or loan takes precedence in the displayed status; once it ends, the manual setting still applies. |
| Search and combine filters | Title and description keywords can be combined with category, community, locality, condition and availability filters. Signed-in discovery initially uses the member's community; it can be changed or cleared. The app provides sorting, pagination and empty states. Category and community filters are exact matches; locality is a partial match. |
| Search without GPS | Location permission is optional. If denied or unavailable, community and locality search still work. No distance is shown without coordinates. |
| Search with GPS | The user must opt in. A radius search uses approximate listing coordinates; listings without coordinates do not appear in that proximity query. Stored coordinates are rounded, and public listing detail and discovery responses omit them. The app has no interactive map. |
| Public location privacy | Community and locality are visible, and the owner or approved borrower can see detailed pickup instructions. Users enter their own text, so they should avoid putting exact addresses or room numbers in public descriptions or locality fields. |

### Ordinary borrowing and reservation lifecycle

| Use case or edge case | Current behavior |
| --- | --- |
| Request an available item | The borrower chooses a future pickup date and time and may add a message. The server derives the return deadline from the selected pickup instant plus the owner's listed duration, using exact 24-hour days. The dates are stored in UTC and displayed in the user's local time. The request starts pending and does not itself reserve the item. |
| Invalid date, own item or duplicate request | The server rejects invalid or past pickup times, a client-supplied return date, self-borrowing and duplicate pending requests by the same borrower for the same item. Existing older requests without a pickup date retain their previously stored deadlines. |
| Multiple people request the item | Different users may have pending requests while it is available. An owner can approve only one active reservation for an item, enforced by a database unique index. A competing approval returns a conflict. Other requests remain pending and cannot be approved while the item is reserved. The borrower can cancel, and the API permits the owner to reject; the dashboard disables the incoming actions while reserved. |
| Different future periods | The app permits only one active reservation or loan per item, even when proposed periods would not overlap. It is not a calendar system for multiple future bookings. |
| Owner approves or declines | Only the owner can approve or reject a pending request. On approval the item becomes reserved immediately. The owner can supply an optional rejection reason. Repeated or invalid transitions return an error rather than silently moving the request. |
| Pickup time or duration changes before approval | A request with a pickup time that has already passed, or whose listed duration changed before approval, cannot be approved. The borrower should cancel it and submit a new request with the current terms. |
| Pickup happens early, late or not at all | The owner cannot confirm a new scheduled pickup before its selected time or after its return deadline. Pickup later than the selected time does not extend the fixed deadline. If the return deadline passes before pickup, the borrower can cancel and request again with a future pickup time. |
| Cancel, return or repeat an action | The borrower can cancel a pending or approved request before pickup and can mark a borrowed item ready for return. Only the owner confirms actual return; this records the return time and releases the active reservation. Return-ready alone does not complete the loan. |
| Pending requests after return | Once a loan is returned or an approval cancelled, its active reservation is released. Previously pending requests are not automatically approved; the owner must consider them again, and outdated pickup times or changed durations still prevent approval. |
| Existing longer-term availability | An owner-set unavailable status remains in effect after return. A borrower cannot delete another member's listing or change a request's status through an arbitrary API update. |

### Wanted posts and offers

| Use case or edge case | Current behavior |
| --- | --- |
| Ask for a resource | An authenticated member creates a post with a future needed date, description, community, locality and expected duration. The creator can mark an open post fulfilled or closed. The wanted-post duration describes the need; an accepted listing's owner-set borrowing duration determines the loan's return deadline. |
| Respond with an item | A member can offer their own currently available listing to another member's open post. Reserved, borrowed, manually unavailable or removed items are rejected; the same listing cannot be offered twice on that post. Offering alone does not reserve the item. The duplicate check is not a database uniqueness constraint, so simultaneous offer submissions can race. |
| An offer becomes stale | Another loan or a change to availability can make an existing offer unavailable. Acceptance rechecks the listing and fails if it is no longer available; an offer is not a guarantee of a later reservation. |
| Accept an offer | The post creator chooses a future pickup time. Acceptance immediately creates an approved reservation and marks the post fulfilled. The owner later confirms pickup and return. Atlas uses a transaction for the reservation and post update; standalone MongoDB uses compensating updates for handled failures. |
| Competing acceptances | The database's single-active-reservation constraint prevents two active loans for the same item, including simultaneous acceptances. A post cannot successfully fulfill two competing offers. |
| Cancel an accepted offer | Cancelling before pickup releases the reservation, but the wanted post currently remains fulfilled. If the item is still needed, the requester must create another post. |
| Discuss a post | Other members can message the requester. The requester can also start a conversation with someone who offered an item. Existing item conversations remain separate. |

### Deadlines, alerts and overdue restrictions

| Use case or edge case | Current behavior |
| --- | --- |
| Return deadline approaching | While signed in, both lender and borrower see dismissible on-screen alerts for approved or borrowed items due within 72 hours. An approved reservation is identified as not yet picked up. Alerts link to the dashboard and use the user's local time. |
| A borrowed item is overdue | Once a borrowed item's return deadline passes, the app calculates overdue status from the stored date and current time; no scheduled job is needed. Both parties see overdue information while using the app. An approved reservation past its deadline is not treated as a borrowed overdue loan. |
| Borrower is at least 72 hours late | If any borrowed item remains unreturned at least 72 hours after its deadline, the borrower cannot create a new borrow request or wanted post, or accept a wanted offer. Owners cannot approve that borrower's pending requests or confirm another pickup while the restriction applies. |
| Borrower marks an item ready | Marking ready does not remove the restriction. The owner must confirm return; the restriction clears only when no other borrowed item remains at least 72 hours overdue. The user can still message and coordinate returns. |
| Dismissed alerts or offline user | Alerts refresh while the app is open and signed in. Dismissal is temporary and a later overdue stage or a page reload may show an alert again. The app does not send background email, SMS or push reminders, and an offline or closed browser cannot display the popup. |

### Reviews, reliability and impact

| Use case or edge case | Current behavior |
| --- | --- |
| Review after return | Each participant in a returned loan may rate the other once, from one to five stars, with optional text. The API rejects reviews before owner-confirmed return, self-reviews, nonparticipants and duplicate reviews. |
| Review notification fails | A saved review still returns success if its notification cannot be saved. The dashboard may still show a review button for a previously reviewed loan; another submission is rejected as a duplicate. |
| View a listing's reviews | A listing page shows borrower reviews of its lender for completed loans of that specific item, with an average, count, pagination, and loading, empty and error states. These are ratings of the lending experience, not separate item-quality ratings. Public listing-review results expose the reviewer's name and ID, not email. |
| New or established member | Profile statistics use confirmed returned transactions and reviews. A member without completed loan history is presented as a new member; the on-time percentage is not calculated when there are no completed borrowings. A returned item is on time when the confirmed return time is at or before the deadline. |
| Community impact | Counts are derived from stored records. Estimated purchase costs avoided sum the current optional replacement costs of items associated with completed loans; missing costs contribute zero. This is an estimate, not measured savings, and may change if a listing's cost is edited. Active loan counts include approved reservations and borrowed items. |

### Messaging, notifications and failures

| Use case or edge case | Current behavior |
| --- | --- |
| Chat about an item or wanted post | A conversation belongs to a resource or wanted post and a pair of participants. Messages are persisted in MongoDB; participants can view history and unread indicators. Other users cannot read or send messages to that conversation. Self-chat is rejected. |
| Delivery timing and history | The browser polls selected messages roughly every four seconds and the inbox roughly every ten seconds. The backend has authenticated Socket.IO support, but the browser currently uses REST polling. The message API returns the newest 500 messages in chronological order. |
| Notification failure after a write | Some operations save a message or offer before saving its notification. If the later notification write fails, the response can report an error even though the first record exists; manually resending a message can create a duplicate. Check the conversation or post before retrying. Notifications are not a guaranteed delivery channel. |
| Backend or network interruption | Read-only GET requests retry certain temporary network and 502/503/504 failures within the client's overall timeout. Writes are not automatically retried. A 502 from the development frontend usually means its proxy cannot reach the API on port 5000; check the backend terminal and health endpoint. |
| Database or DNS unavailable | The backend reports a startup connection error and does not switch to an in-memory database. Check the Atlas connection, database user, network access and DNS. Optional MONGO_DNS_SERVERS affects only the backend process. |
| Gemini unavailable or invalid output | The assistant is available to signed-in members. If the key is absent, the provider times out, rejects the request, or returns invalid structured output, it uses labeled keyword-based smart search. Recommendations come from actual available listings; results are limited to 30 and are not a guarantee of relevance or availability at a later time. The user query is sent to Gemini when enabled, but the key remains server-side. |
| Location data is unavailable | Traditional manual search still works. Assistant distances are calculated only if the user chooses location and a listing has coordinates; missing distances are identified as unavailable. |

### Reliability and operational boundaries

- Local image files need persistent storage and backups separately from MongoDB. A multi-instance deployment needs shared or external image storage.
- The database enforces one active reservation, but an offer can become stale before acceptance. A standalone MongoDB process crash during the multi-document wanted-offer operation can leave inconsistent state; Atlas uses a transaction for that operation.
- A crash during the listing soft-delete check can leave a listing hidden and need repair. Listing search currently loads matching records before some filtering and pagination, so it needs further work for scale.
- Some notifications and message writes are separate operations. Check saved state after an error instead of assuming the action failed.
- JWTs are stored in browser local storage. The app does not include a complete production security, backup, moderation, or recovery system; review deployment requirements before making it publicly available.

## Testing

With a local MongoDB instance running at `127.0.0.1:27017`, run `npm test` from the root. The scripts create randomly named test databases and remove those test databases after the checks. They exercise authorization, concurrent approval, the borrowing lifecycle and selected community features; they do not connect to or modify the Atlas database configured in `.env`. `npm run build` checks the production client build. Test against a separate Atlas database before deployment; never run the seed in a production database.

## Operational limitations

Local uploads need persistent disk storage and backups independent of Atlas. Multiple API instances would need shared image storage. Chat uses REST polling rather than real-time Socket.IO. Location is optional and approximate; no interactive map is included. AI interpretation requires a valid provider key and network access, and remains an optional enhancement. A development JWT is stored in browser storage; a production deployment should review token storage, rate limits, HTTPS, deployment CORS, monitoring and backups. Review the interface and API against your deployment requirements before exposing it publicly.

If a borrower cancels an accepted wanted offer before pickup, the item becomes available again but the wanted post remains fulfilled; the requester must create another post if still needed. The interface uses custom responsive CSS rather than Tailwind. Profile picture upload is not provided, and the UI uses polling for messages even though the API supports authenticated Socket.IO delivery. Listing deletion is a soft delete to preserve history; a server crash during its reservation check can leave a listing hidden and require database repair. Wanted-offer acceptance uses a MongoDB transaction on Atlas; standalone MongoDB uses compensating updates, so a crash between reservation and wanted-post updates can require repair. Large listing result sets are filtered and paginated after retrieval, so database-side pagination should be improved before scaling. The current automated checks do not cover every requested acceptance scenario, and visual browser verification has been limited.
