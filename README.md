# NiftyQuant Market Terminal

NSE market breadth, sector strength, ranked equities, estimated NIFTY contributions, the NIFTY futures setup monitor and a browser-local paper journal. The replay uses an explicitly simulated 212-stock session. The live view uses private Angel One SmartAPI market data.

Open `/?mode=live` for the live view and the public NIFTY 50 spot chart from Investing.com. The chart can show delayed quotes and the last session's data when the exchange is closed. The stock scanner and setup monitor use verified SmartAPI inputs.

## Run locally

Use Node.js 24. Start with `npm start` and open `http://127.0.0.1:3000/`. The local server binds to loopback and can run one broker worker with its built-in memory cache. For remote access, serve it through a private HTTPS deployment. No package installation is required.

Use the Node.js environment or a protected environment file to provide settings. With a local file, start with `node --env-file=/private/path/niftyquant.env server.mjs`. Keep the file outside the repository. Leave settings unset to run replay only.

## Broker settings

- `NQ_VIEW_TOKEN` holds a strong dedicated viewer key. The live tab prompts for it once it detects a configured backend. The browser holds the key in memory. Switch to Replay to clear it.
- `NQ_UNIVERSE_JSON` holds the current NSE F&O stock universe mapped to NSE cash tokens. Each row contains `token`, `symbol`, `sector`, and optional `name` and `weight`. NIFTY weights use percent units and should come from a dated constituent source. Live breadth requires at least 200 configured symbols and at least 90% fresh coverage.
- `ANGEL_API_KEY`, `ANGEL_JWT`, `ANGEL_LOCAL_IP`, `ANGEL_PUBLIC_IP`, and `ANGEL_MAC` supply the authorized SmartAPI session and deployment identity. Configure these privately with the broker-approved outbound IP where required.
- `NQ_NIFTY_FUT_TOKEN`, `NQ_NIFTY_FUT_SYMBOL`, `NQ_NIFTY_FUT_EXPIRY` (YYYY-MM-DD), and `NQ_BANKNIFTY_TOKEN` select the active NIFTY futures contract and BANKNIFTY index. Update the futures contract at rollover.

The quote clock uses the exchange trade timestamp and excludes readings older than 90 seconds. The setup monitor additionally requires a complete current set of five-minute NIFTY futures and BANKNIFTY candles, genuine futures volume, aligned breadth and banking direction, a liquidity sweep, the opening-range break and structure shift, retest, and VWAP. BANKNIFTY direction compares the latest completed close with its own session open. A missing, incomplete or stale input leaves the setup at No Trade. Regular session handling expects 09:15–15:30 IST weekdays. Holidays during regular hours require fresh quotes to unlock the feed.

## Build the instrument universe

Download the current [Angel One instrument master](https://margincalculator.angelone.in/OpenAPI_File/files/OpenAPIScripMaster.json). Prepare a dated `sectors.json` array from your constituent metadata, using rows such as `{"symbol":"SBIN","sector":"Banking","name":"State Bank of India"}`. Add optional numeric `weight` values for verified NIFTY constituents.

```sh
node scripts/build-universe.mjs YYYY-MM-DD OpenAPIScripMaster.json sectors.json > universe.json
```

Use the JSON output as `NQ_UNIVERSE_JSON`. The builder uses active stock futures to select F&O underlyings, joins the exact NSE cash listing, and reports exclusions separately from the covered universe.

## GitHub and Vercel

Upload the source to a private GitHub repository and import the repository root into Vercel as an Other project. Vercel serves `public/` and runs `api/market.js` with Node.js 24. The project configuration includes the build output and function duration.

For a recommended private-runtime deployment, set only `NQ_RUNTIME_URL` (the private backend's HTTPS origin) and the same `NQ_VIEW_TOKEN` on Vercel. Run one Node worker with broker settings on the approved host and protect it with HTTPS. The frontend authenticates to Vercel, which relays only authenticated market-data requests. Broker secrets and egress remain with that worker.

For a Vercel runtime talking directly to SmartAPI, set the server-only settings above, plus `NQ_REDIS_REST_URL` and `NQ_REDIS_REST_TOKEN` for a shared HTTPS Redis REST lock and cache. The shared lock serializes broker refreshes across Vercel instances, including the published equity quote limit of one request per second. Confirm the runtime egress with Angel One before using a restricted broker session. Each preview or production environment needs its own authorized settings.

The broker integration uses read-only market-data endpoints. Paper journal entries stay on the device and do not transmit broker orders.

[Angel One SmartAPI SDK](https://github.com/angel-one/smartapi-python)
