
const FOOTBALL_API = "https://v3.football.api-sports.io";
const GEMINI_MODEL = "gemini-3.8-flash";

async function footballRequest(path, apiKey) {
  const response = await fetch(FOOTBALL_API + path, {
    headers: { "x-apisports-key": apiKey }
  });

  const data = await response.json();

  if (!response.ok || (
    data.errors && Object.keys(data.errors).length > 0
  )) {
    throw new Error("Football data provider error");
  }

  return data.response || [];
}

function poisson(k, lambda) {
  let factorial = 1;

  for (let i = 2; i <= k; i++) {
    factorial *= i;
  }

  return Math.exp(-lambda) * Math.pow(lambda, k) / factorial;
}

function getTeamStats(matches, teamId) {
  let scored = 0;
  let conceded = 0;
  let wins = 0;
  let draws = 0;
  let losses = 0;
  let count = 0;

  const recent = [];

  for (const match of matches) {
    if (
      match.goals.home === null ||
      match.goals.away === null
    ) continue;

    const isHome = match.teams.home.id === teamId;

    const goalsFor = isHome
      ? match.goals.home
      : match.goals.away;

    const goalsAgainst = isHome
      ? match.goals.away
      : match.goals.home;

    let result = "تعادل";

    if (goalsFor > goalsAgainst) {
      wins++;
      result = "فوز";
    } else if (goalsFor < goalsAgainst) {
      losses++;
      result = "خسارة";
    } else {
      draws++;
    }

    scored += goalsFor;
    conceded += goalsAgainst;
    count++;

    recent.push({
      date: match.fixture.date,
      opponent: isHome
        ? match.teams.away.name
        : match.teams.home.name,
      goalsFor,
      goalsAgainst,
      result
    });
  }

  if (!count) return null;

  return {
    matches: count,
    goalsScored: Number((scored / count).toFixed(2)),
    goalsConceded: Number((conceded / count).toFixed(2)),
    wins,
    draws,
    losses,
    recent
  };
}

function calculate(homeLambda, awayLambda) {
  let homeWin = 0;
  let draw = 0;
  let awayWin = 0;
  let over25 = 0;
  let bttsYes = 0;

  let best = {
    probability: 0,
    home: 0,
    away: 0
  };

  for (let h = 0; h <= 8; h++) {
    for (let a = 0; a <= 8; a++) {
      const probability =
        poisson(h, homeLambda) *
        poisson(a, awayLambda);

      if (h > a) homeWin += probability;
      else if (h === a) draw += probability;
      else awayWin += probability;

      if (h + a >= 3) over25 += probability;

      if (h > 0 && a > 0) bttsYes += probability;

      if (probability > best.probability) {
        best = {
          probability,
          home: h,
          away: a
        };
      }
    }
  }

  const percent = value =>
    Number((value * 100).toFixed(1));

  return {
    homeWin: percent(homeWin),
    draw: percent(draw),
    awayWin: percent(awayWin),
    over25: percent(over25),
    under25: percent(1 - over25),
    bttsYes: percent(bttsYes),
    bttsNo: percent(1 - bttsYes),
    predictedScore: `${best.home} - ${best.away}`
  };
}

