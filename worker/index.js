const ORIGIN = "https://br-jolly-term-aynwidb9.storage.c-5.us-east-2.aws.neon.tech";
const BUCKET = "360-public-assets";

const BROWSER_CACHE_CONTROL = "public, max-age=60";
const EDGE_CACHE_CONTROL = "public, max-age=600, stale-while-revalidate=3600, stale-if-error=86400";

const SHARED_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Timing-Allow-Origin": "*",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer"
};

function responseHeaders(originHeaders, cacheable, key) {
  const headers = new Headers(originHeaders);

  for (const [name, value] of Object.entries(SHARED_HEADERS)) {
    headers.set(name, value);
  }

  if (cacheable) {
    const safeTag = key.replace(/[^A-Za-z0-9_-]/g, "-");
    headers.set("Cache-Control", BROWSER_CACHE_CONTROL);
    headers.set("Cloudflare-CDN-Cache-Control", EDGE_CACHE_CONTROL);
    headers.set("Cache-Tag", `360-cdn,360-cdn-${safeTag}`);
  } else {
    headers.set("Cache-Control", "no-store");
    headers.delete("Cloudflare-CDN-Cache-Control");
    headers.delete("Cache-Tag");
  }

  return headers;
}

export default {
  async fetch(request) {
    const url = new URL(request.url);

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", {
        status: 405,
        headers: {
          ...SHARED_HEADERS,
          "Allow": "GET, HEAD",
          "Cache-Control": "no-store"
        }
      });
    }

    let key;

    try {
      key = decodeURIComponent(url.pathname);
    } catch {
      return new Response("Bad request", {
        status: 400,
        headers: { ...SHARED_HEADERS, "Cache-Control": "no-store" }
      });
    }

    while (key.startsWith("/")) {
      key = key.slice(1);
    }

    if (
      !key ||
      key.includes("\\") ||
      key.includes(String.fromCharCode(0)) ||
      key.split("/").some(part => part === "." || part === "..")
    ) {
      return new Response("Not found", {
        status: 404,
        headers: { ...SHARED_HEADERS, "Cache-Control": "no-store" }
      });
    }

    const originUrl = new URL(ORIGIN);
    originUrl.pathname = "/" + BUCKET + "/" + key.split("/").map(encodeURIComponent).join("/");
    originUrl.search = "";

    const originHeaders = new Headers();
    originHeaders.set("Accept", request.headers.get("Accept") || "*/*");

    const ifNoneMatch = request.headers.get("If-None-Match");
    if (ifNoneMatch) {
      originHeaders.set("If-None-Match", ifNoneMatch);
    }

    const ifModifiedSince = request.headers.get("If-Modified-Since");
    if (ifModifiedSince) {
      originHeaders.set("If-Modified-Since", ifModifiedSince);
    }

    let originResponse;

    try {
      originResponse = await fetch(new Request(originUrl, {
        method: request.method,
        headers: originHeaders
      }));
    } catch {
      return new Response("Bad gateway", {
        status: 502,
        headers: { ...SHARED_HEADERS, "Cache-Control": "no-store" }
      });
    }

    const cacheable = originResponse.ok || originResponse.status === 304;
    const headers = responseHeaders(originResponse.headers, cacheable, key);

    return new Response(originResponse.body, {
      status: originResponse.status,
      statusText: originResponse.statusText,
      headers
    });
  }
};
