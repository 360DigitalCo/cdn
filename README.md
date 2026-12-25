# 360 CDN

Static files are stored in Neon Object Storage and replicated to Cloudflare Workers Static Assets for edge delivery.

Public base URL:

`https://cdn.360-search.com/`

## Publish a file

1. Add the file to `assets/`.
2. Commit and push to `main`.
3. The publisher uploads the file to Neon Object Storage.
4. If `CLOUDFLARE_API_TOKEN` is configured, Wrangler deploys the same files as Cloudflare Static Assets.

The folder name is not part of the public URL. For example:

| Repository path | Public URL |
| --- | --- |
| `assets/main.js` | `https://cdn.360-search.com/main.js` |
| `assets/css/site.css` | `https://cdn.360-search.com/css/site.css` |

## Delivery architecture

Cloudflare Workers Static Assets serves a matching file before the JavaScript Worker runs. That lets Cloudflare serve deployed assets from its own distributed asset network without a Worker-to-Neon request on each cache miss.

Neon remains the durable object-storage copy. The Worker continues to use Neon as a fallback for paths that are not part of the currently deployed static-asset manifest.

Static asset response headers are configured in `assets/_headers`:

- Browser cache: 60 seconds.
- Cloudflare edge cache: 1 hour, with stale-while-revalidate for up to 24 hours.
- Cross-origin script timing and CORS headers are enabled.

The static-asset deployment is versioned by Cloudflare. A new Worker deployment publishes the new asset manifest, while browser caching remains short to limit stale client copies.

## Speed checks

The comparison workflow:

- Runs after a successful Neon publish and Cloudflare asset deployment.
- Can be started manually for a particular root-level JavaScript file.
- Runs every hour.
- Verifies that the site and CDN response bodies match the current source SHA-256.
- Takes 21 alternating warm measurements and reports DNS, TCP, TLS, TTFB, full download time, HTTP version, and edge-cache status.
- Measures the Neon object endpoint separately for origin diagnostics and runs unique-query probes to inspect cold-path behavior.

The GitHub Actions runner is one measurement location, not a worldwide synthetic network.

## GitHub configuration

### Neon Object Storage

Add these repository **Actions secrets**:

- `AWS_ACCESS_KEY_ID`
- `AWS_SECRET_ACCESS_KEY`

Add these repository **Actions variables**:

| Variable | Value |
| --- | --- |
| `NEON_S3_ENDPOINT` | `https://br-jolly-term-aynwidb9.storage.c-5.us-east-2.aws.neon.tech` |
| `NEON_S3_REGION` | `us-east-2` |
| `NEON_S3_BUCKET` | `360-public-assets` |

### Cloudflare Static Assets

Add the repository Actions secret:

- `CLOUDFLARE_API_TOKEN`

Create a Cloudflare API token for the `360DigitalCo` account with **Workers Scripts: Edit** access scoped to the existing `360-cdn` Worker. The custom domain is already configured, so the token does not need permission to change DNS or Worker routes.

The account ID is already set in `wrangler.jsonc`.

Without this token, Neon publishing still succeeds and the existing Worker continues serving assets from Neon. The direct static-asset deployment step is skipped.

## Notes

- Neon remains the durable object-storage copy.
- Cloudflare Static Assets is the delivery replica used for matching files.
- Removing a file from `assets/` does not automatically delete its Neon object.
- The Worker remains attached to the Cloudflare custom domain `cdn.360-search.com`.