async function explainWithGemini(data, apiKey) {
  const prompt = `
أنت المحلل الإحصائي لمنصة VANTA لكرة القدم.

اكتب تحليلًا عربيًا واضحًا ومنظمًا للمباراة.

اعتمد حصريًا على البيانات التالية:
${JSON.stringify(data)}

المطلوب:
1. ملخص حالة كل فريق من آخر مبارياته المتاحة.
2. مقارنة الأداء الهجومي والدفاعي.
3. شرح كيف أثرت هذه الأرقام على احتمالات المباراة.
4. توضيح نقاط القوة والضعف لكل فريق.
5. ذكر العوامل التي قد تجعل التوقع غير موثوق.
6. خاتمة متوازنة تشرح أبرز ما تشير إليه الأرقام.

قواعد إلزامية:
- لا تخترع إصابات أو تشكيلات أو غيابات.
- لا تدّعِ معرفة المواجهات السابقة أو xG أو أسعار المراهنات.
- لا تغيّر الاحتمالات المحسوبة.
- لا تصف أي احتمال بأنه مضمون.
- وضّح أن العينة محدودة بآخر المباريات المتاحة.
- إذا لم تدعم البيانات استنتاجًا معينًا، قل إن البيانات غير متوفرة.
- استخدم لغة بسيطة يفهمها غير المتخصص.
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
          {
            parts: [{ text: prompt }]
          }
        ],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 1200
        }
      })
    }
  );

  const result = await response.json();

  if (!response.ok) {
    throw new Error(
      result.error?.status || "Gemini request failed"
    );
  }

  const explanation = result.candidates?.[0]?.content?.parts
    ?.map(part => part.text || "")
    .join("\n")
    .trim();

  if (!explanation) {
    throw new Error("Empty Gemini response");
  }

  return explanation;
}

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  const fixtureId = req.query.fixtureId;

  const footballKey = process.env.API_FOOTBALL_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;

  if (!fixtureId || !/^\d+$/.test(fixtureId)) {
    return res.status(400).json({
      error: "Invalid fixtureId"
    });
  }

  if (!footballKey) {
    return res.status(500).json({
      error: "Football API key is missing"
    });
  }

  try {
    const fixtures = await footballRequest(
      `/fixtures?id=${fixtureId}&timezone=Africa/Cairo`,
      footballKey
    );

    if (!fixtures.length) {
      return res.status(404).json({
        error: "Match not found"
      });
    }

    const fixture = fixtures[0];

    if (fixture.fixture.status.short !== "NS") {
      return res.status(400).json({
        error: "Analysis is available for not-started matches only"
      });
    }

    const homeTeam = fixture.teams.home;
    const awayTeam = fixture.teams.away;

    const [homeMatches, awayMatches] = await Promise.all([
      footballRequest(
        `/fixtures?team=${homeTeam.id}&last=5&status=FT&timezone=Africa/Cairo`,
        footballKey
      ),
      footballRequest(
        `/fixtures?team=${awayTeam.id}&last=5&status=FT&timezone=Africa/Cairo`,
        footballKey
      )
    ]);

    const home = getTeamStats(homeMatches, homeTeam.id);
    const away = getTeamStats(awayMatches, awayTeam.id);

    if (!home || !away || home.matches < 3 || away.matches < 3) {
      return res.status(422).json({
        error: "Not enough previous match data",
        note: "لا تتوفر بيانات كافية لتحليل هذه المباراة."
      });
    }

    const homeLambda = Math.max(
      0.2,
      Math.min(
        4,
        (home.goalsScored + away.goalsConceded) / 2 * 1.08
      )
    );

    const awayLambda = Math.max(
      0.2,
      Math.min(
        4,
        (away.goalsScored + home.goalsConceded) / 2
      )
    );

    const probabilities = calculate(
      homeLambda,
      awayLambda
    );

    const markets = [
      {
        name: "فوز صاحب الأرض",
        probability: probabilities.homeWin
      },
      {
        name: "تعادل",
        probability: probabilities.draw
      },
      {
        name: "فوز الضيف",
        probability: probabilities.awayWin
      },
      {
        name: "أكثر من 2.5 هدف",
        probability: probabilities.over25
      },
      {
        name: "أقل من 2.5 هدف",
        probability: probabilities.under25
      },
      {
        name: "الفريقان يسجلان",
        probability: probabilities.bttsYes
      },
      {
        name: "أحد الفريقين لا يسجل",
        probability: probabilities.bttsNo
      }
    ];

    markets.sort(
      (a, b) => b.probability - a.probability
    );

    const analysisData = {
      match: {
        home: homeTeam.name,
        away: awayTeam.name,
        league: fixture.league.name,
        date: fixture.fixture.date
      },
      recentForm: {
        home,
        away
      },
      expectedGoals: {
        home: Number(homeLambda.toFixed(2)),
        away: Number(awayLambda.toFixed(2))
      },
      probabilities
    };

    let explanation =
      "تعذر إنشاء الشرح بالذكاء الاصطناعي. الأرقام المعروضة ناتجة عن النموذج الإحصائي فقط.";

    let aiStatus = "unavailable";

    if (geminiKey) {
      try {
        explanation = await explainWithGemini(
          analysisData,
          geminiKey
        );

        aiStatus = "success";
      } catch (aiError) {
        console.error(
          "Gemini error:",
          aiError.message
        );
      }
    }

    return res.status(200).json({
      match: analysisData.match,
      recentForm: analysisData.recentForm,
      expectedGoals: analysisData.expectedGoals,
      predictedScore: probabilities.predictedScore,
      markets,
      eligible90: markets.filter(
        market => market.probability >= 90
      ),
      explanation,
      aiStatus,
      dataSource: "API-Football",
      model: aiStatus === "success"
        ? GEMINI_MODEL
        : null,
      updatedAt: new Date().toISOString(),
      note: "الاحتمالات تقديرات من نموذج Poisson مبسط، وليست ضمانًا أو دقة معايرة تاريخيًا."
    });

  } catch (error) {
    console.error("Analysis error:", error.message);

    return res.status(500).json({
      error: "Analysis failed",
      message: "تعذر جلب بيانات المباراة أو تحليلها."
    });
  }
};
