
module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const fixtureId = req.query.fixtureId;
  const apiKey = process.env.API_FOOTBALL_KEY;

  if (!fixtureId || !/^\d+$/.test(fixtureId)) {
    return res.status(400).json({ error: "Invalid fixtureId" });
  }

  if (!apiKey) {
    return res.status(500).json({ error: "API key is missing" });
  }

  const headers = { "x-apisports-key": apiKey };
  const base = "https://v3.football.api-sports.io";

  async function api(path) {
    const response = await fetch(base + path, { headers });
    const data = await response.json();

    if (!response.ok || (data.errors && Object.keys(data.errors).length)) {
      throw new Error("Football API request failed");
    }

    return data.response || [];
  }

  function averageStats(matches, teamId) {
    let scored = 0;
    let conceded = 0;
    let count = 0;
    let wins = 0;

    for (const match of matches) {
      if (match.goals.home === null || match.goals.away === null) continue;

      const isHome = match.teams.home.id === teamId;
      const goalsFor = isHome ? match.goals.home : match.goals.away;
      const goalsAgainst = isHome ? match.goals.away : match.goals.home;

      scored += goalsFor;
      conceded += goalsAgainst;
      if (goalsFor > goalsAgainst) wins++;
      count++;
    }

    if (!count) return null;

    return {
      matches: count,
      goalsScored: Number((scored / count).toFixed(2)),
      goalsConceded: Number((conceded / count).toFixed(2)),
      wins
    };
  }

  function poisson(k, lambda) {
    let factorial = 1;
    for (let i = 2; i <= k; i++) factorial *= i;
    return Math.exp(-lambda) * Math.pow(lambda, k) / factorial;
  }

  try {
    const fixtures = await api(`/fixtures?id=${fixtureId}`);
    if (!fixtures.length) {
      return res.status(404).json({ error: "Match not found" });
    }

    const fixture = fixtures[0];

    if (fixture.fixture.status.short !== "NS") {
      return res.status(400).json({
        error: "Analysis is available for not-started matches only"
      });
    }

    const homeId = fixture.teams.home.id;
    const awayId = fixture.teams.away.id;

    const [homeMatches, awayMatches] = await Promise.all([
      api(`/fixtures?team=${homeId}&last=5&status=FT`),
      api(`/fixtures?team=${awayId}&last=5&status=FT`)
    ]);

    const home = averageStats(homeMatches, homeId);
    const away = averageStats(awayMatches, awayId);

    if (!home || !away) {
      return res.status(422).json({
        error: "Not enough previous match data"
      });
    }

    const homeLambda = Math.max(
      0.2,
      Math.min(4, (home.goalsScored + away.goalsConceded) / 2 * 1.08)
    );

    const awayLambda = Math.max(
      0.2,
      Math.min(4, (away.goalsScored + home.goalsConceded) / 2)
    );

    let win = 0, draw = 0, lose = 0;
    let over25 = 0, btts = 0;
    let best = { probability: 0, home: 0, away: 0 };

    for (let h = 0; h <= 8; h++) {
      for (let a = 0; a <= 8; a++) {
        const probability =
          poisson(h, homeLambda) * poisson(a, awayLambda);

        if (h > a) win += probability;
        else if (h === a) draw += probability;
        else lose += probability;

        if (h + a >= 3) over25 += probability;
        if (h > 0 && a > 0) btts += probability;

        if (probability > best.probability) {
          best = { probability, home: h, away: a };
        }
      }
    }

    const percent = value => Number((value * 100).toFixed(1));

    const markets = [
      { name: "فوز صاحب الأرض", probability: percent(win) },
      { name: "تعادل", probability: percent(draw) },
      { name: "فوز الضيف", probability: percent(lose) },
      { name: "أكثر من 2.5 هدف", probability: percent(over25) },
      { name: "الفريقان يسجلان", probability: percent(btts) }
    ];

    markets.sort((a, b) => b.probability - a.probability);

    return res.status(200).json({
      match: {
        home: fixture.teams.home.name,
        away: fixture.teams.away.name,
        league: fixture.league.name
      },
      recentForm: { home, away },
      expectedGoals: {
        home: Number(homeLambda.toFixed(2)),
        away: Number(awayLambda.toFixed(2))
      },
      predictedScore: `${best.home} - ${best.away}`,
      markets,
      eligible90: markets.filter(m => m.probability >= 90),
      note: "احتمالات رياضية تقديرية وليست ضمانًا أو ثقة معايرة تاريخيًا."
    });

  } catch (error) {
    return res.status(500).json({
      error: "Analysis failed",
      message: error.message
    });
  }
};
