---
type: Fact
title: Trip search, task memory and trip check (steps 1 to 3)
author: claude-code
layer: current
valid_from: 2026-12-22
status: committed locally, not pushed, not deployed
---

# Trip search, task memory and trip check

## What was built

- `lib/trip/tripAsk.ts` reads a trip from one or more messages. It asks for a missing city or date.
- `lib/trip/tripStore.ts` keeps the trip for 7 days. It holds no personal data. The trip stays after a browser restart.
- `lib/trip/tripForm.ts` fills the flight form of the open page. It names no site. It reads each field back before it presses Search.
- `lib/trip/travelSites.ts` holds the rules of each site, with a source. ixigo is the only site with a direct link.
- `lib/trip/tripRun.ts` opens the search, reads the results and checks the review page.

## Results

| Test | Result |
|---|---|
| Frozen trip requests | 48 of 48 |
| Three practice flight sites, 7 tasks | 7 of 7 |
| ixigo, first try of 3 tasks (L1, L3, L9) | 1 of 3 |
| ixigo, first full run of the 10 frozen tasks | 8 of 10 |
| ixigo, the same 10 tasks after fixes | 10 of 10 |
| Continue a trip after a browser restart | works, 1 run |
| Google flight demo (public) | not filled, search not pressed |

The practice sites were written by the same agent that wrote the form code. They do not prove that other sites work.
In the first try, the test runner did not wait for the check of the review page. The agent also showed no progress text.
One trip (X2) stopped once because the page took the keyboard focus while text was typed. Two repeats passed.

## Defects found and fixed

- `18:30 AMD` was read as a morning time, because `AM` starts the code AMD. Evening flights from Ahmedabad were lost.
- ixigo mixes Abu Dhabi flights into a Dubai search. The agent offered one. Now it leaves them out and says how many.
- The trip check judged a fare choice panel as a review page. Now it asks the user to choose the fare.
- The list reader stopped early while results still arrived.

## Limits

- Children and cabin class work through the ixigo link only. The form filler refuses them.
- Return trips open, but the agent does not compare pairs of flights.
- Google's demo accepts city codes such as LON. The agent knows airport codes such as LHR.
- The website widget cannot read other sites. It gives a link.
- The specialty suite failed once on a 25 ms limit while all suites ran together. It passed 3 of 3 times alone.
- Kept from before: the user signs in, enters travellers and pays.
