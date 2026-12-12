const $ = id => document.getElementById(id);
const views = ["homeView", "gameView", "resultView"];

const STORAGE_KEY = "bhey_tap_arena_v1";
const BOT_PROFILES = {
  easy: { name: "Bot Santai", minRate: 2.3, maxRate: 3.4 },
  medium: { name: "Bot Pro", minRate: 4.8, maxRate: 6.0 },
  boss: { name: "Boss SayNo 👑", minRate: 7.4, maxRate: 8.8 }
};

let state = loadState();
let selectedDiff = "easy";
let boosterActive = false;
let matchMode = "bot"; // "bot" | "split" | "challenge"
let targetChallengeScore = 0;
let currentModeLabel = "TAP CHALLENGE";

let myScore = 0;
let opponentScore = 0;
let botFloatScore = 0;
let timeLeft = 15;
let countdownTimer = null;
let botTimer = null;
let isPlaying = false;
let lastChallengeCode = "";

// Init Telegram Mini App jika dibuka dari Telegram
if (window.Telegram && window.Telegram.WebApp) {
  window.Telegram.WebApp.ready();
  window.Telegram.WebApp.expand();
}

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    return {
      name: saved.name || "Player",
      bestScore: Number(saved.bestScore) || 0,
      boosters: saved.boosters !== undefined ? Number(saved.boosters) : 1
    };
  } catch {
    return { name: "Player", bestScore: 0, boosters: 1 };
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {}
  renderStats();
}

function renderStats() {
  $("playerName").value = state.name;
  $("bestScoreVal").textContent = `${state.bestScore} tap`;
  $("boosterCount").textContent = `${state.boosters}x`;
  if (state.boosters <= 0 && boosterActive) {
    boosterActive = false;
  }
  const toggleBtn = $("useBoosterToggle");
  toggleBtn.textContent = boosterActive ? "⚡ Booster 2x: ON" : "Pakai Booster: OFF";
  toggleBtn.classList.toggle("on", boosterActive);
}

function showView(id) {
  views.forEach(v => $(v).classList.toggle("active", v === id));
}

function toast(message) {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), 2700);
}

function playBeep(freq = 520, duration = 0.04) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!playBeep.ctx) playBeep.ctx = new AudioCtx();
    const osc = playBeep.ctx.createOscillator();
    const gain = playBeep.ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.05, playBeep.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, playBeep.ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(playBeep.ctx.destination);
    osc.start();
    osc.stop(playBeep.ctx.currentTime + duration);
  } catch {}
}

// Simpan Nama
function savePlayerName() {
  const clean = ($("playerName").value || "Player").trim().slice(0, 18) || "Player";
  state.name = clean;
  saveState();
  toast("Nama pemain disimpan.");
}
$("saveName").addEventListener("click", savePlayerName);
$("playerName").addEventListener("change", savePlayerName);

// Pilih Level Bot
$("diffGroup").addEventListener("click", e => {
  const btn = e.target.closest(".diff-pill");
  if (!btn) return;
  document.querySelectorAll(".diff-pill").forEach(b => b.classList.remove("active"));
  btn.classList.add("active");
  selectedDiff = btn.dataset.diff;
});

// Toggle Booster 2x Tap
$("useBoosterToggle").addEventListener("click", () => {
  if (state.boosters <= 0) {
    return toast("Booster habis! Klaim +2 Booster lewat tombol iklan di samping.");
  }
  boosterActive = !boosterActive;
  renderStats();
  toast(boosterActive ? "⚡ Booster 2x Tap aktif untuk ronde berikutnya!" : "Booster dimatikan.");
});

// Klaim Booster via Iklan Monetag Rewarded Interstitial
$("claimBoosterBtn").addEventListener("click", () => {
  if (typeof window.show_12468392 !== "function") {
    return toast("Buka game lewat Bot Telegram @BotNoSay_bot untuk klaim Booster iklan!");
  }
  const btn = $("claimBoosterBtn");
  btn.disabled = true;
  btn.textContent = "Memuat Iklan...";

  window.show_12468392()
    .then(() => {
      state.boosters += 2;
      boosterActive = true;
      saveState();
      toast("🎉 Berhasil! +2 Booster 2x Tap ditambahkan!");
    })
    .catch(() => {
      toast("Iklan belum tersedia atau ditutup sebelum selesai.");
    })
    .finally(() => {
      btn.disabled = false;
      btn.textContent = "⚡ +2 Booster (Iklan)";
    });
});

