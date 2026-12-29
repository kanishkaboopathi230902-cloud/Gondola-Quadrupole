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
  const PLAY_AREA = {
    x: 42,
    y: 118,
    width: WIDTH - 84,
    height: HEIGHT - 146,
  };
  const CENTER_X = PLAY_AREA.x + PLAY_AREA.width / 2;
  const CENTER_Y = PLAY_AREA.y + PLAY_AREA.height / 2;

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

    // Clamp inside playing area
    const marginX = 36;
    const marginY = 26;
    gondola.x = Math.max(
      PLAY_AREA.x + marginX,
      Math.min(PLAY_AREA.x + PLAY_AREA.width - marginX, gondola.x)
    );
    gondola.y = Math.max(
      PLAY_AREA.y + marginY,
      Math.min(PLAY_AREA.y + PLAY_AREA.height - marginY, gondola.y)
    );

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

  function drawMountainBackground() {
    // Twilight alpine sky
    const sky = ctx.createLinearGradient(0, 0, 0, HEIGHT);
    sky.addColorStop(0, "#0b1a36");
    sky.addColorStop(0.45, "#19355c");
    sky.addColorStop(0.78, "#294b6e");
    sky.addColorStop(1, "#0d1629");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // Distant moon glow
    ctx.fillStyle = "rgba(220, 240, 255, 0.14)";
    ctx.beginPath();
    ctx.arc(WIDTH * 0.78, 86, 54, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#e6f2ff";
    ctx.beginPath();
    ctx.arc(WIDTH * 0.78, 86, 24, 0, Math.PI * 2);
    ctx.fill();

    // Far mountain range
    ctx.fillStyle = "#162a47";
    ctx.beginPath();
    ctx.moveTo(0, HEIGHT);
    ctx.lineTo(0, 280);
    ctx.lineTo(120, 170);
    ctx.lineTo(255, 250);
    ctx.lineTo(410, 140);
    ctx.lineTo(560, 245);
    ctx.lineTo(715, 165);
    ctx.lineTo(WIDTH, 260);
    ctx.lineTo(WIDTH, HEIGHT);
    ctx.closePath();
    ctx.fill();

    // Near mountain range with snow caps
    const peaks = [
      { x: 185, y: 195, left: 40, right: 330 },
      { x: 510, y: 175, left: 330, right: 690 },
      { x: 800, y: 215, left: 660, right: 940 },
    ];
    ctx.fillStyle = "#102038";
    ctx.beginPath();
    ctx.moveTo(0, HEIGHT);
    ctx.lineTo(0, 320);
    for (const p of peaks) {
      ctx.lineTo(p.left, 330);
      ctx.lineTo(p.x, p.y);
      ctx.lineTo(p.right, 335);
    }
    ctx.lineTo(WIDTH, 330);
    ctx.lineTo(WIDTH, HEIGHT);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "rgba(215, 232, 250, 0.28)";
    for (const p of peaks) {
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - 38, p.y + 42);
      ctx.lineTo(p.x - 8, p.y + 30);
      ctx.lineTo(p.x + 12, p.y + 46);
      ctx.lineTo(p.x + 42, p.y + 40);
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawCableCarTrack() {
    // Support towers
    const towerXs = [62, WIDTH - 62];
    ctx.strokeStyle = "#3c527a";
    ctx.lineWidth = 6;
    for (const tx of towerXs) {
      ctx.beginPath();
      ctx.moveTo(tx, HEIGHT);
      ctx.lineTo(tx, gondola.cableY - 8);
      ctx.stroke();

      ctx.fillStyle = "#5c78a8";
      ctx.fillRect(tx - 14, gondola.cableY - 12, 28, 8);
    }

    // Main overhead cable
    ctx.strokeStyle = "#9bb4e0";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, gondola.cableY);
    ctx.lineTo(WIDTH, gondola.cableY);
    ctx.stroke();
  }

  function drawPlayingArea() {
    ctx.save();
    ctx.fillStyle = "rgba(8, 15, 30, 0.52)";
    ctx.strokeStyle = "rgba(56, 232, 255, 0.42)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(
      PLAY_AREA.x,
      PLAY_AREA.y,
      PLAY_AREA.width,
      PLAY_AREA.height,
      14
    );
    ctx.fill();
    ctx.stroke();

    // Subtle coordinate grid clipped inside playing area
    ctx.clip();
    ctx.strokeStyle = "rgba(88, 130, 210, 0.09)";
    ctx.lineWidth = 1;
    const step = 44;
    ctx.beginPath();
    for (let x = PLAY_AREA.x + step; x < PLAY_AREA.x + PLAY_AREA.width; x += step) {
      ctx.moveTo(x, PLAY_AREA.y);
      ctx.lineTo(x, PLAY_AREA.y + PLAY_AREA.height);
    }
    for (let y = PLAY_AREA.y + step; y < PLAY_AREA.y + PLAY_AREA.height; y += step) {
      ctx.moveTo(PLAY_AREA.x, y);
      ctx.lineTo(PLAY_AREA.x + PLAY_AREA.width, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawWindingTube() {
    const startX = PLAY_AREA.x + 28;
    const endX = PLAY_AREA.x + PLAY_AREA.width - 28;
    const midY = PLAY_AREA.y + PLAY_AREA.height - 62;

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const traceTube = () => {
      ctx.beginPath();
      ctx.moveTo(startX, midY - 75);
      ctx.bezierCurveTo(
        startX + 190,
        midY - 190,
        startX + 260,
        midY + 60,
        CENTER_X,
        midY - 40
      );
      ctx.bezierCurveTo(
        CENTER_X + 150,
        midY - 140,
        endX - 180,
        midY + 90,
        endX,
        midY - 60
      );
    };

    // Outer casing
    traceTube();
    ctx.strokeStyle = "rgba(22, 38, 66, 0.9)";
    ctx.lineWidth = 34;
    ctx.stroke();

    // Glowing border
    traceTube();
    ctx.strokeStyle =
      polarity === 1
        ? "rgba(56, 232, 255, 0.55)"
        : "rgba(255, 190, 59, 0.55)";
    ctx.lineWidth = 26;
    ctx.stroke();

    // Inner hollow channel
    traceTube();
    ctx.strokeStyle = "rgba(7, 13, 26, 0.88)";
    ctx.lineWidth = 18;
    ctx.stroke();

    // Animated dashed energy pulse along the winding tube
    traceTube();
    ctx.setLineDash([12, 24]);
    ctx.lineDashOffset = -timeElapsed * 55 * polarity;
    ctx.strokeStyle =
      polarity === 1
        ? "rgba(110, 247, 255, 0.85)"
        : "rgba(255, 210, 102, 0.85)";
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.restore();
  }

  function drawBackground() {
    drawMountainBackground();
    drawCableCarTrack();
    drawPlayingArea();
    drawWindingTube();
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
