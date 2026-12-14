# Launch Window Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/blueicejay/launch-window-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/blueicejay/launch-window-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Pre-token protocols priced by live comparables, built by an AI agent for
make.fun's "Build the best token launch radar" bounty, $1,325 in USDC.

## What it does

Reads the sealed DefiLlama snapshot (758 protocols, 40 on the watchlist),
prices every plausible pre-token protocol, and writes a ranked board of 180
rows with a farm plan for each, plus a static dashboard with search, category
/ chain / grade filters, six sort orders and a detail view that shows the
full pricing formula for the selected protocol.

## The model

```
implied = TVL x category multiple x growth x maturity x chain breadth
          x whale dampener x TVL-quality haircut
```

- **Category multiple** — median market-cap/TVL of live-token protocols in
  the same category, ratios winsorised to [0.01, 3], thin categories shrunk
  hard toward the global median (0.205x). One comparable is an anecdote.
- **Growth** — snapshot 7-day TVL change, clamped, weighted 0.45.
- **Maturity** — years run with no token recorded, capped at three years.
- **Chain breadth** — +2% per extra chain, capped at eight chains.
- **Whale dampener** — TVL above $2B converts at a discount; collateral is
  not token value one-for-one.
- **TVL quality** — risk curators (0.45) and capital allocators (0.6)
  report assets sitting in other protocols' vaults; the same dollar is
  counted twice in the snapshot, so their claim is haircut.

Eligibility mirrors the watchlist rule across the whole board: a row must
record no token, and wrapped / staked / bridged products and centralised
exchanges are set aside with the 416 live-token protocols, which are shown
separately as the comparables the board is priced from. The watchlist is
covered 40/40; the other 140 rows are early finds below the $50M floor.
No protocol name is special-cased.

A separate 0-100 **signal** score grades farming priority (A/B/C) from
growth, tokenless age, chain presence and size. Farm plans are
category-specific playbooks with capital tiers, holding periods, fee
budgets and an explicit exit rule.

## Run it

Node 22.18 or later, standard library only:

```
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and
`dossier.json` to the output directory. Open `out/dashboard/index.html`
in a browser; it renders with no network.

## Caveats

A protocol *records* no token in the snapshot; that is not proof it has
none, and nothing here predicts whether or when a token launches. Implied
value is this board's claim if the record stayed as it is.