// Encode & Decode Kode Tantangan 5 Karakter (0 Server!)
function encodeChallenge(score) {
  const clamped = Math.max(1, Math.min(999, Math.floor(score)));
  const s36 = clamped.toString(36).toUpperCase().padStart(3, "0");
  const check = ((clamped * 7 + 13) % 36).toString(36).toUpperCase();
  return `${s36}B${check}`;
}

function decodeChallenge(code) {
  if (!/^[A-Z0-9]{5}$/.test(code) || code[3] !== "B") return null;
  const score = parseInt(code.slice(0, 3), 36);
  const expectedCheck = ((score * 7 + 13) % 36).toString(36).toUpperCase();
  if (isNaN(score) || score < 1 || score > 999 || code[4] !== expectedCheck) return null;
  return score;
}

// Mulai Pertandingan
function startMatch(mode, challengeTarget = 0) {
  savePlayerName();
  matchMode = mode;
  targetChallengeScore = challengeTarget;
  myScore = 0;
  opponentScore = 0;
  botFloatScore = 0;
  timeLeft = 15;
  isPlaying = true;

  const usingBoostNow = (mode !== "split") && boosterActive && state.boosters > 0;
  if (usingBoostNow) {
    state.boosters -= 1;
    boosterActive = false;
    saveState();
  }

  $("myScore").textContent = "0";
  $("opponentScore").textContent = "0";
  $("timer").textContent = "15";

  const tapBtn = $("tapButton");
  tapBtn.classList.toggle("boosted", usingBoostNow);
  tapBtn.dataset.mult = usingBoostNow ? "2" : "1";

  if (mode === "split") {
    currentModeLabel = "DUEL 1 LAYAR HP";
    $("gameMyName").textContent = "Pemain 1 🟣";
    $("gameOpponentName").textContent = "Pemain 2 🔵";
    $("singleArena").style.display = "none";
    $("splitArena").classList.add("active");
  } else {
    $("singleArena").style.display = "block";
    $("splitArena").classList.remove("active");
    $("gameMyName").textContent = state.name + (usingBoostNow ? " ⚡" : "");

    if (mode === "bot") {
      const bot = BOT_PROFILES[selectedDiff];
      currentModeLabel = `VS ${bot.name.toUpperCase()}`;
      $("gameOpponentName").textContent = bot.name;
    } else {
      currentModeLabel = "TANTANGAN KODE";
      $("gameOpponentName").textContent = `Target (${challengeTarget})`;
    }
    $("tapInstruction").textContent = usingBoostNow ? "⚡ BOOSTER 2X AKTIF! GAS!" : "TAP SECEPAT MUNGKIN!";
    $("tapHint").textContent = usingBoostNow ? "Setiap ketukan bernilai +2 poin!" : "Adu cepat jari selama 15 detik!";
  }

  $("arenaModeLabel").textContent = currentModeLabel;
  showView("gameView");

  const startTime = Date.now();
  const durationMs = 15000;

  clearInterval(countdownTimer);
  clearInterval(botTimer);

  // Gerakan skor lawan (Bot atau Target Tantangan)
  if (mode === "bot") {
    const bot = BOT_PROFILES[selectedDiff];
    botTimer = setInterval(() => {
      if (!isPlaying) return;
      const cps = bot.minRate + Math.random() * (bot.maxRate - bot.minRate);
      botFloatScore += cps * 0.1;
      opponentScore = Math.floor(botFloatScore);
      $("opponentScore").textContent = opponentScore;
    }, 100);
  } else if (mode === "challenge") {
    const ratePerTick = (challengeTarget / 150);
    botTimer = setInterval(() => {
      if (!isPlaying) return;
      botFloatScore += ratePerTick;
      opponentScore = Math.min(challengeTarget, Math.round(botFloatScore));
      $("opponentScore").textContent = opponentScore;
    }, 100);
  }

  countdownTimer = setInterval(() => {
    const elapsed = Date.now() - startTime;
    const left = Math.max(0, Math.ceil((durationMs - elapsed) / 1000));
    timeLeft = left;
    $("timer").textContent = left;
    if (elapsed >= durationMs) {
      finishMatch();
    }
  }, 100);
}

