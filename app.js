
const $ = id => document.getElementById(id);

$("year").textContent = new Date().getFullYear();

function factorial(n) {
  let x = 1;
  for (let i = 2; i <= n; i++) x *= i;
  return x;
}

function poisson(k, lambda) {
  return Math.exp(-lambda) * Math.pow(lambda, k) / factorial(k);
}

function pct(x) {
  return (x * 100).toFixed(1) + "%";
}

// حاسبة التوقعات اليدوية
$("calculate").addEventListener("click", () => {
  const h = Number($("homeXg").value);
  const a = Number($("awayXg").value);

  $("error").textContent = "";

  if (!Number.isFinite(h) || !Number.isFinite(a) ||
      h < 0.05 || a < 0.05 || h > 6 || a > 6) {
    $("error").textContent = "أدخل قيمًا بين 0.05 و6 لكل فريق.";
    return;
  }

  const max = 10;
  let home = 0, draw = 0, away = 0;
  let over = 0, btts = 0;
  let best = { p: 0, h: 0, a: 0 };

  const hp = Array.from({length: max + 1}, (_, i) => poisson(i, h));
  const ap = Array.from({length: max + 1}, (_, i) => poisson(i, a));

  for (let i = 0; i <= max; i++) {
    for (let j = 0; j <= max; j++) {
      const p = hp[i] * ap[j];

      if (i > j) home += p;
      else if (i === j) draw += p;
      else away += p;

      if (i + j >= 3) over += p;
      if (i > 0 && j > 0) btts += p;

      if (p > best.p) best = {p, h: i, a: j};
    }
  }

  $("homeLabel").textContent = $("homeName").value || "صاحب الأرض";
  $("awayLabel").textContent = $("awayName").value || "الضيف";

  $("pHome").textContent = pct(home);
  $("pDraw").textContent = pct(draw);
  $("pAway").textContent = pct(away);
  $("over25").textContent = pct(over);
  $("under25").textContent = pct(1 - over);
  $("bttsYes").textContent = pct(btts);
  $("scoreline").textContent = best.h + " - " + best.a;

  const top = Math.max(home, draw, away, over, 1 - over, btts);

  $("threshold").textContent = top >= 0.90
    ? "يوجد سوق يتجاوز 90% حسابيًا؛ وهذا لا يضمن دقة التوقع."
    : "لا يوجد اختيار يبلغ عتبة 90%.";

  $("results").classList.remove("hidden");
});

// زر اللغة
$("langBtn").addEventListener("click", () => {
  alert("واجهة اللغة الإنجليزية قيد الإعداد.");
});

// تحليل مباراة واحدة
async function analyzeMatch(fixtureId, resultBox, button) {
  button.disabled = true;
  button.textContent = "جاري التحليل...";
  resultBox.textContent = "جاري تحليل بيانات الفريقين...";

  try {
    const response = await fetch(
      `/api/analyze?fixtureId=${encodeURIComponent(fixtureId)}`
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "تعذر تحليل المباراة.");
    }

    resultBox.replaceChildren();

    const heading = document.createElement("h3");
    heading.textContent = "نتيجة تحليل VANTA";

    const form = document.createElement("p");
    form.textContent =
      `آخر المباريات: ${data.match.home} فاز ${data.recentForm.home.wins} مرات، ` +
      `${data.match.away} فاز ${data.recentForm.away.wins} مرات.`;

    const goals = document.createElement("p");
    goals.textContent =
      `الأهداف المتوقعة: ${data.expectedGoals.home} - ${data.expectedGoals.away}`;

    const score = document.createElement("p");
    score.textContent = `النتيجة المتوقعة: ${data.predictedScore}`;

    const marketsTitle = document.createElement("h4");
    marketsTitle.textContent = "احتمالات الأسواق";

    const marketList = document.createElement("ul");

    data.markets.forEach(market => {
      const item = document.createElement("li");
      item.textContent = `${market.name}: ${market.probability}%`;
      marketList.append(item);
    });

    const qualified = document.createElement("p");
    qualified.textContent = data.eligible90.length
      ? "اختيارات تجاوزت 90% حسابيًا: " +
        data.eligible90.map(item => item.name).join("، ")
      : "لا يوجد اختيار تجاوز 90%.";

    const note = document.createElement("small");
    note.textContent = data.note;

    resultBox.append(
      heading, form, goals, score,
      marketsTitle, marketList, qualified, note
    );

  } catch (error) {
    resultBox.textContent = error.message || "حدث خطأ أثناء التحليل.";
  } finally {
    button.disabled = false;
    button.textContent = "حلّل المباراة";
  }
}

// تحميل مباريات اليوم
$("loadMatches").addEventListener("click", async () => {
  const button = $("loadMatches");
  const status = $("matchesStatus");
  const list = $("matchesList");

  button.disabled = true;
  status.textContent = "جاري تحميل المباريات...";
  list.replaceChildren();

  try {
    const date = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Cairo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(new Date());

    const response = await fetch(`/api/fixtures?date=${date}`);

    if (!response.ok) {
      throw new Error("فشل الاتصال بمصدر المباريات.");
    }

    const data = await response.json();

    if (data.errors && Object.keys(data.errors).length) {
      throw new Error("مصدر البيانات أعاد خطأ.");
    }

    const matches = data.response || [];

    if (!matches.length) {
      status.textContent = "لا توجد مباريات اليوم.";
      return;
    }

    matches.forEach(match => {
      const card = document.createElement("div");
      card.className = "match-card";

      const league = document.createElement("p");
      league.textContent = match.league.name;

      const teams = document.createElement("h3");
      teams.textContent =
        `${match.teams.home.name} × ${match.teams.away.name}`;

      const info = document.createElement("p");

      const time = new Date(match.fixture.date).toLocaleTimeString("ar-EG", {
        timeZone: "Africa/Cairo",
        hour: "2-digit",
        minute: "2-digit"
      });

      const score = match.goals.home === null
        ? "لم تبدأ"
        : `${match.goals.home} - ${match.goals.away}`;

      info.textContent =
        `${time} | ${match.fixture.status.long} | ${score}`;

      const analyzeButton = document.createElement("button");
      analyzeButton.className = "primary";
      analyzeButton.textContent = "حلّل المباراة";

      const resultBox = document.createElement("div");
      resultBox.className = "analysis-result";

      analyzeButton.addEventListener("click", () => {
        analyzeMatch(match.fixture.id, resultBox, analyzeButton);
      });

      card.append(league, teams, info, analyzeButton, resultBox);
      list.append(card);
    });

    status.textContent =
      `تم تحميل ${matches.length} مباراة من جميع البطولات.`;

  } catch (error) {
    status.textContent =
      error.message || "حدث خطأ أثناء تحميل المباريات.";
  } finally {
    button.disabled = false;
  }
});
