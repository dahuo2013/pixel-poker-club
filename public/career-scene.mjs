import { DURATION } from './actor-art.mjs';
import { paintCareerFrame, paintPortrait } from './career-art.mjs';
import { paintRegularFrame } from './characters.mjs';
import { paintCustomFrame } from './pixel.mjs';
import { handOutcome } from './client-state.mjs';

function previewFrame(canvas, role, mode, elapsed, paused) {
  const duration = DURATION[mode];
  const age = duration ? elapsed % (duration + 650) : 0;
  const pose = duration && (paused || age < duration) ? mode : 'idle';
  if ((paused || pose === 'idle') && canvas.dataset.pose === pose) return;
  canvas.dataset.pose = pose;
  paintCareerFrame(canvas, role, pose, pose === 'idle' ? 1 : paused ? 0.38 : age / duration);
}

// Rebind the new DOM on each snapshot. Live effects age from the original transition, not the redraw.
export function bindActorScene(root, state, start) {
  for (const canvas of root.querySelectorAll('canvas[data-portrait]')) {
    paintPortrait(canvas, canvas.dataset.portrait);
  }
  const demo = root.querySelector('[data-testid="career-preview"]');
  const actors = [...root.querySelectorAll('canvas[data-actor]')].map(canvas => {
    const player = state.table.players.find(p => p.id === canvas.dataset.actor);
    const seat = canvas.closest('.room-figure')?.dataset.seat;
    const arms = seat && root.querySelector(`.resting-arms[data-seat="${seat}"]`);
    const outcome = handOutcome(state.table, player);
    const cast = canvas.dataset.career && state.casts.get(player.id);
    const mode = outcome || cast?.mode || 'idle';
    const at = outcome ? state.resultAt : cast?.at;
    return { canvas, arms, avatar: player.avatar, cut: canvas.closest('.cast-cut'), mode, at, resting: outcome || 'idle' };
  });
  if (!demo && !actors.length) return null;
  return (time, paused) => {
    if (demo) previewFrame(demo, state.careerPick, state.careerDemo, (time - start) * 1000, paused);
    const now = Date.now();
    for (const actor of actors) {
      const { canvas, arms, avatar, cut, mode, at, resting } = actor;
      const t = paused || at == null ? 1 : Math.max(0, Math.min(1, (now - at) / DURATION[mode]));
      if (t === 1 && actor.settled) continue;
      actor.settled = t === 1;
      const pose = t === 1 ? resting : mode;
      if (cut) {
        if (cut.hidden !== actor.settled) cut.hidden = actor.settled;
        if (cut.hidden) continue;
        cut.style.setProperty('--reveal', Math.min(1, t * 9, (1 - t) * 6));
      }
      if (canvas.dataset.pose !== pose) canvas.dataset.pose = pose;
      if (canvas.dataset.career) paintCareerFrame(canvas, canvas.dataset.career, pose, t, arms);
      else if (canvas.dataset.guest === 'custom') paintCustomFrame(canvas, avatar, pose, t, arms);
      else paintRegularFrame(canvas, avatar.character, pose, t, arms);
    }
  };
}
