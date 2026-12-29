(() => {
  "use strict";

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const scoreEl = document.getElementById("score");
  const livesEl = document.getElementById("lives");
  const fieldStateEl = document.getElementById("field-state");
  const gravityArrowEl = document.getElementById("gravity-arrow");
  const energyEl = document.getElementById("energy");
  const levelEl = document.getElementById("level");
  const timerEl = document.getElementById("timer");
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
  const MAX_ENERGY = 100;
  const POLE_ACTIVATION_COST = 8;
  const LEVEL_TIMES = { 1: 90, 2: 45 };
  const LEVEL_1_TARGET_GOAL = 8;
  let energy = MAX_ENERGY;
  let level = 1;
  let targetsHit = 0;
  let timeLeft = LEVEL_TIMES[1];
  let lastTime = 0;
  let spawnTimer = 0;
  let timeElapsed = 0;

  // Quadrupole polarity: 1 = N/S, -1 = S/N
  let polarity = 1;
  let poleAngle = 0;
  const poleActive = [true, true, true, true];
  const POLE_RADIUS = 46;

  // Gravity rotates 90 degrees clockwise every 5 player actions
  const GRAVITY_DIRS = [
    { x: 0, y: 1, label: "↓ Down" },
    { x: -1, y: 0, label: "← Left" },
    { x: 0, y: -1, label: "↑ Up" },
    { x: 1, y: 0, label: "→ Right" },
  ];
  let gravityDir = 0;
  let playerActionCount = 0;

  // Dynamic crosswind (-1 = strong left wind, +1 = strong right wind)
  let crosswind = 0;

  function registerPlayerAction() {
    playerActionCount += 1;
    if (playerActionCount >= 5) {
      playerActionCount = 0;
      gravityDir = (gravityDir + 1) % 4;
      updateHUD();
      statusTextEl.textContent = `Gravity rotated: ${GRAVITY_DIRS[gravityDir].label}`;
    }
  }

  function getPoleSleeveCenter() {
    return {
      x: gondola.x,
      y: gondola.y - gondola.height / 2 - 22,
    };
  }

  function getPolePositions() {
    const sleeve = getPoleSleeveCenter();
    const positions = [];
    for (let i = 0; i < 4; i++) {
      const a = poleAngle + (i * Math.PI) / 2;
      positions.push({
        index: i,
        angle: a,
        x: sleeve.x + Math.cos(a) * POLE_RADIUS,
        y: sleeve.y + Math.sin(a) * POLE_RADIUS,
      });
    }
    return positions;
  }

  function getPoleActivationCost() {
    return level === 2 ? 12 : POLE_ACTIVATION_COST;
  }

  function togglePole(index) {
    if (index < 0 || index > 3) return;
    const cost = getPoleActivationCost();
    if (!poleActive[index]) {
      if (energy < cost) {
        statusTextEl.textContent = "Low energy! Collect orbs or hit targets to recharge";
        return;
      }
      energy = Math.max(0, energy - cost);
    }
    poleActive[index] = !poleActive[index];
    const activeCount = poleActive.filter(Boolean).length;
    updateHUD();
    statusTextEl.textContent = `Pole ${index + 1} ${poleActive[index] ? "ON" : "OFF"} (${activeCount}/4 active)`;
    registerPlayerAction();
  }

  function alternatePolePair() {
    const pairCost = getPoleActivationCost() * 2;
    if (energy < pairCost) {
      statusTextEl.textContent = "Low energy! Collect orbs or hit targets to recharge";
      return;
    }
    energy = Math.max(0, energy - pairCost);
    const pairAOn = poleActive[0] && poleActive[2] && !poleActive[1] && !poleActive[3];
    if (pairAOn) {
      poleActive[0] = false;
      poleActive[2] = false;
      poleActive[1] = true;
      poleActive[3] = true;
      statusTextEl.textContent = "Alternate: Poles 2 & 4 active (Pair B)";
    } else {
      poleActive[0] = true;
      poleActive[2] = true;
      poleActive[1] = false;
      poleActive[3] = false;
      statusTextEl.textContent = "Alternate: Poles 1 & 3 active (Pair A)";
    }
    updateHUD();
    registerPlayerAction();
  }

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

  const energyParticles = [];
  const PARTICLE_COUNT = 36;
  const TUBE_INNER_HALF_WIDTH = 10;

  // Tube obstacles (Level 1 uses 1 stationary; Level 2 uses all 3 swaying)
  const tubeObstacles = [
    { t: 0.32, radius: 10, phase: 0 },
    { t: 0.52, radius: 9, phase: Math.PI / 3 },
    { t: 0.72, radius: 10, phase: Math.PI / 2 },
  ];

  // Target areas (glowing gates along the winding tube)
  const tubeTargets = [
    { t: 0.16, radius: 18, flash: 0 },
    { t: 0.86, radius: 18, flash: 0 },
  ];

  // Winding tube path defined as connected cubic Bezier segments inside PLAY_AREA
  const TUBE_SEGMENTS = [
    {
      p0: { x: PLAY_AREA.x + 24, y: PLAY_AREA.y + 72 },
      p1: { x: PLAY_AREA.x + 150, y: PLAY_AREA.y + 20 },
      p2: { x: PLAY_AREA.x + 190, y: PLAY_AREA.y + 215 },
      p3: { x: PLAY_AREA.x + 315, y: PLAY_AREA.y + 185 },
    },
    {
      p0: { x: PLAY_AREA.x + 315, y: PLAY_AREA.y + 185 },
      p1: { x: PLAY_AREA.x + 415, y: PLAY_AREA.y + 160 },
      p2: { x: PLAY_AREA.x + 355, y: PLAY_AREA.y + 320 },
      p3: { x: PLAY_AREA.x + 495, y: PLAY_AREA.y + 310 },
    },
    {
      p0: { x: PLAY_AREA.x + 495, y: PLAY_AREA.y + 310 },
      p1: { x: PLAY_AREA.x + 625, y: PLAY_AREA.y + 300 },
      p2: { x: PLAY_AREA.x + 565, y: PLAY_AREA.y + 95 },
      p3: { x: PLAY_AREA.x + 685, y: PLAY_AREA.y + 125 },
    },
    {
      p0: { x: PLAY_AREA.x + 685, y: PLAY_AREA.y + 125 },
      p1: { x: PLAY_AREA.x + 770, y: PLAY_AREA.y + 145 },
      p2: { x: PLAY_AREA.x + 720, y: PLAY_AREA.y + 290 },
      p3: { x: PLAY_AREA.x + PLAY_AREA.width - 24, y: PLAY_AREA.y + 265 },
    },
  ];

  function evalCubicBezier(seg, u) {
    const mu = 1 - u;
    const mu2 = mu * mu;
    const u2 = u * u;
    return {
      x:
        mu2 * mu * seg.p0.x +
        3 * mu2 * u * seg.p1.x +
        3 * mu * u2 * seg.p2.x +
        u2 * u * seg.p3.x,
      y:
        mu2 * mu * seg.p0.y +
        3 * mu2 * u * seg.p1.y +
        3 * mu * u2 * seg.p2.y +
        u2 * u * seg.p3.y,
    };
  }

  function evalCubicBezierTangent(seg, u) {
    const mu = 1 - u;
    return {
      x:
        3 * mu * mu * (seg.p1.x - seg.p0.x) +
        6 * mu * u * (seg.p2.x - seg.p1.x) +
        3 * u * u * (seg.p3.x - seg.p2.x),
      y:
        3 * mu * mu * (seg.p1.y - seg.p0.y) +
        6 * mu * u * (seg.p2.y - seg.p1.y) +
        3 * u * u * (seg.p3.y - seg.p2.y),
    };
  }

  function sampleTubePoint(t) {
    const count = TUBE_SEGMENTS.length;
    const scaled = Math.max(0, Math.min(0.99999, t)) * count;
    const idx = Math.floor(scaled);
    const u = scaled - idx;
    const seg = TUBE_SEGMENTS[idx];
    const pos = evalCubicBezier(seg, u);
    const tan = evalCubicBezierTangent(seg, u);
    const len = Math.hypot(tan.x, tan.y) || 1;
    // Unit normal perpendicular to tube direction
    return { x: pos.x, y: pos.y, nx: -tan.y / len, ny: tan.x / len };
  }

  function initEnergyParticles() {
    energyParticles.length = 0;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      energyParticles.push({
        t: i / PARTICLE_COUNT,
        dir: 1,
        speed: 0.065 + Math.random() * 0.045,
        offset: (Math.random() - 0.5) * 8,
        size: 2.2 + Math.random() * 2.4,
        phase: Math.random() * Math.PI * 2,
        speedPulse: 2 + Math.random() * 2.5,
        hitCooldown: 0,
        targetCooldown: 0,
      });
    }
  }

  const clouds = [
    { x: 90, y: 58, scale: 1.0, speed: 12, alpha: 0.55 },
    { x: 340, y: 42, scale: 0.85, speed: 8, alpha: 0.42 },
    { x: 610, y: 66, scale: 1.15, speed: 15, alpha: 0.5 },
    { x: 820, y: 48, scale: 0.78, speed: 10, alpha: 0.38 },
  ];

  function resetGame() {
    score = 0;
    lives = 3;
    energy = MAX_ENERGY;
    level = 1;
    targetsHit = 0;
    timeLeft = LEVEL_TIMES[1];
    polarity = 1;
    poleAngle = 0;
    gravityDir = 0;
    playerActionCount = 0;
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

  function startLevel2() {
    level = 2;
    timeLeft = LEVEL_TIMES[2];
    energy = MAX_ENERGY;
    state = GameState.PLAYING;
    hideOverlay();
    updateHUD();
    statusTextEl.textContent = "Level 2! Challenging timer: 45s";
    lastTime = performance.now();
  }

  function completeLevel1() {
    state = GameState.PAUSED;
    updateHUD();
    showOverlay(
      "Level 1 Complete!",
      `You guided all ${LEVEL_1_TARGET_GOAL} required particles into the target! Ready for Level 2?`,
      "Start Level 2"
    );
    statusTextEl.textContent = "Level 1 Complete!";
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
    if (gravityArrowEl) {
      gravityArrowEl.textContent = GRAVITY_DIRS[gravityDir].label.split(" ")[0];
    }
    if (energyEl) {
      energyEl.textContent = `${energy}`;
    }
    if (levelEl) {
      levelEl.textContent = `${level}`;
    }
    if (timerEl) {
      timerEl.textContent = `${Math.ceil(timeLeft)}s`;
    }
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

  function updateClouds(dt) {
    for (const c of clouds) {
      c.x += c.speed * dt;
      if (c.x - 95 * c.scale > WIDTH) {
        c.x = -95 * c.scale;
      }
    }
  }

  const magneticLinks = [];

  function updateEnergyParticles(dt) {
    const poles = getPolePositions();
    magneticLinks.length = 0;

    // Smoothly oscillating crosswind (calm in Level 1, stronger gusts in Level 2)
    const windScale = level === 1 ? 0.25 : 1.6;
    crosswind =
      (Math.sin(timeElapsed * 0.55) * 0.65 +
        Math.sin(timeElapsed * 1.45) * 0.35) *
      windScale;

    const activeObstacleCount = level === 1 ? 1 : tubeObstacles.length;
    const activeTargetCount = level === 1 ? 1 : tubeTargets.length;
    const levelSpeedScale = level === 1 ? 0.55 : 1.45;

    for (const p of energyParticles) {
      let speedMod = 1;
      const sample = sampleTubePoint(p.t);
      // Tangent vector pointing forward along the tube
      const tx = sample.ny;
      const ty = -sample.nx;
      const px = sample.x + sample.nx * p.offset;
      const py = sample.y + sample.ny * p.offset;

      for (let i = 0; i < poles.length; i++) {
        if (!poleActive[i]) continue;
        const pole = poles[i];
        const dx = pole.x - px;
        const dy = pole.y - py;
        const dist = Math.hypot(dx, dy);

        if (dist < 145 && dist > 1) {
          const isNorth = (i % 2 === 0) === (polarity === 1);
          // N poles attract (+1), S poles repel (-1)
          const sign = isNorth ? 1 : -1;
          const strength = 1 - dist / 145;

          // Change particle direction along the tube based on attraction/repulsion
          const tangentDot = (dx * tx + dy * ty) / dist;
          if (Math.abs(tangentDot) > 0.18 && strength > 0.25) {
            p.dir = tangentDot * sign >= 0 ? 1 : -1;
          }

          // Pull or push lane offset perpendicular to the tube
          const normalDot = (dx * sample.nx + dy * sample.ny) / dist;
          p.offset += normalDot * sign * strength * 42 * dt;
          speedMod += strength * 0.65;

          // Keep a few visual link lines for clear feedback
          if (magneticLinks.length < 10 && strength > 0.3) {
            magneticLinks.push({
              x1: pole.x,
              y1: pole.y,
              x2: px,
              y2: py,
              attract: isNorth,
              alpha: strength * 0.55,
            });
          }
        }
      }

      // Gravity along the tube slope in the particle's current direction
      // Rotates 90 degrees clockwise every 5 player actions
      const GRAVITY_STRENGTH = 0.55;
      const g = GRAVITY_DIRS[gravityDir];
      const gravitySlope = (tx * g.x + ty * g.y) * p.dir;
      speedMod += gravitySlope * GRAVITY_STRENGTH;
      // Subtle sag toward the current gravity direction inside the tube
      p.offset += (sample.nx * g.x + sample.ny * g.y) * 10 * dt;

      // Crosswind pushes particles horizontally along the tube slope and slightly sideways
      speedMod += tx * crosswind * p.dir * 0.32;
      p.offset += sample.nx * crosswind * 14 * dt;

      // Tube boundary collision (bounce softly off hollow channel walls)
      p.offset *= 0.985;
      const maxOffset = TUBE_INNER_HALF_WIDTH - p.size * 0.6;
      if (p.offset > maxOffset) {
        p.offset = maxOffset * 0.88;
      } else if (p.offset < -maxOffset) {
        p.offset = -maxOffset * 0.88;
      }

      if (p.hitCooldown > 0) p.hitCooldown = Math.max(0, p.hitCooldown - dt);
      if (p.targetCooldown > 0) p.targetCooldown = Math.max(0, p.targetCooldown - dt);

      p.t += p.speed * levelSpeedScale * p.dir * Math.max(0.28, speedMod) * dt;
      if (p.t >= 1) p.t -= 1;
      if (p.t < 0) p.t += 1;

      const updatedSample = sampleTubePoint(p.t);
      const upx = updatedSample.x + updatedSample.nx * p.offset;
      const upy = updatedSample.y + updatedSample.ny * p.offset;

      // Obstacle collision: reverse particle direction on contact
      if (p.hitCooldown <= 0) {
        for (let oi = 0; oi < activeObstacleCount; oi++) {
          const obs = tubeObstacles[oi];
          const os = sampleTubePoint(obs.t);
          const sway =
            level === 1 ? 0 : Math.sin(timeElapsed * 2.0 + obs.phase) * 4;
          const ox = os.x + os.nx * sway;
          const oy = os.y + os.ny * sway;
          if (Math.hypot(upx - ox, upy - oy) < obs.radius + p.size) {
            p.dir *= -1;
            p.hitCooldown = 0.45;
            break;
          }
        }
      }

      // Target area collision: award score when a particle reaches a target gate
      if (state === GameState.PLAYING && p.targetCooldown <= 0) {
        for (let ti = 0; ti < activeTargetCount; ti++) {
          const tgt = tubeTargets[ti];
          const ts = sampleTubePoint(tgt.t);
          if (Math.hypot(upx - ts.x, upy - ts.y) < tgt.radius + p.size) {
            score += 5;
            energy = Math.min(MAX_ENERGY, energy + 4);
            tgt.flash = 0.35;
            p.targetCooldown = 1.4;
            if (level === 1) {
              targetsHit += 1;
              statusTextEl.textContent = `Level 1 target: ${targetsHit}/${LEVEL_1_TARGET_GOAL} particles`;
              if (targetsHit >= LEVEL_1_TARGET_GOAL) {
                completeLevel1();
                return;
              }
            }
            updateHUD();
            break;
          }
        }
      }
    }

    for (const tgt of tubeTargets) {
      if (tgt.flash > 0) tgt.flash = Math.max(0, tgt.flash - dt);
    }
  }

  function update(dt) {
    updateClouds(dt);
    updateEnergyParticles(dt);

    if (state !== GameState.PLAYING) {
      // Gentle idle animation in menu
      poleAngle += dt * 0.25;
      timeElapsed += dt;
      return;
    }

    timeElapsed += dt;

    // Level countdown timer
    timeLeft = Math.max(0, timeLeft - dt);
    if (timeLeft <= 0) {
      updateHUD();
      showOverlay(
        "Time's Up!",
        `Reached Level ${level} with score ${score}. Press Play Again to restart.`,
        "Play Again"
      );
      state = GameState.GAME_OVER;
      statusTextEl.textContent = "Time's Up";
      return;
    }
    updateHUD();

    // Player-controlled rotation of the gondola's 4 magnetic poles
    let rotateDir = 0;
    if (keys.has("KeyQ")) rotateDir -= 1;
    if (keys.has("KeyE")) rotateDir += 1;
    if (rotateDir !== 0) {
      poleAngle += rotateDir * 2.4 * dt;
    } else {
      poleAngle += dt * 0.45 * polarity;
    }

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

    gondola.sway =
      moveX * 0.14 +
      crosswind * 0.08 +
      Math.sin(timeElapsed * 2.5) * 0.02;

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
        energy = Math.min(MAX_ENERGY, energy + 10);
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

  function drawClouds() {
    ctx.save();
    for (const c of clouds) {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.scale(c.scale, c.scale);
      ctx.fillStyle = `rgba(232, 244, 255, ${c.alpha})`;
      ctx.beginPath();
      ctx.arc(-28, 6, 18, 0, Math.PI * 2);
      ctx.arc(-8, -4, 24, 0, Math.PI * 2);
      ctx.arc(18, -1, 20, 0, Math.PI * 2);
      ctx.arc(38, 7, 15, 0, Math.PI * 2);
      ctx.arc(4, 10, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  function drawSnowyPeak(peakX, peakY, leftX, rightX, baseY, shadowColor, lightColor, snowRatio) {
    // Shaded left face
    ctx.fillStyle = shadowColor;
    ctx.beginPath();
    ctx.moveTo(peakX, peakY);
    ctx.lineTo(leftX, baseY);
    ctx.lineTo(peakX + (rightX - leftX) * 0.06, baseY);
    ctx.closePath();
    ctx.fill();

    // Lit right face
    ctx.fillStyle = lightColor;
    ctx.beginPath();
    ctx.moveTo(peakX, peakY);
    ctx.lineTo(peakX + (rightX - leftX) * 0.06, baseY);
    ctx.lineTo(rightX, baseY);
    ctx.closePath();
    ctx.fill();

    // Snow cap on both faces
    const h = baseY - peakY;
    const capH = h * snowRatio;
    const leftEdgeX = peakX - (peakX - leftX) * (capH / h);
    const rightEdgeX = peakX + (rightX - peakX) * (capH / h);
    const midX = peakX + (rightX - leftX) * 0.06 * (capH / h);

    // Shadowed snow
    ctx.fillStyle = "#b7d3ec";
    ctx.beginPath();
    ctx.moveTo(peakX, peakY);
    ctx.lineTo(leftEdgeX, peakY + capH);
    ctx.lineTo(leftEdgeX + (midX - leftEdgeX) * 0.45, peakY + capH * 0.78);
    ctx.lineTo(midX, peakY + capH * 1.05);
    ctx.closePath();
    ctx.fill();

    // Bright sunlit snow
    ctx.fillStyle = "#eef6ff";
    ctx.beginPath();
    ctx.moveTo(peakX, peakY);
    ctx.lineTo(midX, peakY + capH * 1.05);
    ctx.lineTo(midX + (rightEdgeX - midX) * 0.48, peakY + capH * 0.76);
    ctx.lineTo(rightEdgeX, peakY + capH * 0.98);
    ctx.closePath();
    ctx.fill();
  }

  function drawMountainBackground() {
    // Crisp alpine twilight-to-dawn sky
    const sky = ctx.createLinearGradient(0, 0, 0, HEIGHT);
    sky.addColorStop(0, "#10284e");
    sky.addColorStop(0.32, "#245282");
    sky.addColorStop(0.62, "#5585ad");
    sky.addColorStop(0.84, "#92b5cf");
    sky.addColorStop(1, "#1b2e47");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // Soft alpine sun/moon halo
    const sunX = WIDTH * 0.78;
    const sunY = 82;
    const halo = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 110);
    halo.addColorStop(0, "rgba(255, 248, 224, 0.95)");
    halo.addColorStop(0.25, "rgba(235, 244, 255, 0.45)");
    halo.addColorStop(1, "rgba(235, 244, 255, 0)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 110, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#f7fbff";
    ctx.beginPath();
    ctx.arc(sunX, sunY, 22, 0, Math.PI * 2);
    ctx.fill();

    // Drifting clouds behind peaks
    drawClouds();

    // Far snowy mountain range
    drawSnowyPeak(120, 178, -50, 310, 460, "#35557a", "#4b729c", 0.34);
    drawSnowyPeak(395, 148, 190, 600, 460, "#2f4f73", "#496f98", 0.38);
    drawSnowyPeak(690, 168, 490, 910, 460, "#35557a", "#5278a1", 0.35);

    // Atmospheric mist band between ranges
    const mist = ctx.createLinearGradient(0, 250, 0, 410);
    mist.addColorStop(0, "rgba(210, 232, 250, 0)");
    mist.addColorStop(0.55, "rgba(210, 232, 250, 0.2)");
    mist.addColorStop(1, "rgba(210, 232, 250, 0)");
    ctx.fillStyle = mist;
    ctx.fillRect(0, 250, WIDTH, 160);

    // Foreground snowy mountain peaks
    drawSnowyPeak(195, 215, -20, 395, HEIGHT, "#1a314f", "#27476e", 0.42);
    drawSnowyPeak(510, 190, 290, 745, HEIGHT, "#172d4a", "#26446b", 0.44);
    drawSnowyPeak(810, 225, 625, 1000, HEIGHT, "#1b3352", "#2b4e78", 0.4);

    // Extra jagged ridge peaks for the more complex Level 2 environment
    if (level === 2) {
      drawSnowyPeak(95, 240, -40, 240, HEIGHT, "#132640", "#1f3d61", 0.38);
      drawSnowyPeak(360, 220, 210, 520, HEIGHT, "#12243d", "#213f63", 0.45);
      drawSnowyPeak(655, 205, 515, 815, HEIGHT, "#132640", "#224166", 0.46);
    }

    // Snowdrifts along the bottom valley
    ctx.fillStyle = "rgba(226, 240, 252, 0.22)";
    ctx.beginPath();
    ctx.moveTo(0, HEIGHT - 28);
    ctx.quadraticCurveTo(220, HEIGHT - 54, 460, HEIGHT - 24);
    ctx.quadraticCurveTo(690, HEIGHT - 50, WIDTH, HEIGHT - 22);
    ctx.lineTo(WIDTH, HEIGHT);
    ctx.lineTo(0, HEIGHT);
    ctx.closePath();
    ctx.fill();
  }

  function getCableYAt(x) {
    // Gentle catenary sag plus crosswind sway between towers
    const norm = (x - WIDTH / 2) / (WIDTH / 2);
    const swayOffset = Math.sin(timeElapsed * 2.2) * crosswind * 5.5;
    return gondola.cableY + (1 - norm * norm) * (14 + swayOffset);
  }

  function drawSheaveWheel(x, y, radius, angle) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    // Outer grooved steel rim
    ctx.fillStyle = "#2b4266";
    ctx.strokeStyle = "#cfe0f5";
    ctx.lineWidth = Math.max(1.2, radius * 0.22);
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Rotating spokes
    ctx.strokeStyle = "#9ab6dc";
    ctx.lineWidth = Math.max(1, radius * 0.16);
    const spokes = 4;
    ctx.beginPath();
    for (let i = 0; i < spokes; i++) {
      const a = (i * Math.PI) / (spokes / 2);
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * (radius * 0.8), Math.sin(a) * (radius * 0.8));
    }
    ctx.stroke();

    // Center axle hub
    ctx.fillStyle = "#eef5ff";
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(1.6, radius * 0.28), 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawCableCarTrack() {
    // Steel lattice support towers
    const towerXs = [58, WIDTH - 58];
    const towerWheelAngle = timeElapsed * 2.2 * polarity;
    for (const tx of towerXs) {
      const topY = gondola.cableY - 12;
      ctx.save();
      ctx.strokeStyle = "#334b6e";
      ctx.lineWidth = 4;

      // Tapered tower legs
      ctx.beginPath();
      ctx.moveTo(tx - 16, HEIGHT);
      ctx.lineTo(tx - 6, topY);
      ctx.moveTo(tx + 16, HEIGHT);
      ctx.lineTo(tx + 6, topY);
      ctx.stroke();

      // Cross-bracing
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#48658f";
      ctx.beginPath();
      for (let y = topY + 28; y < HEIGHT - 20; y += 36) {
        const t1 = (y - topY) / (HEIGHT - topY);
        const t2 = (y + 36 - topY) / (HEIGHT - topY);
        const w1 = 6 + 10 * t1;
        const w2 = 6 + 10 * t2;
        ctx.moveTo(tx - w1, y);
        ctx.lineTo(tx + w2, y + 36);
        ctx.moveTo(tx + w1, y);
        ctx.lineTo(tx - w2, y + 36);
      }
      ctx.stroke();

      // Top crossbar & rotating cable-sheave wheels
      ctx.fillStyle = "#627fa8";
      ctx.fillRect(tx - 22, topY - 4, 44, 8);
      ctx.restore();

      drawSheaveWheel(tx - 13, topY + 2, 7.5, towerWheelAngle);
      drawSheaveWheel(tx + 13, topY + 2, 7.5, towerWheelAngle);
    }

    // Secondary guide cable
    ctx.strokeStyle = "rgba(180, 206, 238, 0.55)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, getCableYAt(0) - 9);
    ctx.quadraticCurveTo(WIDTH / 2, gondola.cableY + 12, WIDTH, getCableYAt(WIDTH) - 9);
    ctx.stroke();

    // Main haul cable with gentle sag and crosswind sway
    const midSway = Math.sin(timeElapsed * 2.2) * crosswind * 11;
    ctx.strokeStyle = "#dce8f8";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, gondola.cableY);
    ctx.quadraticCurveTo(
      WIDTH / 2,
      gondola.cableY + 28 + midSway,
      WIDTH,
      gondola.cableY
    );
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
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const traceTube = () => {
      ctx.beginPath();
      const first = TUBE_SEGMENTS[0].p0;
      ctx.moveTo(first.x, first.y);
      for (const seg of TUBE_SEGMENTS) {
        ctx.bezierCurveTo(
          seg.p1.x,
          seg.p1.y,
          seg.p2.x,
          seg.p2.y,
          seg.p3.x,
          seg.p3.y
        );
      }
    };

    // Outer casing
    traceTube();
    ctx.strokeStyle = "rgba(18, 32, 58, 0.92)";
    ctx.lineWidth = 36;
    ctx.stroke();

    // Glowing border
    traceTube();
    ctx.strokeStyle =
      polarity === 1
        ? "rgba(56, 232, 255, 0.58)"
        : "rgba(255, 190, 59, 0.58)";
    ctx.lineWidth = 28;
    ctx.stroke();

    // Inner hollow channel
    traceTube();
    ctx.strokeStyle = "rgba(7, 13, 26, 0.9)";
    ctx.lineWidth = 20;
    ctx.stroke();

    // Animated dashed energy guide inside the winding tube
    traceTube();
    ctx.setLineDash([12, 26]);
    ctx.lineDashOffset = -timeElapsed * 55 * polarity;
    ctx.strokeStyle =
      polarity === 1
        ? "rgba(110, 247, 255, 0.42)"
        : "rgba(255, 210, 102, 0.42)";
    ctx.lineWidth = 3;
    ctx.stroke();

    // Level 2 split-lane divider rail down the center of the winding tube
    if (level === 2) {
      traceTube();
      ctx.setLineDash([18, 10]);
      ctx.lineDashOffset = 0;
      ctx.strokeStyle = "rgba(255, 190, 59, 0.65)";
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawBackground() {
    drawMountainBackground();
    drawCableCarTrack();
    drawPlayingArea();
    drawWindingTube();
  }

  function drawQuadrupole() {
    const sleeveX = gondola.x;
    const sleeveY = gondola.y - gondola.height / 2 - 22;
    const sleeveRadius = 14;
    const poleRadius = 46;

    ctx.save();
    ctx.translate(sleeveX, sleeveY);

    // Outer quadrupole field ring
    ctx.setLineDash([5, 6]);
    ctx.strokeStyle =
      polarity === 1
        ? "rgba(56, 232, 255, 0.28)"
        : "rgba(255, 190, 59, 0.28)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, poleRadius + 16, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Magnetic flux arcs connecting adjacent active N <-> S poles
    for (let i = 0; i < 4; i++) {
      const next = (i + 1) % 4;
      if (!poleActive[i] || !poleActive[next]) continue;

      const a1 = poleAngle + (i * Math.PI) / 2;
      const a2 = poleAngle + ((i + 1) * Math.PI) / 2;
      const midA = (a1 + a2) / 2;
      const x1 = Math.cos(a1) * poleRadius;
      const y1 = Math.sin(a1) * poleRadius;
      const x2 = Math.cos(a2) * poleRadius;
      const y2 = Math.sin(a2) * poleRadius;
      const cx = Math.cos(midA) * (poleRadius * 0.48);
      const cy = Math.sin(midA) * (poleRadius * 0.48);

      ctx.strokeStyle =
        polarity === 1
          ? "rgba(56, 232, 255, 0.34)"
          : "rgba(255, 190, 59, 0.34)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(cx, cy, x2, y2);
      ctx.stroke();
    }

    // Metallic cable-sleeve collar housing
    ctx.fillStyle = "#223452";
    ctx.strokeStyle = "#8eb2e0";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, sleeveRadius + 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Inner cable bore
    ctx.fillStyle = "#0a1324";
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();

    // 4 magnetic poles clamped around the cable-sleeve quadrupole mechanism
    for (let i = 0; i < 4; i++) {
      const a = poleAngle + (i * Math.PI) / 2;
      const px = Math.cos(a) * poleRadius;
      const py = Math.sin(a) * poleRadius;
      const isNorth = (i % 2 === 0) === (polarity === 1);

      ctx.save();
      ctx.rotate(a);

      // Structural yoke arm from cable sleeve to pole
      ctx.fillStyle = "#3a557c";
      ctx.strokeStyle = "#9ab8e0";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(sleeveRadius, -5, poleRadius - sleeveRadius - 8, 10, 3);
      ctx.fill();
      ctx.stroke();

      // Copper electromagnet coil band
      ctx.fillStyle = "#d9822b";
      ctx.fillRect(sleeveRadius + 8, -7, 10, 14);

      ctx.restore();

      // Pole glow (only when active)
      const isActive = poleActive[i];
      if (isActive) {
        ctx.fillStyle = isNorth
          ? "rgba(56, 232, 255, 0.3)"
          : "rgba(255, 84, 112, 0.3)";
        ctx.beginPath();
        ctx.arc(px, py, 16, 0, Math.PI * 2);
        ctx.fill();
      }

      // Magnetic pole tip
      ctx.fillStyle = isActive
        ? isNorth
          ? "#38e8ff"
          : "#ff5470"
        : "#223047";
      ctx.strokeStyle = isActive ? "#f2f7ff" : "#5e7294";
      ctx.lineWidth = 1.5;
      if (!isActive) ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(px, py, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = isActive ? "#081020" : "#7c91b5";
      ctx.font = "bold 10px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(isNorth ? "N" : "S", px, py + 0.5);
    }

    ctx.restore();
  }

  function drawGondola() {
    const anchorY = getCableYAt(gondola.x);

    // Dual-wheel rotating sheave carriage riding on the cable
    const trolleyWheelAngle = gondola.x * 0.12;
    ctx.save();
    ctx.fillStyle = "#536f99";
    ctx.fillRect(gondola.x - 18, anchorY - 12, 36, 6);
    ctx.restore();

    drawSheaveWheel(gondola.x - 11, anchorY - 2, 6.5, trolleyWheelAngle);
    drawSheaveWheel(gondola.x + 11, anchorY - 2, 6.5, trolleyWheelAngle);

    // Support hanger cable from trolley to gondola
    ctx.strokeStyle = "#c8daf2";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(gondola.x, anchorY + 2);
    ctx.lineTo(gondola.x, gondola.y - gondola.height / 2 - 4);
    ctx.stroke();

    // Gondola cabin
    ctx.save();
    ctx.translate(gondola.x, gondola.y);
    ctx.rotate(gondola.sway);

    if (gondola.invulnTimer > 0 && Math.floor(timeElapsed * 14) % 2 === 0) {
      ctx.globalAlpha = 0.45;
    }

    const hw = gondola.width / 2;
    const hh = gondola.height / 2;

    // Curved hanger yoke on roof
    ctx.strokeStyle = "#a8c2e6";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-10, -hh);
    ctx.lineTo(0, -hh - 8);
    ctx.lineTo(10, -hh);
    ctx.stroke();

    // Cabin body (classic alpine red-and-cream)
    const bodyGrad = ctx.createLinearGradient(0, -hh, 0, hh);
    bodyGrad.addColorStop(0, "#e84a5f");
    bodyGrad.addColorStop(0.55, "#c9354b");
    bodyGrad.addColorStop(1, "#962436");
    ctx.fillStyle = bodyGrad;
    ctx.strokeStyle = "#f2f7ff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-hw, -hh, gondola.width, gondola.height, 9);
    ctx.fill();
    ctx.stroke();

    // Cream alpine stripe
    ctx.fillStyle = "#f4efe6";
    ctx.fillRect(-hw + 2, 2, gondola.width - 4, 4);

    // Panoramic tinted windows with warm interior glow
    const winGrad = ctx.createLinearGradient(0, -hh + 5, 0, 1);
    winGrad.addColorStop(0, "#63d9ff");
    winGrad.addColorStop(1, "#ffdfa0");
    ctx.fillStyle = winGrad;
    ctx.beginPath();
    ctx.roundRect(-hw + 6, -hh + 5, 13, 10, 3);
    ctx.roundRect(-6.5, -hh + 5, 13, 10, 3);
    ctx.roundRect(hw - 19, -hh + 5, 13, 10, 3);
    ctx.fill();

    // Window specular highlight
    ctx.fillStyle = "rgba(255, 255, 255, 0.5)";
    ctx.fillRect(-hw + 8, -hh + 6, 4, 7);
    ctx.fillRect(-4.5, -hh + 6, 4, 7);
    ctx.fillRect(hw - 17, -hh + 6, 4, 7);

    // Bottom bumper skid
    ctx.fillStyle = "#1d2d45";
    ctx.beginPath();
    ctx.roundRect(-hw + 6, hh - 2, gondola.width - 12, 4, 2);
    ctx.fill();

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

  function drawEnergyParticles() {
    ctx.save();
    // Clip to the playing area so particles stay neatly framed
    ctx.beginPath();
    ctx.roundRect(
      PLAY_AREA.x,
      PLAY_AREA.y,
      PLAY_AREA.width,
      PLAY_AREA.height,
      14
    );
    ctx.clip();

    for (const p of energyParticles) {
      const pulse = 0.7 + 0.3 * Math.sin(timeElapsed * p.speedPulse + p.phase);

      // Smooth trailing tail behind each moving particle along the tube
      const trailSteps = 3;
      for (let s = trailSteps; s >= 1; s--) {
        let trailT = p.t - s * 0.008 * p.dir;
        if (trailT < 0) trailT += 1;
        if (trailT >= 1) trailT -= 1;
        const ts = sampleTubePoint(trailT);
        const tx = ts.x + ts.nx * p.offset;
        const ty = ts.y + ts.ny * p.offset;
        const alpha = (1 - s / (trailSteps + 1)) * 0.28 * pulse;
        const tr = p.size * (1.1 - s * 0.2);

        ctx.fillStyle =
          polarity === 1
            ? `rgba(56, 232, 255, ${alpha})`
            : `rgba(255, 190, 59, ${alpha})`;
        ctx.beginPath();
        ctx.arc(tx, ty, Math.max(1, tr), 0, Math.PI * 2);
        ctx.fill();
      }

      const sample = sampleTubePoint(p.t);
      const px = sample.x + sample.nx * p.offset;
      const py = sample.y + sample.ny * p.offset;
      const glowRadius = p.size * (3.0 + pulse * 1.4);

      const grad = ctx.createRadialGradient(px, py, 0, px, py, glowRadius);
      if (polarity === 1) {
        grad.addColorStop(0, `rgba(225, 253, 255, ${0.95 * pulse})`);
        grad.addColorStop(0.35, `rgba(56, 232, 255, ${0.65 * pulse})`);
        grad.addColorStop(1, "rgba(56, 232, 255, 0)");
      } else {
        grad.addColorStop(0, `rgba(255, 248, 215, ${0.95 * pulse})`);
        grad.addColorStop(0.35, `rgba(255, 190, 59, ${0.65 * pulse})`);
        grad.addColorStop(1, "rgba(255, 190, 59, 0)");
      }

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, glowRadius, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function drawMagneticLinks() {
    ctx.save();
    ctx.setLineDash([4, 5]);
    ctx.lineWidth = 1.5;
    for (const link of magneticLinks) {
      ctx.strokeStyle = link.attract
        ? `rgba(56, 232, 255, ${link.alpha})`
        : `rgba(255, 84, 112, ${link.alpha})`;
      ctx.beginPath();
      ctx.moveTo(link.x1, link.y1);
      ctx.lineTo(link.x2, link.y2);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawCrosswindStreaks() {
    const strength = Math.abs(crosswind);
    if (strength < 0.08) return;

    ctx.save();
    ctx.strokeStyle = `rgba(220, 240, 255, ${0.12 + strength * 0.16})`;
    ctx.lineWidth = 1.5;
    ctx.lineCap = "round";

    const dir = crosswind >= 0 ? 1 : -1;
    for (let i = 0; i < 8; i++) {
      const y = 96 + ((i * 61) % (HEIGHT - 130));
      const speed = 150 + i * 22;
      const base = (timeElapsed * speed * dir + i * 170) % (WIDTH + 160);
      const x = base < -80 ? base + WIDTH + 160 : base - 80;
      const len = 28 + strength * 44;

      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + len * dir, y + 3);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawTubeObstaclesAndTargets() {
    ctx.save();
    const activeObstacleCount = level === 1 ? 1 : tubeObstacles.length;
    const activeTargetCount = level === 1 ? 1 : tubeTargets.length;

    // Target areas (glowing collector rings)
    for (let ti = 0; ti < activeTargetCount; ti++) {
      const tgt = tubeTargets[ti];
      const ts = sampleTubePoint(tgt.t);
      const glow = tgt.flash > 0 ? 1 : 0.65;
      ctx.strokeStyle =
        tgt.flash > 0
          ? `rgba(110, 255, 190, ${glow})`
          : `rgba(56, 232, 160, ${0.55 + Math.sin(timeElapsed * 3) * 0.2})`;
      ctx.lineWidth = tgt.flash > 0 ? 4 : 2.5;
      ctx.beginPath();
      ctx.arc(ts.x, ts.y, tgt.radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle =
        tgt.flash > 0
          ? "rgba(110, 255, 190, 0.28)"
          : "rgba(56, 232, 160, 0.12)";
      ctx.beginPath();
      ctx.arc(ts.x, ts.y, tgt.radius - 2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Obstacles inside the winding tube
    for (let oi = 0; oi < activeObstacleCount; oi++) {
      const obs = tubeObstacles[oi];
      const os = sampleTubePoint(obs.t);
      const sway = level === 1 ? 0 : Math.sin(timeElapsed * 2.0 + obs.phase) * 4;
      const ox = os.x + os.nx * sway;
      const oy = os.y + os.ny * sway;

      ctx.save();
      ctx.translate(ox, oy);
      ctx.rotate(timeElapsed * 2.4 + obs.phase);
      ctx.fillStyle = "#ff5470";
      ctx.strokeStyle = "#ffd6de";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(-obs.radius, -obs.radius * 0.55, obs.radius * 2, obs.radius * 1.1, 3);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  function render() {
    drawBackground();
    drawCrosswindStreaks();
    drawTubeObstaclesAndTargets();
    drawEnergyParticles();
    drawMagneticLinks();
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
      alternatePolePair();
      updateHUD();
    } else if (e.code === "Tab" && state === GameState.PLAYING) {
      e.preventDefault();
      alternatePolePair();
    } else if (
      (e.code === "Digit1" ||
        e.code === "Digit2" ||
        e.code === "Digit3" ||
        e.code === "Digit4") &&
      state === GameState.PLAYING
    ) {
      const idx = Number(e.code.replace("Digit", "")) - 1;
      togglePole(idx);
    } else if (e.code === "KeyP" && (state === GameState.PLAYING || state === GameState.PAUSED)) {
      togglePause();
    }
  });

  canvas.addEventListener("click", (e) => {
    if (state !== GameState.PLAYING) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = WIDTH / rect.width;
    const scaleY = HEIGHT / rect.height;
    const mx = (e.clientX - rect.left) * scaleX;
    const my = (e.clientY - rect.top) * scaleY;

    const positions = getPolePositions();
    for (const p of positions) {
      if (Math.hypot(mx - p.x, my - p.y) <= 22) {
        togglePole(p.index);
        break;
      }
    }
  });

  window.addEventListener("keyup", (e) => {
    keys.delete(e.code);
  });

  startBtn.addEventListener("click", () => {
    if (state === GameState.PAUSED && level === 1 && targetsHit >= LEVEL_1_TARGET_GOAL) {
      startLevel2();
    } else if (state === GameState.PAUSED) {
      togglePause();
    } else {
      startGame();
    }
  });

  initEnergyParticles();
  resetGame();
  lastTime = performance.now();
  requestAnimationFrame(loop);
})();
