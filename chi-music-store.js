
const PRODUCTS = [
  {
    id: "obsessed-to-be-someone-you-love",
    title: "Obsessed to be someone you love",
    artist: "chi.",
    type: "single",
    pricing: "three-tier",
    currency: "NZD",
    minimumPrice: 5,
    suggestedPrice: 5,
    description: "A song by chi.",
    r2Key: "Obsessed to be someone you love.mp3",
    downloadName: "Obsessed-to-be-someone-you-love.mp3",
    packageR2Key: "packages/obsessed-to-be-someone-you-love-complete-package.zip",
    packageDownloadName: "Obsessed-to-be-someone-you-love-complete-package.zip"
  },
  {
    id: "emilia",
    title: "Emilia",
    artist: "chi.",
    type: "single",
    pricing: "three-tier",
    currency: "NZD",
    minimumPrice: 5,
    suggestedPrice: 5,
    description: "A song by chi.",
    r2Key: "Emilia.mp3",
    downloadName: "Emilia.mp3",
    packageR2Key: "packages/emilia-complete-package.zip",
    packageDownloadName: "Emilia-complete-package.zip"
  }
];

const SITE_URL = "https://madebychi.com";

const ALLOWED_ORIGINS = [
  "https://madebychi.com",
  "https://www.madebychi.com",
  "https://chi-40.github.io",
  "http://127.0.0.1:5500",
  "http://localhost:5500"
];

function corsHeaders(origin = "") {
  const headers = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };

  if (ALLOWED_ORIGINS.includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }

  return headers;
}

function json(data, status = 200, origin = "") {
  return Response.json(data, {
    status,
    headers: corsHeaders(origin)
  });
}

function findProduct(id) {
  return PRODUCTS.find((product) => product.id === id);
}

async function getSong(env, product) {
  const file = await env.MUSIC_BUCKET.get(product.r2Key);

  if (!file) {
    return new Response("Song not found in the music bucket.", {
      status: 404,
      headers: { "Cache-Control": "no-store" }
    });
  }

  return new Response(file.body, {
    headers: {
      "Content-Type": "audio/mpeg",
      "Content-Disposition": `attachment; filename="${product.downloadName}"`,
      "Cache-Control": "private, no-store"
    }
  });
}

