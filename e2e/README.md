# Primo wire tests (Playwright)

Automatic end-to-end tests for every wire in `../docs/WIRING.md` (`../seed/wiring.json`). Each test plays one short scene: the owner (or a customer, or staff) does something, and the test checks that the other side sees the right result within the wire's time limit.

The same tests run on two targets:

| Target | What it drives | Status |
|---|---|---|
| `demo` (default) | `demo/cafe.html`, the clickable café demo | 42 of 46 wire tests, all 9 failover tests and all 5 game tests pass; 4 wire tests are `fixme` because the demo has no server jobs or photo inbox (W50, W61, W62, W63) |
| `app` | the real Primo app, owner and customer as two separate browsers | waits for the app: every selector is a `data-testid` from `tests/TESTIDS.md` |

## Run

```bash
cd e2e
npm install
npx playwright install chromium
npm run wires:check          # every wire in seed/wiring.json has a test
npm run test:wires           # against the demo
npx playwright show-report test-report
```

Against the app (staging, never production):

```bash
PRIMO_URL=https://staging.primoapp.org \
PRIMO_VENUE=test-cafe \
OWNER_STATE=.auth/owner.json CUSTOMER_STATE=.auth/customer.json \
PRIMO_INVITE_URL="https://staging.primoapp.org/q/XXXXXX?i=XXXXX" \
npm run test:wires:app
```

`OWNER_STATE` and `CUSTOMER_STATE` are Playwright storage-state files of two logged-in test accounts on the seeded test venue (make them once with `npx playwright codegen --save-storage=.auth/owner.json`). The app needs a test-only endpoint `POST /api/test/expire-checkin` on staging for W60.

## How it is built

- `tests/support/driver.ts`: the two actors, `Owner` and `Customer`, as plain actions ("startPromo", "orderScreenText"). The tests only use these.
- `tests/support/demoDriver.ts`: those actions on the demo.
- `tests/support/appDriver.ts`: the same actions on the real app, only through `data-testid`. **This is the contract for Antigravity:** `npm run testids` writes `tests/TESTIDS.md`, the full list of test ids the app must carry.
- `tests/wires/*.spec.ts`: one test per wire, titled with its id, waiting at most the wire's `max_delay_s`.

## What the first run found in the demo

Two real broken wires, both fixed in the demo:
- **W06** changing an action from 2+1 to a % discount was refused, because the old "2+1 GRATIS" sticker stayed in the field. The sticker field now clears when it no longer fits the new type.
- **W24** a stopped invitation still showed the old invitation. It now says "Deze uitnodiging is afgelopen" and still lets people add the venue.

## When you add or change a feature

Add the wire to `seed/wiring.json` and `docs/WIRING.md`, add its actions to `driver.ts` and both drivers, write the test, run `npm run testids` and `npm run wires:check`.
