# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run scrape     # Run the main scraper (scraper.js) - fetches events and saves to events.json
npm run discover   # Run API discovery tool (discover-api.js) - useful for finding new venue IDs
```

## Architecture

This is a VenuePilot event scraper that queries VenuePilot's public GraphQL API to fetch concert/event data.

**Two main scripts:**

- `scraper.js` - Production scraper that directly queries the VenuePilot GraphQL endpoint (`https://www.venuepilot.co/graphql`). Exports `fetchEvents()`, `formatEvent()`, and `KNOWN_VENUES` for module use.

- `discover-api.js` - Playwright-based discovery tool for reverse-engineering new venues. Intercepts network requests, captures GraphQL calls, and extracts account IDs. Modify the URL on line 66 to target different venue calendar pages.

**Data flow:** GraphQL API → `fetchEvents()` → formatted console output + `events.json`

## Adding New Venues

1. Find the venue's VenuePilot account ID using `discover-api.js` or browser DevTools (look for `accountId` in GraphQL request payloads)
2. Add to `KNOWN_VENUES` object in `scraper.js`
3. Update the `accountIds` array in `main()` to include the new venue

VenuePilot-powered sites typically have `#/calendar` URLs and make requests to `venuepilot.co`.