function finishMatch() {
  if (!isPlaying) return;
  isPlaying = false;
  clearInterval(countdownTimer);
  clearInterval(botTimer);

  if (matchMode === "challenge") {
    opponentScore = targetChallengeScore;
    $("opponentScore").textContent = opponentScore;
  }

  const p1Name = matchMode === "split" ? "Pemain 1" : state.name;
  const p2Name = matchMode === "split"
    ? "Pemain 2"
    : (matchMode === "bot" ? BOT_PROFILES[selectedDiff].name : "Target Tantangan");

  const p1Win = myScore > opponentScore;
  const draw = myScore === opponentScore;

  if (matchMode !== "split" && myScore > state.bestScore) {
    state.bestScore = myScore;
    saveState();
    toast("🏅 Rekor Pribadi Baru!");
  }

  playBeep(p1Win ? 780 : 420, 0.16);

  $("resultCup").textContent = draw ? "🤝" : (p1Win ? "🏆" : "💥");
  if (matchMode === "split") {
    $("resultTitle").textContent = draw ? "Seri!" : (p1Win ? "Pemain 1 Menang!" : "Pemain 2 Menang!");
    $("resultSubtitle").textContent = "Adu ulang biar makin seru!";
  } else {
    $("resultTitle").textContent = draw ? "Hasil Seri!" : (p1Win ? "Kamu Menang!" : "Nyaris! Coba Lagi!");
    $("resultSubtitle").textContent = p1Win
      ? "Jari kilat! Tantang temanmu dengan kode skor di bawah."
      : "Tip: Aktifkan Booster 2x Tap untuk mengalahkan lawan tangguh!";
  }

  const rows = [
    { name: p1Name, score: myScore },
    { name: p2Name, score: opponentScore }
  ].sort((a, b) => b.score - a.score);

  $("resultRows").innerHTML = rows.map((r, i) => `
    <div class="result-row">
      <span class="rank">#${i + 1}</span>
      <span class="result-name">${escapeHtml(r.name)}</span>
      <span class="result-score">${r.score} tap</span>
    </div>
  `).join("");

  if (matchMode !== "split" && myScore > 0) {
    lastChallengeCode = encodeChallenge(myScore);
    $("myChallengeCode").textContent = lastChallengeCode;
    $("challengeShareBox").style.display = "block";
  } else {
    $("challengeShareBox").style.display = "none";
  }

  showView("resultView");
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

// Event Ketuk Tombol Arena
$("tapButton").addEventListener("click", () => {
  if (!isPlaying || matchMode === "split") return;
  const mult = Number($("tapButton").dataset.mult || 1);
  myScore += mult;
  $("myScore").textContent = myScore;
  playBeep(mult > 1 ? 660 : 520, 0.03);
});

$("p1TapBtn").addEventListener("click", () => {
  if (!isPlaying || matchMode !== "split") return;
  myScore += 1;
  $("myScore").textContent = myScore;
  playBeep(500, 0.025);
});

$("p2TapBtn").addEventListener("click", () => {
  if (!isPlaying || matchMode !== "split") return;
  opponentScore += 1;
  $("opponentScore").textContent = opponentScore;
  playBeep(620, 0.025);
});

// Tombol Mode Beranda
$("quickMatch").addEventListener("click", () => startMatch("bot"));
$("createRoom").addEventListener("click", () => startMatch("split"));

$("roomCode").addEventListener("input", e => {
  e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5);
});

$("joinRoom").addEventListener("click", () => {
  const code = $("roomCode").value.toUpperCase().trim();
  const target = decodeChallenge(code);
  if (!target) {
    return toast("Kode tantangan tidak valid (cek kembali 5 huruf/angka dari teman).");
  }
  startMatch("challenge", target);
});

$("copyChallengeBtn").addEventListener("click", async () => {
  const textShare = `🔥 Saya cetak ${myScore} tap di BHEY Tap Arena! Berani kalahkan? Masukkan kode tantangan: ${lastChallengeCode}`;
  try {
    await navigator.clipboard.writeText(textShare);
    toast("Teks & kode tantangan tersalin! Kirim ke temanmu!");
  } catch {
    toast("Kode tantanganmu: " + lastChallengeCode);
  }
});

$("playAgain").addEventListener("click", () => {
  startMatch(matchMode, targetChallengeScore);
});

$("homeButton").addEventListener("click", () => {
  showView("homeView");
  renderStats();
});

renderStats();