async function getCompletePackage(env, product) {
  const file = await env.MUSIC_BUCKET.get(product.packageR2Key);

  if (!file) {
    return new Response("Complete package is not uploaded yet.", {
      status: 404,
      headers: { "Cache-Control": "no-store" }
    });
  }

  return new Response(file.body, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${product.packageDownloadName}"`,
      "Cache-Control": "private, no-store"
    }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";

    if (request.method === "OPTIONS") {
      if (origin && !ALLOWED_ORIGINS.includes(origin)) {
        return new Response("Origin not allowed", { status: 403 });
      }

      return new Response(null, {
        status: 204,
        headers: corsHeaders(origin)
      });
    }

    // Health check
    if (url.pathname === "/health" && request.method === "GET") {
      return json({
        status: "online",
        project: "chi. Music Room"
      }, 200, origin);
    }

    // R2 connection test
    if (url.pathname === "/r2-test" && request.method === "GET") {
      try {
        await env.MUSIC_BUCKET.list({ limit: 1 });

        return json({
          status: "connected",
          bucket: "chi-music"
        }, 200, origin);
      } catch {
        return json({ status: "error" }, 500, origin);
      }
    }

    // Temporary Stripe connection test
    if (url.pathname === "/stripe-test" && request.method === "GET") {
      try {
        const response = await fetch("https://api.stripe.com/v1/account", {
          headers: {
            Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`
          }
        });

        const data = await response.json();

        return json({
          connected: response.ok,
          account: data.id || null,
          error: data.error?.message || null
        }, response.ok ? 200 : 502, origin);
      } catch {
        return json({
          connected: false,
          error: "Connection failed."
        }, 500, origin);
      }
    }

    // Product list
    if (url.pathname === "/api/products" && request.method === "GET") {
      return json({
        products: PRODUCTS.map(({
          r2Key,
          downloadName,
          packageR2Key,
          packageDownloadName,
          ...publicProduct
        }) => publicProduct)
      }, 200, origin);
    }

    // Stripe checkout
    if (url.pathname === "/api/checkout" && request.method === "POST") {
      try {
        const body = await request.json();
        const product = findProduct(body.productId);
        const tier = body.tier;

        if (!product) {
          return json({ error: "Invalid product." }, 400, origin);
        }

        if (!["song", "package", "support"].includes(tier)) {
          return json({ error: "Invalid purchase option." }, 400, origin);
        }

        let amount;

        if (tier === "song") {
          amount = 3;
        } else if (tier === "package") {
          amount = 5;
        } else {
          amount = Number(body.amount);
        }

        if (
          !Number.isFinite(amount) ||
          amount < (tier === "support" ? 5 : 0) ||
          amount > 1000
        ) {
          return json({
            error: "Support amounts must be between NZ$5 and NZ$1,000."
          }, 400, origin);
        }

        if (tier !== "song") {
          const packageExists = await env.MUSIC_BUCKET.head(
            product.packageR2Key
          );

          if (!packageExists) {
            return json({
              error: "The complete package is being prepared and is not available yet."
            }, 409, origin);
          }
        }

        const cents = Math.round(amount * 100);

        const tierName = tier === "song"
          ? "Just the song"
          : "Complete package";

        const description = tier === "song"
          ? "MP3 download."
          : "MP3, lyrics PDF, personal note, and high-resolution artwork.";

        const productName = tier === "support"
          ? `${product.title} — Complete package + support`
          : `${product.title} — ${tierName}`;

        const returnOrigin = origin === "https://chi-40.github.io"
          ? SITE_URL
          : ALLOWED_ORIGINS.includes(origin)
            ? origin
            : SITE_URL;

        const returnURL = `${returnOrigin}/music-room.html`;
        const params = new URLSearchParams();

        params.set("mode", "payment");

        params.set(
          "success_url",
          `${returnURL}?payment=success&product_id=${encodeURIComponent(product.id)}&tier=${encodeURIComponent(tier)}&session_id={CHECKOUT_SESSION_ID}`
        );

        params.set(
          "cancel_url",
          `${returnURL}?payment=cancelled&product_id=${encodeURIComponent(product.id)}&tier=${encodeURIComponent(tier)}`
        );

        params.set("line_items[0][quantity]", "1");
        params.set("line_items[0][price_data][currency]", "nzd");
        params.set("line_items[0][price_data][unit_amount]", String(cents));
        params.set("line_items[0][price_data][product_data][name]", productName);
        params.set("line_items[0][price_data][product_data][description]", description);
        params.set("metadata[product_id]", product.id);
        params.set("metadata[tier]", tier);

        const stripeResponse = await fetch(
          "https://api.stripe.com/v1/checkout/sessions",
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
              "Content-Type": "application/x-www-form-urlencoded"
            },
            body: params
          }
        );

        const session = await stripeResponse.json();

        if (!stripeResponse.ok) {
          return json({
            error: "Could not create checkout session.",
            details: session.error?.message || "Stripe error."
          }, 502, origin);
        }

        return json({
          url: session.url,
          sessionId: session.id
        }, 200, origin);

      } catch (error) {
        console.error("Checkout error:", error);

        return json({
          error: "Checkout could not be started."
        }, 500, origin);
      }
    }

    // Stripe webhook
    if (url.pathname === "/api/stripe-webhook" && request.method === "POST") {
      const webhookSecret = env.STRIPE_WEBHOOK_SECRET;

      if (
        !webhookSecret ||
        !env.RESEND_API_KEY ||
        !env.RESEND_FROM_EMAIL ||
        !env.EMAIL_EVENTS
      ) {
        return new Response("Webhook configuration missing", {
          status: 500
        });
      }

      const body = await request.text();
      const signatureHeader = request.headers.get("Stripe-Signature");

      if (!signatureHeader) {
        return new Response("Missing Stripe signature", {
          status: 400
        });
      }

      const signatureParts = signatureHeader.split(",");
      const timestamp = signatureParts
        .find(part => part.startsWith("t="))
        ?.slice(2);

      const signatures = signatureParts
        .filter(part => part.startsWith("v1="))
        .map(part => part.slice(3));

      if (
        !timestamp ||
        !signatures.length ||
        Math.abs(Date.now() / 1000 - Number(timestamp)) > 300
      ) {
        return new Response("Invalid webhook timestamp", {
          status: 400
        });
      }

      const key = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(webhookSecret),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"]
      );

      const signedPayload = `${timestamp}.${body}`;

      const digest = await crypto.subtle.sign(
        "HMAC",
        key,
        new TextEncoder().encode(signedPayload)
      );

      const expectedSignature = Array.from(new Uint8Array(digest))
        .map(byte => byte.toString(16).padStart(2, "0"))
        .join("");

      const signatureIsValid = signatures.some(signature => {
        if (signature.length !== expectedSignature.length) {
          return false;
        }

        let difference = 0;

        for (let i = 0; i < signature.length; i++) {
          difference |= signature.charCodeAt(i) ^
            expectedSignature.charCodeAt(i);
        }

        return difference === 0;
      });

      if (!signatureIsValid) {
        return new Response("Invalid webhook signature", {
          status: 400
        });
      }

      let event;

      try {
        event = JSON.parse(body);
      } catch {
        return new Response("Invalid JSON", {
          status: 400
        });
      }

      if (
        event.type !== "checkout.session.completed" &&
        event.type !== "checkout.session.async_payment_succeeded"
      ) {
        return new Response("Event ignored", {
          status: 200
        });
      }

      if (await env.EMAIL_EVENTS.get(event.id)) {
        return new Response("Already processed", {
          status: 200
        });
      }

      const session = event.data?.object;

      if (!session || session.payment_status !== "paid") {
        return new Response("Payment not completed", {
          status: 400
        });
      }

      const productId = session.metadata?.product_id;
      const tier = session.metadata?.tier;
      const product = findProduct(productId);

      if (!product || !["song", "package", "support"].includes(tier)) {
        return new Response("Invalid product or tier", {
          status: 400
        });
      }

      const amount = session.amount_total;

      const validAmount =
        (tier === "song" && amount === 300) ||
        (tier === "package" && amount === 500) ||
        (tier === "support" && amount >= 500 && amount <= 100000);

      if (session.currency !== "nzd" || !validAmount) {
        return new Response("Invalid payment amount", {
          status: 400
        });
      }

      const customerEmail =
        session.customer_details?.email || session.customer_email;

      if (!customerEmail) {
        return new Response("Customer email missing", {
          status: 400
        });
      }

      const downloadUrl = new URL(
        `/api/paid-download/${encodeURIComponent(productId)}?session_id=${encodeURIComponent(session.id)}`,
        url.origin
      ).toString();

      const purchaseType = tier === "song"
        ? "Song download"
        : tier === "support"
          ? "Support purchase"
          : "Complete package";

      const amountPaid = (amount / 100).toFixed(2);
      const customerName = session.customer_details?.name || "there";

      const emailResponse = await fetch(
        "https://api.resend.com/emails",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${env.RESEND_API_KEY}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            from: env.RESEND_FROM_EMAIL,
            to: [customerEmail],
            subject: `Your chi. purchase: ${product.title}`,
            text: `Hi ${customerName},

Thank you for supporting chi.

Your purchase of "${product.title}" was successful.

Purchase type: ${purchaseType}
Amount paid: NZ$${amountPaid}

You can download your purchase using this link:

${downloadUrl}

Keep this email somewhere safe so you can access your download again.

Thank you,
chi.`
          })
        }
      );

      if (!emailResponse.ok) {
        const errorDetails = await emailResponse.text();
        console.error("Resend error:", errorDetails);

        return new Response("Email delivery failed", {
          status: 500
        });
      }

      await env.EMAIL_EVENTS.put(event.id, "sent", {
        expirationTtl: 60 * 60 * 24 * 90
      });

      return new Response("Payment confirmed and email sent", {
        status: 200
      });
    }

    // Paid download
    const paidDownloadMatch = url.pathname.match(
      /^\/api\/paid-download\/([^/]+)$/
    );

    if (paidDownloadMatch && request.method === "GET") {
      const product = findProduct(
        decodeURIComponent(paidDownloadMatch[1])
      );

      if (!product) {
        return json({ error: "Invalid product." }, 404, origin);
      }

      try {
        const sessionId = url.searchParams.get("session_id");

        if (!sessionId || !sessionId.startsWith("cs_")) {
          return json({
            error: "A valid checkout session is required."
          }, 400, origin);
        }

        const stripeResponse = await fetch(
          `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
          {
            headers: {
              Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`
            }
          }
        );

        const session = await stripeResponse.json();

        if (!stripeResponse.ok) {
          return json({
            error: "Could not verify payment."
          }, 400, origin);
        }

        const tier = session.metadata?.tier;

        const amountIsValid = tier === "song"
          ? session.amount_total === 300
          : tier === "package"
            ? session.amount_total === 500
            : tier === "support"
              ? Number.isInteger(session.amount_total) &&
                session.amount_total >= 500 &&
                session.amount_total <= 100000
              : false;

        if (
          session.payment_status !== "paid" ||
          session.metadata?.product_id !== product.id ||
          !["song", "package", "support"].includes(tier) ||
          session.currency !== "nzd" ||
          !amountIsValid
        ) {
          return json({
            error: "Payment has not been verified for this download."
          }, 403, origin);
        }

        const file = tier === "song"
          ? await getSong(env, product)
          : await getCompletePackage(env, product);

        const headers = new Headers(file.headers);

        Object.entries(corsHeaders(origin)).forEach(([key, value]) => {
          headers.set(key, value);
        });

        return new Response(file.body, {
          status: file.status,
          headers
        });

      } catch (error) {
        console.error("Download error:", error);

        return json({
          error: "Paid download unavailable."
        }, 500, origin);
      }
    }

    return json({
      message: "chi. Music Room API is online."
    }, 200, origin);
  }
};
