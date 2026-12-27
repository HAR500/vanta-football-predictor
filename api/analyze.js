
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

  const data = await response.json();

  if (
    !response.ok ||
    (data.errors && Object.keys(data.errors).length > 0)
  ) {
    console.error("Football API diagnostic:", {
      status: response.status,
      errors: data.errors,
      path
    });

    throw new Error("Football data provider error");
  }

  return data;
}

function numberValue(value) {
  if (value === null || value === undefined) return null;

  const parsed = Number.parseFloat(
    String(value).replace("%", "")
  );

  return Number.isFinite(parsed) ? parsed : null;
}

function percentValue(value) {
  const parsed = numberValue(value);
  return parsed === null ? null : parsed;
}

function factorial(n) {
  let result = 1;
  for (let i = 2; i <= n; i++) result *= i;
  return result;
}

function poisson(k, lambda) {
  return Math.exp(-lambda) * Math.pow(lambda, k) / factorial(k);
}

function calculateGoals(homeGoals, awayGoals) {
  const maxGoals = 10;
  let over25 = 0;
  let bttsYes = 0;
  let best = { home: 0, away: 0, probability: 0 };

  for (let h = 0; h <= maxGoals; h++) {
    for (let a = 0; a <= maxGoals; a++) {
      const probability =
        poisson(h, homeGoals) * poisson(a, awayGoals);

      if (h + a > 2) over25 += probability;
      if (h > 0 && a > 0) bttsYes += probability;

      if (probability > best.probability) {
        best = { home: h, away: a, probability };
      }
    }
  }

  return {
    over25,
    under25: 1 - over25,
    bttsYes,
    bttsNo: 1 - bttsYes,
    best
  };
}

function pct(value) {
  return value === null ? null : Number(value.toFixed(1));
}

