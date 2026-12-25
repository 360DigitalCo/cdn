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

Cloudflare Worker Cache is enabled and tiered. A Worker deployment starts with a clean Worker cache, so code or delivery-policy changes cannot keep serving a response produced by an older Worker version.

Successful assets use these cache policies:

- Browsers: `Cache-Control: public, max-age=60`
- Cloudflare Worker edge: `Cloudflare-CDN-Cache-Control: public, max-age=600, stale-while-revalidate=3600, stale-if-error=86400`
- Neon subrequests: a separate Cloudflare cache with a 60-second TTL for successful objects, a 5-second TTL for missing objects, and no caching for server errors.

The separate Neon fetch cache helps refill a Worker cache miss without repeatedly contacting Neon. Its short TTL limits stale-content exposure. Diagnostic response headers expose the Neon subrequest cache status without exposing credentials.

## Speed checks

The speed workflow runs after successful Neon publishing, can be started manually, and runs every hour. It only compares files that exist in both repositories with identical source bytes. It verifies the remote content, takes 21 alternating warm measurements, records DNS/TCP/TLS/TTFB/download timings, checks outer Worker-cache hits, measures unique-query requests that bypass the outer Worker cache, and optionally measures the direct Neon object endpoint for diagnosis.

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
