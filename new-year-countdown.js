export const NEW_YEAR_TARGET_MS = Date.parse('2027-01-01T00:00:00+01:00');

export function getCountdownState(nowMs, targetMs = NEW_YEAR_TARGET_MS) {
  const remaining = Math.max(0, targetMs - nowMs);
  return {
    remaining,
    days: Math.floor(remaining / 86400000),
    hours: Math.floor((remaining % 86400000) / 3600000),
    minutes: Math.floor((remaining % 3600000) / 60000),
    seconds: Math.floor((remaining % 60000) / 1000),
    reached: remaining === 0,
  };
}

function pad(value) {
  return String(value).padStart(2, '0');
}

function initNewYearCountdown() {
  const panel = document.querySelector('#newYearCountdown');
  if (!panel) return;

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const days = document.querySelector('#countdownDays');
  const hours = document.querySelector('#countdownHours');
  const minutes = document.querySelector('#countdownMinutes');
  const seconds = document.querySelector('#countdownSeconds');
  const state = document.querySelector('#newYearState');
  const fireworks = document.querySelector('#newYearFireworks');
  const soundButton = document.querySelector('#enableNewYearSound');
  const muteButton = document.querySelector('#muteNewYearSound');
  const replayButton = document.querySelector('#replayNewYear');
  const audio = document.querySelector('#newYearAudio');
  const image = document.querySelector('#newYearImage');
  let celebrated = false;
  let animationFrame = 0;
  let timer = 0;
  let soundEnabled = false;
  let particles = [];

  const imageSrc = panel.dataset.imageSrc.trim();
  if (imageSrc) {
    image.src = imageSrc;
    image.hidden = false;
  }
  const audioSrc = panel.dataset.audioSrc.trim();
  if (audioSrc) {
    audio.src = audioSrc;
  }

  function showCelebration(launchFireworks) {
    panel.setAttribute('aria-label', 'Bonne année 2027');
    days.textContent = '00';
    hours.textContent = '00';
    minutes.textContent = '00';
    seconds.textContent = '00';
    state.hidden = false;
    replayButton.hidden = reduceMotion;
    if (soundEnabled && audioSrc) {
      audio.play().catch(() => {
        muteButton.hidden = true;
      });
    }
    if (launchFireworks && !reduceMotion) launchFireworksOnce();
  }

  function update(nowMs = Date.now()) {
    const countdown = getCountdownState(nowMs);
    if (!countdown.reached) {
      days.textContent = countdown.days;
      hours.textContent = pad(countdown.hours);
      minutes.textContent = pad(countdown.minutes);
      seconds.textContent = pad(countdown.seconds);
      return false;
    }
    if (!celebrated) {
      celebrated = true;
      const arrivedAtOrAfterMidnight = nowMs >= NEW_YEAR_TARGET_MS;
      showCelebration(arrivedAtOrAfterMidnight && nowMs - NEW_YEAR_TARGET_MS < 1500);
    }
    return true;
  }

  function stopFireworks() {
    cancelAnimationFrame(animationFrame);
    fireworks.hidden = true;
    particles = [];
  }

  function launchFireworksOnce() {
    if (reduceMotion || fireworks.hidden === false) return;
    const canvas = document.createElement('canvas');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    const context = canvas.getContext('2d');
    if (!context) return;
    fireworks.replaceChildren(canvas);
    fireworks.hidden = false;
    particles = [];

    const burstCount = window.innerWidth < 540 ? 5 : 8;
    for (let burst = 0; burst < burstCount; burst++) {
      const x = canvas.width * (.18 + Math.random() * .64);
      const y = canvas.height * (.16 + Math.random() * .42);
      for (let i = 0; i < 22; i++) {
        const angle = (Math.PI * 2 * i) / 22;
        const speed = 1.4 + Math.random() * 2.8;
        particles.push({
          x, y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 50 + Math.random() * 18,
          size: 1.2 + Math.random() * 1.4,
          red: 180 + Math.random() * 75,
          green: 145 + Math.random() * 90,
          blue: 95 + Math.random() * 80,
        });
      }
    }

    function draw() {
      context.fillStyle = 'rgba(8, 9, 11, .18)';
      context.fillRect(0, 0, canvas.width, canvas.height);
      particles = particles.filter(particle => particle.life > 0);
      for (const particle of particles) {
        particle.x += particle.vx;
        particle.y += particle.vy;
        particle.vy += .018;
        particle.life -= 1;
        context.beginPath();
        context.fillStyle = `rgba(${particle.red}, ${particle.green}, ${particle.blue}, ${Math.min(1, particle.life / 28)})`;
        context.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
        context.fill();
      }
      if (particles.length) animationFrame = requestAnimationFrame(draw);
      else stopFireworks();
    }
    animationFrame = requestAnimationFrame(draw);
  }

  soundButton.addEventListener('click', () => {
    soundEnabled = true;
    soundButton.hidden = true;
    muteButton.hidden = false;
    muteButton.setAttribute('aria-pressed', 'false');
    muteButton.textContent = 'Couper le son';
    audio.volume = .55;
  });

  muteButton.addEventListener('click', () => {
    const muted = !audio.muted;
    audio.muted = muted;
    muteButton.setAttribute('aria-pressed', String(muted));
    muteButton.textContent = muted ? 'Réactiver le son' : 'Couper le son';
  });

  replayButton.addEventListener('click', () => {
    stopFireworks();
    launchFireworksOnce();
    if (soundEnabled && audioSrc) {
      audio.currentTime = 0;
      audio.play().catch(() => {});
    }
  });

  function refresh() {
    update();
  }
  timer = window.setInterval(refresh, 250);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh();
  });

  if (update()) return;
  window.addEventListener('beforeunload', () => {
    window.clearInterval(timer);
    stopFireworks();
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initNewYearCountdown);
  } else {
    initNewYearCountdown();
  }
}