async function explainWithGemini(apiKey, match, prediction) {
  const prompt = `
أنت محلل كرة قدم. اشرح التوقع التالي باللغة العربية الواضحة.

المباراة: ${match.home} ضد ${match.away}
البطولة: ${match.league}

الفائز المتوقع حسب مصدر البيانات:
${prediction.winner || "غير محدد"}

نصيحة نموذج البيانات:
${prediction.advice || "غير متاحة"}

احتمالات المباراة:
فوز صاحب الأرض: ${prediction.homeWin}%
التعادل: ${prediction.draw}%
فوز الضيف: ${prediction.awayWin}%

الأهداف المتوقعة:
صاحب الأرض: ${prediction.homeGoals}
الضيف: ${prediction.awayGoals}

المقارنة الإحصائية المتاحة:
${JSON.stringify(prediction.comparison || {})}

اشرح معنى التوقع والاحتمالات.
اذكر العوامل التي تظهر في البيانات فقط.
لا تخترع إصابات أو تشكيلات أو نتائج سابقة.
لا تعتبر التوقع ضمانًا للنتيجة.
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
        contents: [{ parts: [{ text: prompt }] }],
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

  const text = data.candidates?.[0]?.content?.parts
    ?.map(part => part.text || "")
    .join("\n")
    .trim();

  if (!text) throw new Error("Empty Gemini response");

  return text;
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
    return sendError(res, 500, "API_FOOTBALL_KEY is not configured");
  }

  try {
    const fixtureData = await footballRequest(
      `/fixtures?id=${fixtureId}&timezone=${TIMEZONE}`,
      footballKey
    );

    const item = fixtureData.response?.[0];

    if (!item) {
      return sendError(res, 404, "Match not found");
    }

    const fixture = item.fixture;
    const teams = item.teams;
    const league = item.league;

    if (fixture.status.short !== "NS") {
      return sendError(
        res,
        422,
        "Analysis is available for not-started matches only"
      );
    }

    const predictionData = await footballRequest(
      `/predictions?fixture=${fixtureId}`,
      footballKey
    );

    const predictionItem = predictionData.response?.[0];

    if (!predictionItem?.predictions) {
      return sendError(
        res,
        422,
        "Prediction data is not available for this match"
      );
    }

    const p = predictionItem.predictions;

    const homeWin = numberValue(p.percent?.home);
    const draw = numberValue(p.percent?.draw);
    const awayWin = numberValue(p.percent?.away);

    const homeGoals = numberValue(p.goals?.home);
    const awayGoals = numberValue(p.goals?.away);

    if (
      homeWin === null ||
      draw === null ||
      awayWin === null ||
      homeGoals === null ||
      awayGoals === null
    ) {
      return sendError(
        res,
        422,
        "Prediction data is incomplete for this match"
      );
    }

    const goalMarkets = calculateGoals(
      homeGoals,
      awayGoals
    );

    const markets = {
      homeWin: homeWin,
      draw: draw,
      awayWin: awayWin,
      over25: goalMarkets.over25 * 100,
      under25: goalMarkets.under25 * 100,
      bttsYes: goalMarkets.bttsYes * 100,
      bttsNo: goalMarkets.bttsNo * 100
    };

    const labels = {
      homeWin: `فوز ${teams.home.name}`,
      draw: "التعادل",
      awayWin: `فوز ${teams.away.name}`,
      over25: "أكثر من 2.5 هدف",
      under25: "أقل من 2.5 هدف",
      bttsYes: "الفريقان يسجلان",
      bttsNo: "أحد الفريقين لا يسجل"
    };

    const eligible90 = Object.entries(markets)
      .filter(([, value]) => value >= 90)
      .map(([key, value]) => ({
        market: key,
        label: labels[key],
        probability: pct(value)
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

    let explanation =
      "التوقع مقدم من نموذج API-Football. " +
      "احتمالات الأهداف الإضافية محسوبة إحصائيًا من متوسط الأهداف المتوقعة. " +
      "هذه تقديرات وليست ضمانًا للنتيجة.";

    let aiStatus = "fallback";

    if (geminiKey) {
      try {
        explanation = await explainWithGemini(
          geminiKey,
          match,
          {
            winner: p.winner?.name,
            advice: p.advice,
            homeWin,
            draw,
            awayWin,
            homeGoals,
            awayGoals,
            comparison: predictionItem.comparison
          }
        );

        aiStatus = "success";
      } catch (error) {
        console.error("Gemini analysis failed:", error.message);
      }
    }

    return res.status(200).json({
      success: true,
      match,
      recentForm: {
        home: {
          played: 0,
          form: [],
          goalsScoredAverage: null,
          goalsConcededAverage: null
        },
        away: {
          played: 0,
          form: [],
          goalsScoredAverage: null,
          goalsConcededAverage: null
        }
      },
      expectedGoals: {
        home: homeGoals,
        away: awayGoals
      },
      predictedScore: {
        home: goalMarkets.best.home,
        away: goalMarkets.best.away,
        probability: pct(goalMarkets.best.probability * 100)
      },
      markets: {
        homeWin: pct(homeWin),
        draw: pct(draw),
        awayWin: pct(awayWin),
        over25: pct(goalMarkets.over25 * 100),
        under25: pct(goalMarkets.under25 * 100),
        bttsYes: pct(goalMarkets.bttsYes * 100),
        bttsNo: pct(goalMarkets.bttsNo * 100)
      },
      eligible90,
      explanation,
      aiStatus,
      dataSource: "API-Football Predictions",
      model: GEMINI_MODEL,
      updatedAt: new Date().toISOString(),
      note:
        "احتمالات الفوز من API-Football. " +
        "احتمالات الأهداف محسوبة بنموذج بواسون من الأهداف المتوقعة. " +
        "حد 90% معيار تصفية وليس دقة مضمونة."
    });

  } catch (error) {
    console.error("Analysis error:", error.message);
    return sendError(res, 500, "Analysis failed");
  }
};
