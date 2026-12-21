const PRODUCTS = [
  {
    id: "obsessed-to-be-someone-you-love",
    title: "Obsessed to be someone you love",
    artist: "CHI.",
    type: "single",
    pricing: "pay-what-you-want",
    currency: "NZD",
    minimumPrice: 0,
    suggestedPrice: 3,
    description: "A song by CHI."
  }
];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/health") {
      return Response.json({
        status: "online",
        project: "CHI. Music Store"
      });
    }

    if (url.pathname === "/r2-test") {
      try {
        await env.MUSIC_BUCKET.list({ limit: 1 });
        return Response.json({
          status: "connected",
          bucket: "chi-music"
        });
      } catch {
        return Response.json(
          { status: "error" },
          { status: 500 }
        );
      }
    }

    if (
      url.pathname === "/api/products" &&
      request.method === "GET"
    ) {
      return Response.json({ products: PRODUCTS });
    }

    if (
      url.pathname === "/api/download/obsessed-to-be-someone-you-love" &&
      request.method === "GET"
    ) {
      try {
        const file = await env.MUSIC_BUCKET.get(
          "Obsessed to be someone you love.mp3"
        );

        if (!file) {
          return new Response("Song not found.", {
            status: 404
          });
        }

        return new Response(file.body, {
          headers: {
            "Content-Type": "audio/mpeg",
            "Content-Disposition":
              'attachment; filename="Obsessed-to-be-someone-you-love.mp3"',
            "Cache-Control": "private, no-store"
          }
        });
      } catch {
        return new Response("Download unavailable.", {
          status: 500
        });
      }
    }

    return new Response("CHI. Music Store API is online.");
  }
};
