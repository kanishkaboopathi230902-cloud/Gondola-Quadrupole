(() => {
  "use strict";

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const scoreEl = document.getElementById("score");
  const livesEl = document.getElementById("lives");
  const fieldStateEl = document.getElementById("field-state");
  const statusTextEl = document.getElementById("status-text");

  const overlayEl = document.getElementById("overlay");
  const overlayTitleEl = document.getElementById("overlay-title");
  const overlayMessageEl = document.getElementById("overlay-message");
  const startBtn = document.getElementById("start-btn");

  const WIDTH = canvas.width;
  const HEIGHT = canvas.height;
  const CENTER_X = WIDTH / 2;
  const CENTER_Y = HEIGHT / 2 + 24;

  const GameState = {
    MENU: "MENU",
    PLAYING: "PLAYING",
    PAUSED: "PAUSED",
    GAME_OVER: "GAME_OVER",
  };

  let state = GameState.MENU;
  let score = 0;
  let lives = 3;
  let lastTime = 0;
  let spawnTimer = 0;
  let timeElapsed = 0;

  // Quadrupole polarity: 1 = N/S, -1 = S/N
  let polarity = 1;
  let poleAngle = 0;

  const keys = new Set();

  const gondola = {
    x: CENTER_X,
    y: CENTER_Y,
    width: 56,
    height: 30,
    speed: 290,
    cableY: 74,
    sway: 0,
    invulnTimer: 0,
  };

  const orbs = [];
  const hazards = [];

  function resetGame() {
    score = 0;
    lives = 3;
    polarity = 1;
    poleAngle = 0;
    spawnTimer = 0.6;
    timeElapsed = 0;

    gondola.x = CENTER_X;
    gondola.y = CENTER_Y;
    gondola.sway = 0;
    gondola.invulnTimer = 0;

    orbs.length = 0;
    hazards.length = 0;

    updateHUD();
  }

  function startGame() {
    resetGame();
    state = GameState.PLAYING;
    hideOverlay();
    statusTextEl.textContent = "Playing";
    lastTime = performance.now();
  }

  function togglePause() {
    if (state === GameState.PLAYING) {
      state = GameState.PAUSED;
      showOverlay("Paused", "Press P or click Resume to continue.", "Resume");
      statusTextEl.textContent = "Paused";
    } else if (state === GameState.PAUSED) {
      state = GameState.PLAYING;
      hideOverlay();
      statusTextEl.textContent = "Playing";
      lastTime = performance.now();
    }
  }

  function gameOver() {
    state = GameState.GAME_OVER;
    showOverlay(
      "Game Over",
      `Final score: ${score}. Press Play Again to restart.`,
      "Play Again"
    );
    statusTextEl.textContent = "Game Over";
  }

  function showOverlay(title, message, buttonLabel) {
    overlayTitleEl.textContent = title;
    overlayMessageEl.textContent = message;
    startBtn.textContent = buttonLabel;
    overlayEl.classList.add("visible");
  }

  function hideOverlay() {
    overlayEl.classList.remove("visible");
  }

  function updateHUD() {
    scoreEl.textContent = String(score);
    livesEl.textContent = String(lives);
    fieldStateEl.textContent = polarity === 1 ? "N/S" : "S/N";
  }

  function spawnEntity() {
    const angle = Math.random() * Math.PI * 2;
    const distance = Math.max(WIDTH, HEIGHT) * 0.56;
    const x = CENTER_X + Math.cos(angle) * distance;
    const y = CENTER_Y + Math.sin(angle) * distance;

    const targetX = CENTER_X + (Math.random() - 0.5) * 320;
    const targetY = CENTER_Y + (Math.random() - 0.5) * 200;
    const dx = targetX - x;
    const dy = targetY - y;
    const len = Math.hypot(dx, dy) || 1;
    const speed = 100 + Math.random() * 85;

    const isHazard = Math.random() < 0.4;
    const entity = {
      x,
      y,
      vx: (dx / len) * speed,
      vy: (dy / len) * speed,
      radius: isHazard ? 11 : 9,
      life: 8,
    };

    if (isHazard) {
      hazards.push(entity);
    } else {
      orbs.push(entity);
    }
  }

  function update(dt) {
    if (state !== GameState.PLAYING) {
      // Gentle idle animation in menu
      poleAngle += dt * 0.25;
      timeElapsed += dt;
      return;
    }

    timeElapsed += dt;
    poleAngle += dt * 0.45 * polarity;

    // Gondola movement
    let moveX = 0;
    let moveY = 0;
    if (keys.has("ArrowLeft") || keys.has("KeyA")) moveX -= 1;
    if (keys.has("ArrowRight") || keys.has("KeyD")) moveX += 1;
    if (keys.has("ArrowUp") || keys.has("KeyW")) moveY -= 1;
    if (keys.has("ArrowDown") || keys.has("KeyS")) moveY += 1;

    if (moveX !== 0 && moveY !== 0) {
      const inv = Math.SQRT1_2;
      moveX *= inv;
      moveY *= inv;
    }

    gondola.x += moveX * gondola.speed * dt;
    gondola.y += moveY * gondola.speed * dt;

    // Clamp inside play area
    const marginX = 64;
    const minY = gondola.cableY + 48;
    const maxY = HEIGHT - 54;
    gondola.x = Math.max(marginX, Math.min(WIDTH - marginX, gondola.x));
    gondola.y = Math.max(minY, Math.min(maxY, gondola.y));

    gondola.sway = moveX * 0.14 + Math.sin(timeElapsed * 2.5) * 0.02;

    if (gondola.invulnTimer > 0) {
      gondola.invulnTimer = Math.max(0, gondola.invulnTimer - dt);
    }

    // Spawn orbs and hazards
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnEntity();
      spawnTimer = Math.max(0.45, 1.1 - Math.min(score * 0.008, 0.55));
    }

    // Update orbs (slightly influenced by quadrupole polarity)
    for (let i = orbs.length - 1; i >= 0; i--) {
      const orb = orbs[i];
      const dx = gondola.x - orb.x;
      const dy = gondola.y - orb.y;
      const dist = Math.hypot(dx, dy);

      if (polarity === 1 && dist < 170 && dist > 1) {
        orb.vx += (dx / dist) * 180 * dt;
        orb.vy += (dy / dist) * 180 * dt;
      }

      orb.x += orb.vx * dt;
      orb.y += orb.vy * dt;
      orb.life -= dt;

      if (dist < 30) {
        score += 10;
        updateHUD();
        orbs.splice(i, 1);
        continue;
      }

      if (orb.life <= 0) {
        orbs.splice(i, 1);
      }
    }

    // Update hazards
    for (let i = hazards.length - 1; i >= 0; i--) {
      const haz = hazards[i];
      const dx = CENTER_X - haz.x;
      const dy = CENTER_Y - haz.y;
      const distCenter = Math.hypot(dx, dy) || 1;

      // Subtle quadrupole swirl on hazards
      haz.vx += (-dy / distCenter) * 28 * polarity * dt;
      haz.vy += (dx / distCenter) * 28 * polarity * dt;

      haz.x += haz.vx * dt;
      haz.y += haz.vy * dt;
      haz.life -= dt;

      const distPlayer = Math.hypot(gondola.x - haz.x, gondola.y - haz.y);
      if (distPlayer < 29 && gondola.invulnTimer <= 0) {
        lives -= 1;
        gondola.invulnTimer = 1.25;
        updateHUD();
        hazards.splice(i, 1);

        if (lives <= 0) {
          gameOver();
          return;
        }
        continue;
      }

      if (haz.life <= 0) {
        hazards.splice(i, 1);
      }
    }
  }

  function drawBackground() {
    const bg = ctx.createLinearGradient(0, 0, 0, HEIGHT);
    bg.addColorStop(0, "#0b1429");
    bg.addColorStop(1, "#060a16");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // Subtle coordinate grid
    ctx.strokeStyle = "rgba(88, 130, 210, 0.08)";
    ctx.lineWidth = 1;
    const step = 45;
    ctx.beginPath();
    for (let x = step; x < WIDTH; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, HEIGHT);
    }
    for (let y = step; y < HEIGHT; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(WIDTH, y);
    }
    ctx.stroke();

    // Overhead gondola cable
    ctx.strokeStyle = "#4c6294";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, gondola.cableY);
    ctx.lineTo(WIDTH, gondola.cableY);
    ctx.stroke();
  }

  function drawQuadrupole() {
    const radius = 195;

    // Field rings
    ctx.save();
    ctx.translate(CENTER_X, CENTER_Y);
    ctx.strokeStyle =
      polarity === 1
        ? "rgba(56, 232, 255, 0.16)"
        : "rgba(255, 190, 59, 0.16)";
    ctx.lineWidth = 1.5;
    for (let r = 80; r <= radius; r += 55) {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 4 magnetic poles
    for (let i = 0; i < 4; i++) {
      const a = poleAngle + (i * Math.PI) / 2;
      const px = Math.cos(a) * radius;
      const py = Math.sin(a) * radius;
      const isNorth = (i % 2 === 0) === (polarity === 1);

      ctx.fillStyle = isNorth ? "#38e8ff" : "#ff5470";
      ctx.beginPath();
      ctx.arc(px, py, 16, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#081020";
      ctx.font = "bold 12px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(isNorth ? "N" : "S", px, py + 0.5);
    }

    ctx.restore();
  }

  function drawGondola() {
    // Support cable from overhead rail to gondola
    ctx.strokeStyle = "#8aa2d6";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(gondola.x, gondola.cableY);
    ctx.lineTo(gondola.x, gondola.y - gondola.height / 2);
    ctx.stroke();

    // Trolley pulley on cable
    ctx.fillStyle = "#cfd9f2";
    ctx.beginPath();
    ctx.arc(gondola.x, gondola.cableY, 6, 0, Math.PI * 2);
    ctx.fill();

    // Gondola cabin
    ctx.save();
    ctx.translate(gondola.x, gondola.y);
    ctx.rotate(gondola.sway);

    if (gondola.invulnTimer > 0 && Math.floor(timeElapsed * 14) % 2 === 0) {
      ctx.globalAlpha = 0.45;
    }

    const hw = gondola.width / 2;
    const hh = gondola.height / 2;

    ctx.fillStyle = "#1c2b4a";
    ctx.strokeStyle = "#38e8ff";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(-hw, -hh, gondola.width, gondola.height, 8);
    ctx.fill();
    ctx.stroke();

    // Cabin windows
    ctx.fillStyle = "#38e8ff";
    ctx.fillRect(-hw + 10, -hh + 7, 14, 10);
    ctx.fillRect(hw - 24, -hh + 7, 14, 10);

    ctx.restore();
  }

  function drawEntities() {
    // Collectible orbs
    for (const orb of orbs) {
      ctx.fillStyle = "#38e8ff";
      ctx.beginPath();
      ctx.arc(orb.x, orb.y, orb.radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = "rgba(56, 232, 255, 0.35)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(orb.x, orb.y, orb.radius + 4, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Hazard sparks
    for (const haz of hazards) {
      ctx.save();
      ctx.translate(haz.x, haz.y);
      ctx.rotate(timeElapsed * 4);
      ctx.fillStyle = "#ff5470";
      ctx.fillRect(-haz.radius, -haz.radius, haz.radius * 2, haz.radius * 2);
      ctx.restore();
    }
  }

  function render() {
    drawBackground();
    drawQuadrupole();
    drawEntities();
    drawGondola();
  }

  function loop(timestamp) {
    const dt = Math.min((timestamp - lastTime) / 1000 || 0, 0.05);
    lastTime = timestamp;

    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  window.addEventListener("keydown", (e) => {
    keys.add(e.code);

    if (
      ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(
        e.code
      )
    ) {
      e.preventDefault();
    }

    if (e.code === "Space" && state === GameState.PLAYING) {
      polarity *= -1;
      updateHUD();
    } else if (e.code === "KeyP" && (state === GameState.PLAYING || state === GameState.PAUSED)) {
      togglePause();
    }
  });

  window.addEventListener("keyup", (e) => {
    keys.delete(e.code);
  });

  startBtn.addEventListener("click", () => {
    if (state === GameState.PAUSED) {
      togglePause();
    } else {
      startGame();
    }
  });

  resetGame();
  lastTime = performance.now();
  requestAnimationFrame(loop);
})();
