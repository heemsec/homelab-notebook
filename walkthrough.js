'use strict';
// First-launch walkthrough. Shown once, remembered on this device, and reopened any time from
// Settings > About > Show the walkthrough again. Same pattern as HomeLab Power 1.6.2.
(() => {
  const KEY = 'homelab-notebook-walkthrough-seen';
  const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108" aria-hidden="true" focusable="false"><defs><radialGradient id="walkTile" cx="36%" cy="28%" r="78%"><stop offset="0%" stop-color="#FFFFFF"/><stop offset="100%" stop-color="#7EC8F2"/></radialGradient></defs><rect width="108" height="108" rx="29.7" fill="url(#walkTile)"/><g transform="translate(54 54) scale(1.0) translate(-54 -54)"><path fill="#0B1628" fill-rule="evenodd" d="M30.5 25L42.5 25L65.5 60.25L65.5 25L77.5 25L77.5 83L65.5 83L42.5 47.75L42.5 83L30.5 83ZM33.75 30.5h5.5v5.5h-5.5ZM33.75 72h5.5v5.5h-5.5ZM68.75 30.5h5.5v5.5h-5.5ZM68.75 72h5.5v5.5h-5.5Z"/></g></svg>';
  const STEPS = [
    {
      title: 'Welcome to HomeLab Notebook',
      body: 'Write down every host, IP address, and service in your lab, and HomeLab Notebook keeps it all in one place. It only takes a minute, and your notes stay on this device.',
      points: []
    },
    {
      title: 'Add your hosts',
      body: 'Use Quick add on the Inventory tab, or Add host for the full details.',
      points: [
        'Give each host a name, a type, and an IP address or hostname.',
        'Pick a parent host, like the switch or server it runs on, so the diagram can connect them.',
        'Add the services that run on each host, plus its VLAN, operating system, and notes.',
        'Short on time? Start from a template, or load the example lab to look around.'
      ]
    },
    {
      title: 'See the diagram and cheat sheet',
      body: 'The Diagram and Cheat sheet tabs turn your inventory into pictures and pages you can keep.',
      points: [
        'The network diagram is drawn from your parent host links, with routers at the top, then hosts, then VMs and LXCs.',
        'Zoom in and out, and save the diagram as a PNG, JPEG, SVG, or PDF.',
        'The cheat sheet is a printable one-pager of every host, IP address, and service.'
      ]
    },
    {
      title: 'Check security and power',
      body: 'The Security and power tab helps you keep an eye on the health of your lab.',
      points: [
        'Keep track of patches, end-of-life dates, certificates, and domains.',
        'Work out UPS runtime, cost per service, and which devices waste power.',
        'Lock the app with a PIN in Settings, and send a lab to HomeLab Power to price it.'
      ]
    }
  ];

  function seen() {
    try { return localStorage.getItem(KEY) === '1'; } catch { return true; }
  }
  function markSeen() {
    try { localStorage.setItem(KEY, '1'); } catch {}
  }

  const css = `
dialog.walkthrough{width:min(460px,calc(100vw - 24px));max-width:calc(100vw - 24px);max-height:calc(100dvh - 24px);padding:0;margin:auto;border-radius:20px;box-sizing:border-box}
dialog.walkthrough .walk-body{display:flex;flex-direction:column;gap:14px;padding:20px 20px 18px;max-height:calc(100dvh - 26px);overflow:auto;box-sizing:border-box}
.walk-top{display:flex;align-items:center;justify-content:space-between;gap:12px}
.walk-brand{display:flex;align-items:center;gap:10px;font-weight:700;font-size:0.95rem}
.walk-brand svg{width:36px;height:36px;border-radius:9px;display:block}
.walk-skip{min-height:44px;padding:6px 12px;font-size:0.9rem}
.walk-step{display:flex;flex-direction:column;gap:10px}
.walk-count{margin:0;color:var(--muted);font-size:0.8125rem;font-weight:600;letter-spacing:0.02em}
.walk-step h2{margin:0;font-size:1.35rem;line-height:1.25}
.walk-step p{margin:0;line-height:1.5}
.walk-step ul{margin:0;padding-left:1.2rem;display:flex;flex-direction:column;gap:6px;line-height:1.45}
.walk-dots{display:flex;justify-content:center;gap:8px;margin:2px 0 0}
.walk-dots span{width:8px;height:8px;border-radius:50%;background:var(--line);opacity:.6}
.walk-dots span[aria-current="step"]{background:var(--accent);opacity:1;width:22px;border-radius:4px}
.walk-actions{display:flex;gap:10px;justify-content:flex-end}
.walk-actions button{flex:1 1 0;min-width:0}
.walk-live{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
@media (max-width:380px){dialog.walkthrough .walk-body{padding:16px 16px 14px}}
@media (max-height:520px){dialog.walkthrough .walk-body{gap:10px;padding:14px 16px} .walk-step h2{font-size:1.15rem}}
@media (min-width:900px){dialog.walkthrough{width:min(520px,calc(100vw - 48px))}}
`;

  let dialog = null;
  let index = 0;
  let opener = null;

  function build() {
    if (dialog) return dialog;
    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    dialog = document.createElement('dialog');
    dialog.className = 'modal walkthrough';
    dialog.id = 'walkthrough';
    dialog.setAttribute('aria-labelledby', 'walkTitle');
    dialog.setAttribute('aria-describedby', 'walkBody');
    dialog.innerHTML = `<div class="walk-body">
<div class="walk-top"><span class="walk-brand">${LOGO}<span>HomeLab Notebook</span></span><button type="button" class="quiet walk-skip" id="walkSkip">Skip</button></div>
<div class="walk-step" id="walkStep">
<p class="walk-count" id="walkCount"></p>
<h2 id="walkTitle" tabindex="-1"></h2>
<div id="walkBody"></div>
</div>
<div class="walk-dots" id="walkDots" aria-hidden="true"></div>
<div class="walk-actions"><button type="button" class="secondary" id="walkBack">Back</button><button type="button" id="walkNext">Next</button></div>
<p class="walk-live" id="walkLive" aria-live="polite"></p>
</div>`;
    document.body.appendChild(dialog);
    dialog.querySelector('#walkSkip').addEventListener('click', () => dialog.close());
    dialog.querySelector('#walkBack').addEventListener('click', () => go(index - 1));
    dialog.querySelector('#walkNext').addEventListener('click', () => {
      if (index >= STEPS.length - 1) dialog.close();
      else go(index + 1);
    });
    dialog.addEventListener('keydown', event => {
      if (event.key === 'ArrowRight' && index < STEPS.length - 1) { event.preventDefault(); go(index + 1); }
      if (event.key === 'ArrowLeft' && index > 0) { event.preventDefault(); go(index - 1); }
    });
    dialog.addEventListener('close', () => {
      markSeen();
      const target = opener && document.contains(opener) ? opener : null;
      opener = null;
      if (target) target.focus();
    });
    return dialog;
  }

  function go(next, announce) {
    index = Math.max(0, Math.min(STEPS.length - 1, next));
    const step = STEPS[index];
    const last = index === STEPS.length - 1;
    dialog.querySelector('#walkCount').textContent = `Step ${index + 1} of ${STEPS.length}`;
    dialog.querySelector('#walkTitle').textContent = step.title;
    const body = dialog.querySelector('#walkBody');
    body.textContent = '';
    const p = document.createElement('p');
    p.textContent = step.body;
    body.appendChild(p);
    if (step.points.length) {
      const ul = document.createElement('ul');
      for (const point of step.points) {
        const li = document.createElement('li');
        li.textContent = point;
        ul.appendChild(li);
      }
      body.appendChild(ul);
    }
    const dots = dialog.querySelector('#walkDots');
    dots.textContent = '';
    STEPS.forEach((_, i) => {
      const dot = document.createElement('span');
      if (i === index) dot.setAttribute('aria-current', 'step');
      dots.appendChild(dot);
    });
    const back = dialog.querySelector('#walkBack');
    back.hidden = index === 0;
    dialog.querySelector('#walkNext').textContent = last ? 'Get started' : 'Next';
    dialog.querySelector('#walkSkip').hidden = last;
    if (announce !== false) {
      dialog.querySelector('#walkLive').textContent = `Step ${index + 1} of ${STEPS.length}: ${step.title}`;
    }
    dialog.querySelector('.walk-body').scrollTop = 0;
  }

  function open(from) {
    build();
    if (dialog.open) return;
    opener = from || null;
    go(0, false);
    dialog.showModal();
    dialog.querySelector('#walkNext').focus({preventScroll: true});
  }

  window.HomelabWalkthrough = {open, seen, key: KEY};

  const replay = document.getElementById('replayWalkthrough');
  if (replay) replay.addEventListener('click', () => open(replay));

  // Settings > About > Rate HomeLab Notebook: the Play listing. On Android the native plugin opens the
  // Play Store app (and falls back to the web listing); on the web the link opens play.google.com as usual.
  const rateLink = document.getElementById('rateApp');
  if (rateLink && typeof window.NativeOpenStoreListing === 'function') {
    rateLink.addEventListener('click', event => {
      event.preventDefault();
      Promise.resolve().then(() => window.NativeOpenStoreListing()).catch(() => {
        if (typeof window.NativeOpenUrl === 'function') window.NativeOpenUrl(rateLink.href);
      });
    });
  }

  // First launch.
  if (seen()) return;
  // Automated browser tests drive the app from a fresh profile; they open the walkthrough on purpose instead.
  if (navigator.webdriver && !new URLSearchParams(location.search).has('walkthrough')) return;
  const blocked = () => {
    if (document.querySelector('dialog[open]')) return true;
    const gate = document.getElementById('app-lock-gate');
    return !!(gate && !gate.hidden);
  };
  const start = () => {
    if (seen()) return;
    if (blocked()) {
      // Wait until the lock screen or another dialog (such as a received share link) is gone.
      const again = () => { if (!blocked()) { document.removeEventListener('close', again, true); start(); } };
      document.addEventListener('close', again, true);
      const gate = document.getElementById('app-lock-gate');
      if (gate && !gate.hidden) {
        const obs = new MutationObserver(() => { if (gate.hidden) { obs.disconnect(); setTimeout(start, 50); } });
        obs.observe(gate, {attributes: true, attributeFilter: ['hidden']});
      }
      return;
    }
    open(null);
  };
  if (document.readyState === 'complete') setTimeout(start, 0);
  else window.addEventListener('load', () => setTimeout(start, 0), {once: true});
})();
