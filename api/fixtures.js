
module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  const date = req.query.date;

  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({
      error: "Invalid date. Use YYYY-MM-DD"
    });
  }

  const apiKey = process.env.API_FOOTBALL_KEY;

  if (!apiKey) {
    return res.status(500).json({
      error: "API key is not configured"
    });
  }

  try {
    const response = await fetch(
      `https://v3.football.api-sports.io/fixtures?date=${date}&timezone=Africa/Cairo`,
      {
        headers: {
          "x-apisports-key": apiKey
        }
      }
    );

    const data = await response.json();

    if (!response.ok || (
      data.errors && Object.keys(data.errors).length > 0
    )) {
      console.error("Fixtures API error:", {
        status: response.status,
        errors: data.errors
      });

      return res.status(502).json({
        error: "Football API request failed"
      });
    }

    // عرض المباريات التي لم تبدأ فقط
    const upcomingMatches = (data.response || []).filter(
      match => match.fixture?.status?.short === "NS"
    );

    data.response = upcomingMatches;
    data.results = upcomingMatches.length;

    res.setHeader(
      "Cache-Control",
      "s-maxage=60, stale-while-revalidate=120"
    );

    return res.status(200).json(data);

  } catch (error) {
    console.error("Fixtures error:", error.message);

    return res.status(500).json({
      error: "Connection failed"
    });
  }
};
