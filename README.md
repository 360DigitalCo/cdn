# 360 CDN

Static files are stored in Neon Object Storage and served through the Cloudflare Worker at:

`https://cdn.360-search.com/`

## Publish a file

1. Add the file to `assets/`.
2. Commit and push to `main`.
3. The GitHub Actions workflow uploads the contents of `assets/` to the Neon bucket root.

The folder name is not part of the public URL. For example:

| Repository path | Public URL |
| --- | --- |
| `assets/main.js` | `https://cdn.360-search.com/main.js` |
| `assets/css/site.css` | `https://cdn.360-search.com/css/site.css` |

You can also run the workflow manually from the Actions tab.

## Edge delivery

The Cloudflare Worker source is in `worker/index.js`, with its settings in `wrangler.jsonc`.

Cloudflare Worker Cache is enabled with cross-version caching disabled. A Worker deployment therefore starts with a clean cache, so a code or delivery-policy change cannot keep serving a response produced by the previous Worker version.

Successful assets use these cache policies:

- Browsers: `Cache-Control: public, max-age=60`
- Cloudflare edge: `Cloudflare-CDN-Cache-Control: public, max-age=600, stale-while-revalidate=3600, stale-if-error=86400`

The edge may serve an asset for ten minutes before refreshing it. Once stale, Cloudflare can serve it while refreshing in the background. The Worker also emits per-file cache tags for targeted cache operations. Errors and missing files are not cached.

The `Timing-Allow-Origin: *` header allows pages on other origins to read detailed Resource Timing measurements for CDN assets.

## Speed checks

The speed workflow runs after successful Neon publishing, can be started manually, and also runs every six hours. It only compares files that exist in both repositories with identical source bytes. It verifies the remote response bodies, warms both endpoints, then takes nine alternating measurements and reports median time-to-first-byte, total download time, protocol, edge-cache status, and cache-hit rate.

## GitHub configuration

Add these repository **Actions secrets**:

- `AWS_ACCESS_KEY_ID`
- `AWS_SECRET_ACCESS_KEY`

Add these repository **Actions variables**:

| Variable | Value |
| --- | --- |
| `NEON_S3_ENDPOINT` | `https://br-jolly-term-aynwidb9.storage.c-5.us-east-2.aws.neon.tech` |
| `NEON_S3_REGION` | `us-east-2` |
| `NEON_S3_BUCKET` | `360-public-assets` |

Use the Neon Object Storage credential values provided separately for the two secrets. Never put credentials in this repository or in an asset.

## Notes

- Files are uploaded to Neon, not served from GitHub Pages.
- The upload is additive: removing a file from `assets/` does not automatically delete its Neon object.
- The Worker is attached to the Cloudflare custom domain `cdn.360-search.com`.
