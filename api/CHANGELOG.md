# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.4.0] - 2026-12-25

### Added
- `nozzleThroatDiameter`, `altDesignation`, `altName` and `certDate` on search results (`SearchResult`).
- `aliases` on manufacturers and certification organizations in metadata (`NameAndAbbrev`).
- `motorId` on `DownloadRequest`, to download data for a single motor in place of `motorIds`.
- Types for values the API already returned: `liftoffMass` and `burnoutMass` on motor guide results, `source_url` on responses and results, and `error` on `SearchResponse`.

### Changed
- `password` is optional on `GetRocketsRequest`. Without it, the API returns the account's public rockets.
- `DownloadRequest` is a union type that takes either `motorIds` or `motorId`. Code that extends it as an interface should extend `DownloadOptions` instead, and code that reads `motorIds` from one must allow for it being undefined.

## [1.3.1] - 2026-12-14

### Added
- Request and response types (`SearchResult`, `DownloadResponse`, etc.) are exported from the package entry point, so `import type { ... } from '@thrustcurve/api1'` works.

## [1.3.0] - 2026-12-13

### Added
- `uploadDate` and `measuredDate` on download results (`DownloadResult`).
- `nozzleInfo` and `nozzleExitDiameter` on search results (`SearchResult`).

## [1.2.0] - 2026-11-05

### Added
- Constructor options object with `baseUrl`, `userAgent`, and `rateLimit` (`backoff` or `error`). A string argument is still accepted as the base URL.
- Default rate-limit backoff. On HTTP 429 the client retries up to three times, waiting about 11s, then 21s, then 31s, before throwing. Pass `rateLimit: 'error'` to throw on the first 429.
- `User-Agent` request header, defaulting to `@thrustcurve/api1`. `null` keeps that default. An empty string omits the header so Node sends its own (usually `"node"`).
- `getConfig()`, which returns the resolved configuration (`ResolvedConfig`). Fields are set and read-only.
- Exported `BASE_URL`.

## [1.1.0] - 2025-08-04

### Added
- `delayAdjustable` on search results (`SearchResult`).

## [1.0.3] - 2025-05-24

### Added
- Initial release of the TypeScript API client.
