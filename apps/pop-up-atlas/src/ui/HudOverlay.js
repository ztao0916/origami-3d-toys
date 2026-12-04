export class HudOverlay {
  constructor(containerEl, { onToggleMute, onNewSeed }) {
    this.root = document.createElement('div');
    this.root.className = 'hud-root';

    this.root.innerHTML = `
      <div class="hud-top">
        <div class="hud-brand">
          <div class="hud-title">Pop-up Atlas</div>
          <div class="hud-subtitle">Folded Cardstock World</div>
        </div>
        <div class="hud-controls">
          <button class="hud-btn" type="button" data-action="seed">New Atlas</button>
          <button class="hud-btn" type="button" data-action="mute">Sound: On</button>
        </div>
      </div>
      <div class="hud-bottom">
        <div class="hud-hint">WASD / Arrows or Click ground to wander</div>
        <div class="hud-metrics" data-metrics></div>
      </div>
    `;

    containerEl.appendChild(this.root);

    this.muteBtn = this.root.querySelector('[data-action="mute"]');
    this.seedBtn = this.root.querySelector('[data-action="seed"]');
    this.metricsEl = this.root.querySelector('[data-metrics]');

    this.muteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const muted = onToggleMute?.();
      this.setMuted(Boolean(muted));
    });

    this.seedBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      onNewSeed?.();
    });
  }

  setMuted(muted) {
    this.muteBtn.textContent = muted ? 'Sound: Off' : 'Sound: On';
  }

  updateMetrics({ fps, foldedCount, avgWorkMs }) {
    const msStr = typeof avgWorkMs === 'number' ? ` (${avgWorkMs.toFixed(1)}ms)` : '';
    this.metricsEl.textContent = `${Math.round(fps)} fps${msStr} · ${foldedCount} folds`;
  }

  setVisible(visible) {
    this.root.style.display = visible ? 'flex' : 'none';
  }
}
