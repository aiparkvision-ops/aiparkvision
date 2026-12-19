# Park-Vision (Vercel version)

Website + API Vercel par chalte hain, data Upstash Redis me rehta hai.
Laptop par chhota **bridge** program Arduino ki reading website ko bhejta hai.

```
Arduino --USB--> laptop (bridge/bridge.js) --internet--> Vercel (/api/ingest) --> Redis
                                                                  ^
                          visitors' phones  <---- website (/api/status, /api/book)
```

## Folders
- `public/`   website (index.html)
- `api/`      Vercel functions: status, book, cancel, booking/[code], ingest, clear
- `lib/`      shared logic + tiny Redis client
- `bridge/`   laptop program (needs Node.js + `npm install` inside this folder)
- `arduino/`  Arduino sketches (same as before)

## Vercel settings (Environment Variables)
| Name | Value |
|---|---|
| `INGEST_KEY` | long secret password (12+ characters). Same one goes in `bridge/config.json` as `key` |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | added automatically when you connect an Upstash Redis database |
| `HOLD_MINUTES` (optional) | booking hold time, default 15 |
| `MAX_PER_IP` (optional) | active bookings per visitor, default 4 |

Full beginner steps are in the guide document.
