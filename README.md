# MonadCanvas

A 30×30 collaborative on-chain canvas smart contract for the Monad network. Users place items (color blocks, emoji, text notes, stickers) on a shared grid; overlapping items are allowed, with the newest one rendering on top in the frontend.

## Contract overview

`contracts/MonadCanvas.sol` defines a fixed 30×30 grid and five item types, each with a fixed footprint:

| Item type     | Size  |
|---------------|-------|
| ColorBlock    | 1×1   |
| EmojiBlock    | 2×2   |
| TextNote      | 2×3   |
| StickerBlock  | 3×3   |
| GifBlock      | 3×3   |

Key functions:
- `placeItem(x, y, itemType, content, colorId)` — places an item, validates bounds and content, emits `ItemPlaced`. Reverts once the current round has ended.
- `getItemCount()` — total items placed across all rounds.
- `getItemsBatch(start, count)` — paginated read for frontend loading.

### Rounds & NFT snapshots

The canvas runs in timed rounds (`ERC721` + `Ownable` from OpenZeppelin):

- While a round is active, anyone can place items.
- `getRoundTimeLeft()` — seconds remaining in the current round (0 once it's over).
- `finalizeRound()` — callable by **anyone** once the round has ended. Mints an on-chain-rendered ERC-721 snapshot (base64 SVG, no external server) of that round's canvas to a **fixed** `nftRecipient` address — never to whoever calls the function — then starts the next round.
- `setRoundDuration(newDuration)` — **owner-only** (the deploying wallet). Changes how long each round lasts.
- `setNftRecipient(newRecipient)` — **owner-only**. Changes the fixed address that receives each round's minted NFT.
- `tokenURI(tokenId)` — returns a base64 `data:application/json` document with a base64 `data:image/svg+xml` snapshot of that round's items.

Only the deployer's wallet (the contract `owner()`) can call the two setters; the frontend only shows that settings panel when the connected wallet matches `owner()`.

### Revenue model: placement fees

- `placementFee()` — current cost (in wei) to call `placeItem`. Defaults to `0` (free).
- `feeRecipient()` — fixed address that receives every placement fee, forwarded directly inside `placeItem` (not accumulated, not claimable by the caller). Defaults to the deployer's address.
- `setPlacementFee(newFee)` / `setFeeRecipient(newRecipient)` — **owner-only**.

When a fee is set, `placeItem` requires `msg.value` to exactly equal `placementFee` and reverts with `"Send exact placement fee"` otherwise. The frontend reads the current fee, shows it next to the "place item" button, and automatically attaches it as the transaction's value.

## Project structure

```
contracts/      Solidity source (MonadCanvas.sol)
scripts/        Deployment scripts (deploy.js)
test/           Hardhat/Mocha/Chai tests (MonadCanvas.test.js)
hardhat.config.cjs
```

## Setup

```bash
npm install
cp .env.example .env   # fill in PRIVATE_KEY to deploy to Monad testnet
```

`.env` also supports optional round/NFT/fee settings used by `scripts/deploy.js` at deploy time (all can be changed later on-chain via the owner-only setters):
- `ROUND_DURATION_SECONDS` — default `86400` (24h)
- `NFT_RECIPIENT` — default: the deployer's own address
- `PLACEMENT_FEE_WEI` — default `0` (free)
- `FEE_RECIPIENT` — default: the deployer's own address

## Usage

Compile contracts:
```bash
npm run compile
```

Run tests:
```bash
npm test
```

Run a local Hardhat node:
```bash
npm run node
```

Deploy locally (in a second terminal, with `npm run node` running):
```bash
npm run deploy:local
```

Deploy to Monad testnet (requires `PRIVATE_KEY` set in `.env`):
```bash
npm run deploy:monad
```

## Network

- **Monad testnet** — chain ID `10143`, RPC `https://testnet-rpc.monad.xyz` (configurable via `MONAD_TESTNET_RPC_URL` in `.env`).

## Frontend

A single-file static UI lives in `frontend/index.html` — no build step needed. It connects via MetaMask, switches/adds the Monad testnet network automatically, loads existing items with `getItemsBatch`, lets you place new items by clicking a grid cell, and listens for live `ItemPlaced` events.

It also shows a live round countdown, a "finalize round" button (enabled once the round time hits zero, callable by anyone), a gallery of past rounds' minted NFT snapshots, the current placement fee (and pays it automatically when placing an item), and — only when the connected wallet matches the contract owner — a settings panel to adjust round duration, the NFT recipient, the placement fee, and the fee recipient address.

Open it directly in a browser (e.g. double-click, or serve with any static server):

```bash
npx serve frontend
```

The contract address is hardcoded in `frontend/index.html` (`CONTRACT_ADDRESS`) and currently points at the deployed instance in `deployments.json`. Update both if you redeploy.

## Deployed instances

See `deployments.json` for deployed contract addresses per network.

## Status / TODO

- [x] Frontend (canvas UI to render placed items and call `placeItem`)
- [x] Round + NFT mint system (owner-only duration, fixed NFT recipient, on-chain SVG `tokenURI`)
- [x] Placement fees (owner-only fee amount + fixed fee recipient, revenue model)
- [ ] Contract verification script for the testnet explorer
- [ ] CI workflow for running tests on push
