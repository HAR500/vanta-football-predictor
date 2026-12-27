
const FOOTBALL_API = "https://v3.football.api-sports.io";
const GEMINI_MODEL = "gemini-3.8-flash";
const TIMEZONE = "Africa/Cairo";

function sendError(res, status, error, details) {
  return res.status(status).json({
    success: false,
    error,
    ...(details ? { details } : {})
  });
}

async function footballRequest(path, apiKey) {
  const response = await fetch(FOOTBALL_API + path, {
    headers: { "x-apisports-key": apiKey }
  });

  let data;

  try {
    data = await response.json();
  } catch {
    console.error("Football API invalid JSON:", response.status);
    throw new Error("Football API returned invalid response");
  }

  const hasErrors =
    data.errors && Object.keys(data.errors).length > 0;

  if (!response.ok || hasErrors) {
    console.error("Football API diagnostic:", {
      status: response.status,
      errors: data.errors,
      path
    });

    throw new Error("Football data provider error");
  }

  return data;
}

function factorial(n) {
  let result = 1;
  for (let i = 2; i <= n; i++) result *= i;
  return result;
}

function poisson(k, lambda) {
  return Math.exp(-lambda) * Math.pow(lambda, k) / factorial(k);
}

function average(values) {
  if (!values.length) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function dateString(date) {
  return date.toISOString().slice(0, 10);
}

// اختيار أحدث خمس مباريات مكتملة دون استخدام last
function getTeamStats(fixtures, teamId) {
  const completedStatuses = ["FT", "AET", "PEN"];

  const recentFixtures = fixtures
    .filter(item =>
      item.fixture &&
      completedStatuses.includes(item.fixture.status?.short) &&
      item.goals?.home !== null &&
      item.goals?.away !== null &&
      Number(item.fixture.id) > 0
    )
    .sort((a, b) =>
      new Date(b.fixture.date) - new Date(a.fixture.date)
    )
    .slice(0, 5);

  const scored = [];
  const conceded = [];
  const form = [];

  for (const item of recentFixtures) {
    const isHome =
      Number(item.teams.home.id) === Number(teamId);

    const teamGoals = Number(
      isHome ? item.goals.home : item.goals.away
    );

    const opponentGoals = Number(
      isHome ? item.goals.away : item.goals.home
    );

    scored.push(teamGoals);
    conceded.push(opponentGoals);

    if (teamGoals > opponentGoals) form.push("W");
    else if (teamGoals === opponentGoals) form.push("D");
    else form.push("L");
  }

  return {
    played: scored.length,
    scored: average(scored),
    conceded: average(conceded),
    form
  };
}

// جلب سجل الفريق باستخدام الموسم والفترة الزمنية
async function getRecentTeamFixtures(teamId, season, matchDate, apiKey) {
  const endDate = new Date(`${matchDate}T23:59:59Z`);

  const startDate = new Date(endDate);
  startDate.setUTCDate(startDate.getUTCDate() - 365);

  const from = dateString(startDate);
  const to = dateString(endDate);

  const path =
    `/fixtures?team=${teamId}` +
    `&season=${season}` +
    `&from=${from}` +
    `&to=${to}` +
    `&timezone=${TIMEZONE}`;

  const data = await footballRequest(path, apiKey);

  return data.response || [];
}

function calculate(homeLambda, awayLambda) {
  const maxGoals = 10;
  const homeProbabilities = [];
  const awayProbabilities = [];

  for (let i = 0; i <= maxGoals; i++) {
    homeProbabilities.push(poisson(i, homeLambda));
    awayProbabilities.push(poisson(i, awayLambda));
  }

  let homeWin = 0;
  let draw = 0;
  let awayWin = 0;
  let over25 = 0;
  let bttsYes = 0;

  let bestScore = {
    home: 0,
    away: 0,
    probability: 0
  };

  for (let h = 0; h <= maxGoals; h++) {
    for (let a = 0; a <= maxGoals; a++) {
      const probability =
        homeProbabilities[h] * awayProbabilities[a];

      if (h > a) homeWin += probability;
      else if (h === a) draw += probability;
      else awayWin += probability;

      if (h + a > 2) over25 += probability;
      if (h > 0 && a > 0) bttsYes += probability;

      if (probability > bestScore.probability) {
        bestScore = {
          home: h,
          away: a,
          probability
        };
      }
    }
  }

  return {
    homeWin,
    draw,
    awayWin,
    over25,
    under25: 1 - over25,
    bttsYes,
    bttsNo: 1 - bttsYes,
    bestScore
  };
}

function percent(value) {
  return Number((value * 100).toFixed(1));
}

async function explainWithGemini(
  apiKey,
  match,
  stats,
  expectedGoals,
  markets
) {
  const prompt = `
أنت محلل كرة قدم. اكتب تحليلًا عربيًا واضحًا للمباراة التالية.

المباراة: ${match.home} ضد ${match.away}
البطولة: ${match.league}

${match.home}:
عدد المباريات: ${stats.home.played}
متوسط الأهداف المسجلة: ${stats.home.scored.toFixed(2)}
متوسط الأهداف المستقبلة: ${stats.home.conceded.toFixed(2)}
آخر النتائج: ${stats.home.form.join(" - ")}

${match.away}:
عدد المباريات: ${stats.away.played}
متوسط الأهداف المسجلة: ${stats.away.scored.toFixed(2)}
متوسط الأهداف المستقبلة: ${stats.away.conceded.toFixed(2)}
آخر النتائج: ${stats.away.form.join(" - ")}

الأهداف المتوقعة حسابيًا:
${match.home}: ${expectedGoals.home}
${match.away}: ${expectedGoals.away}

الاحتمالات:
فوز صاحب الأرض: ${percent(markets.homeWin)}%
التعادل: ${percent(markets.draw)}%
فوز الضيف: ${percent(markets.awayWin)}%
أكثر من 2.5 هدف: ${percent(markets.over25)}%
تسجيل الفريقين: ${percent(markets.bttsYes)}%

اشرح مستوى الفريقين ونقاط القوة والضعف الظاهرة في البيانات.
اشرح الاحتمالات بلغة بسيطة.
لا تخترع إصابات أو تشكيلات أو إحصائيات غير متاحة.
وضح أن التوقع احتمالي وليس ضمانًا للنتيجة.
لا تقدم توصية مراهنات أو ضمان ربح.
`;

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify({
        contents: [
          { parts: [{ text: prompt }] }
        ],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 1200
        }
      })
    }
  );

  const data = await response.json();

  if (!response.ok) {
    console.error("Gemini diagnostic:", {
      status: response.status,
      error: data.error || "Unknown Gemini error"
    });

    throw new Error("Gemini request failed");
  }

  const explanation = data.candidates?.[0]?.content?.parts
    ?.map(part => part.text || "")
    .join("\n")
    .trim();

  if (!explanation) {
    throw new Error("Gemini returned empty explanation");
  }

  return explanation;
}

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return sendError(res, 405, "Method not allowed");
  }

  const fixtureId = Number(req.query.fixtureId);

  if (!Number.isInteger(fixtureId) || fixtureId <= 0) {
    return sendError(res, 400, "Invalid fixtureId");
  }

  const footballKey = process.env.API_FOOTBALL_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;

  if (!footballKey) {
    return sendError(
      res,
      500,
      "API_FOOTBALL_KEY is not configured"
    );
  }

  try {
    const fixtureData = await footballRequest(
      `/fixtures?id=${fixtureId}&timezone=${TIMEZONE}`,
      footballKey
    );

    const fixtureItem = fixtureData.response?.[0];

    if (!fixtureItem) {
      return sendError(res, 404, "Match not found");
    }

    const fixture = fixtureItem.fixture;
    const teams = fixtureItem.teams;
    const league = fixtureItem.league;

    if (fixture.status.short !== "NS") {
      return sendError(
        res,
        422,
        "Analysis is available for not-started matches only"
      );
    }

    const matchDate = fixture.date.slice(0, 10);
    const season = Number(
      league.season || new Date(fixture.date).getUTCFullYear()
    );

    if (!Number.isInteger(season) || season < 1900) {
      return sendError(res, 422, "Invalid competition season");
    }

    const [homeHistory, awayHistory] = await Promise.all([
      getRecentTeamFixtures(
        teams.home.id,
        season,
        matchDate,
        footballKey
      ),
      getRecentTeamFixtures(
        teams.away.id,
        season,
        matchDate,
        footballKey
      )
    ]);

    const homeStats = getTeamStats(
      homeHistory,
      teams.home.id
    );

    const awayStats = getTeamStats(
      awayHistory,
      teams.away.id
    );

    if (homeStats.played < 3 || awayStats.played < 3) {
      return sendError(
        res,
        422,
        "Not enough recent match data",
        "At least 3 completed matches are required for each team."
      );
    }

    const homeLambda = clamp(
      (homeStats.scored + awayStats.conceded) / 2,
      0.15,
      4.5
    );

    const awayLambda = clamp(
      (awayStats.scored + homeStats.conceded) / 2,
      0.15,
      4.5
    );

    const probabilities = calculate(
      homeLambda,
      awayLambda
    );

    const markets = {
      homeWin: probabilities.homeWin,
      draw: probabilities.draw,
      awayWin: probabilities.awayWin,
      over25: probabilities.over25,
      under25: probabilities.under25,
      bttsYes: probabilities.bttsYes,
      bttsNo: probabilities.bttsNo
    };

    const marketLabels = {
      homeWin: `فوز ${teams.home.name}`,
      draw: "التعادل",
      awayWin: `فوز ${teams.away.name}`,
      over25: "أكثر من 2.5 هدف",
      under25: "أقل من 2.5 هدف",
      bttsYes: "الفريقان يسجلان",
      bttsNo: "أحد الفريقين لا يسجل"
    };

    const eligible90 = Object.entries(markets)
      .filter(([, probability]) => probability >= 0.90)
      .map(([key, probability]) => ({
        market: key,
        label: marketLabels[key],
        probability: percent(probability)
      }));

    const match = {
      fixtureId,
      home: teams.home.name,
      away: teams.away.name,
      league: league.name,
      country: league.country,
      kickoff: fixture.date,
      timezone: TIMEZONE
    };

    const stats = {
      home: homeStats,
      away: awayStats
    };

    const expectedGoals = {
      home: Number(homeLambda.toFixed(2)),
      away: Number(awayLambda.toFixed(2))
    };

    let explanation;
    let aiStatus = "fallback";

    if (geminiKey) {
      try {
        explanation = await explainWithGemini(
          geminiKey,
          match,
          stats,
          expectedGoals,
          markets
        );

        aiStatus = "success";
      } catch (error) {
        console.error("Gemini analysis failed:", error.message);
      }
    } else {
      console.warn("GEMINI_API_KEY is not configured");
    }

    if (!explanation) {
      explanation =
        "تم إنشاء التوقع باستخدام نموذج إحصائي يعتمد على " +
        "متوسط الأهداف المسجلة والمستقبلة في آخر المباريات المتاحة. " +
        "لم يتم الحصول على شرح الذكاء الاصطناعي في هذه المحاولة. " +
        "الاحتمالات تقديرية ولا تضمن نتيجة المباراة.";
    }

    return res.status(200).json({
      success: true,
      match,
      recentForm: {
        home: {
          played: homeStats.played,
          form: homeStats.form,
          goalsScoredAverage: Number(homeStats.scored.toFixed(2)),
          goalsConcededAverage: Number(homeStats.conceded.toFixed(2))
        },
        away: {
          played: awayStats.played,
          form: awayStats.form,
          goalsScoredAverage: Number(awayStats.scored.toFixed(2)),
          goalsConcededAverage: Number(awayStats.conceded.toFixed(2))
        }
      },
      expectedGoals,
      predictedScore: {
        home: probabilities.bestScore.home,
        away: probabilities.bestScore.away,
        probability: percent(probabilities.bestScore.probability)
      },
      markets: {
        homeWin: percent(markets.homeWin),
        draw: percent(markets.draw),
        awayWin: percent(markets.awayWin),
        over25: percent(markets.over25),
        under25: percent(markets.under25),
        bttsYes: percent(markets.bttsYes),
        bttsNo: percent(markets.bttsNo)
      },
      eligible90,
      explanation,
      aiStatus,
      dataSource: "API-Football",
      model: GEMINI_MODEL,
      updatedAt: new Date().toISOString(),
      note:
        "التوقعات احتمالية وليست ضمانًا للنتيجة. " +
        "حد 90% معيار تصفية وليس دقة مضمونة."
    });

  } catch (error) {
    console.error("Analysis error:", error.message);

    return sendError(res, 500, "Analysis failed");
  }
};
