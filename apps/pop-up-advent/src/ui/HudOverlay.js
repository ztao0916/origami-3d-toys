import { FEATURED_TODAY_DAY } from '../world/AdventGrid.js';

export class HudOverlay {
  constructor(containerEl, { onToggleView, onToggleMute, onReset }) {
    this.root = document.createElement('div');
    this.root.className = 'hud-root';
    this._defaultHint =
      `Tap glowing Day ${FEATURED_TODAY_DAY} or walk with WASD/Arrows · Drag to orbit · Pinch/Scroll to zoom`;
    this._noteTimer = null;

    this.root.innerHTML = `
      <div class="hud-top">
        <div class="hud-brand">
          <div class="hud-title">
            Pop-up Advent
            <span class="hud-badge" data-progress>0 / 25</span>
            <span class="hud-badge is-gold" data-bells>Bells: 0 / 3</span>
          </div>
          <div class="hud-subtitle" data-subtitle>Tap today’s glowing tile (Day ${FEATURED_TODAY_DAY}) &amp; collect golden bells</div>
        </div>
        <div class="hud-controls">
          <button class="hud-btn" type="button" data-action="view">View: Overview</button>
          <button class="hud-btn" type="button" data-action="mute">Sound: On</button>
          <button class="hud-btn" type="button" data-action="reset">Reset</button>
        </div>
      </div>

      <div class="hud-bottom-wrap">
        <div class="note-card" data-note-card role="status">
          <div>
            <div class="note-eyebrow" data-note-eyebrow>Day ${FEATURED_TODAY_DAY}</div>
            <div class="note-title" data-note-title></div>
            <div class="note-body" data-note-body></div>
          </div>
          <button class="note-close" type="button" data-action="close-note" aria-label="Close note">×</button>
        </div>

        <div class="hud-bottom">
          <div class="hud-hint" data-hint>${this._defaultHint}</div>
          <div class="hud-metrics" data-metrics></div>
        </div>
      </div>
    `;

    containerEl.appendChild(this.root);

    this.progressEl = this.root.querySelector('[data-progress]');
    this.bellsEl = this.root.querySelector('[data-bells]');
    this.subtitleEl = this.root.querySelector('[data-subtitle]');
    this.viewBtn = this.root.querySelector('[data-action="view"]');
    this.muteBtn = this.root.querySelector('[data-action="mute"]');
    this.resetBtn = this.root.querySelector('[data-action="reset"]');
    this.noteCard = this.root.querySelector('[data-note-card]');
    this.noteEyebrow = this.root.querySelector('[data-note-eyebrow]');
    this.noteTitle = this.root.querySelector('[data-note-title]');
    this.noteBody = this.root.querySelector('[data-note-body]');
    this.closeNoteBtn = this.root.querySelector('[data-action="close-note"]');
    this.hintEl = this.root.querySelector('[data-hint]');
    this.metricsEl = this.root.querySelector('[data-metrics]');

    this.viewBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const mode = onToggleView?.();
      this.setViewMode(mode);
    });

    this.muteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const muted = onToggleMute?.();
      this.setMuted(Boolean(muted));
    });

    this.resetBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      onReset?.();
    });

    this.closeNoteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.hideNoteCard();
    });
  }

  setViewMode(mode) {
    this.viewBtn.textContent = mode === 'follow' ? 'View: Follow' : 'View: Overview';
  }

  setMuted(muted) {
    this.muteBtn.textContent = muted ? 'Sound: Off' : 'Sound: On';
  }

  setProgress(openedCount, total = 25) {
    this.progressEl.textContent = `${openedCount} / ${total}`;
  }

  setBellCount(count, total = 3) {
    this.bellsEl.textContent = `Bells: ${count} / ${total}`;
  }

  setTodayOpened(opened) {
    this.subtitleEl.textContent = opened
      ? 'Poke any pop-up building for a surprise · Collect all 3 golden bells'
      : `Tap today’s glowing tile (Day ${FEATURED_TODAY_DAY}) & collect golden bells`;
  }

  showNoteCard({ eyebrow, title, body }, durationMs = 7500) {
    if (this._noteTimer) {
      clearTimeout(this._noteTimer);
      this._noteTimer = null;
    }
    this.noteEyebrow.textContent = eyebrow || 'Holiday Note';
    this.noteTitle.textContent = title || '';
    this.noteBody.textContent = body || '';
    this.noteCard.classList.add('is-visible');

    if (durationMs > 0) {
      this._noteTimer = setTimeout(() => {
        this.hideNoteCard();
      }, durationMs);
    }
  }

  hideNoteCard() {
    if (this._noteTimer) {
      clearTimeout(this._noteTimer);
      this._noteTimer = null;
    }
    this.noteCard.classList.remove('is-visible');
  }

  updateMetrics({ fps, foldedCount, avgWorkMs }) {
    const msStr = typeof avgWorkMs === 'number' ? ` (${avgWorkMs.toFixed(1)}ms)` : '';
    this.metricsEl.textContent = `${Math.round(fps)} fps${msStr} · ${foldedCount} sealed`;
  }

  setVisible(visible) {
    this.root.style.display = visible ? 'flex' : 'none';
  }
}
