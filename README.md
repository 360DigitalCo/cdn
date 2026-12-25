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
- The CDN currently applies short caching headers, so allow a few minutes for cached content to refresh.
