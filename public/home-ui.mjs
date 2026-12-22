import { avatarMarkup, escape } from './ui.mjs';
import { BOT_LEVELS, CAREERS } from './model.mjs';

export function renderHome(state, initialRoomCode) {
  return `<section class="home-view">
    <p class="sr-only">西雅图雨夜咖啡馆：窗外城市灯火轻轻闪烁，游轮在海湾航行，咖啡冒着热气。橘猫和黑白长毛猫睡在窗户左下的猫爬架上，浅米色粉鼻 Labradoodle 在地毯上休息，赤柴会起身甩毛，沙发上的棕色约克夏偶尔起身叫几声。</p>
    <div class="scene-menu">
      <div class="scene-overline"><i></i> A LITTLE POKER, A LITTLE PEACE.</div>
      <h1>雨还在下，<br><span>先坐一会儿。</span></h1>
      <p class="scene-description">一杯热咖啡，一局慢慢来的牌。<br>窗外是西雅图的雨夜，窗内有等你的座位。</p>
      ${state.coachEnabled ? '<button class="career-enter coach-enter" data-action="coach-select" data-testid="gto-mode"><b>♧ GTO 教学</b><span>六人桌 ›</span></button>' : ''}
      ${state.careerEnabled ? `<button class="career-enter" data-action="career-select" data-testid="career-mode"><b>✦ 职业娱乐局</b><span>${CAREERS.length} 职业 ›</span></button>` : ''}
      <div class="bot-level" role="radiogroup" aria-label="普通桌 AI 难度">
        <b>普通桌 AI</b>
        ${Object.entries(BOT_LEVELS).map(([key, label]) => `<label>
          <input type="radio" name="bot-level" value="${key}" ${state.botLevel === key ? 'checked' : ''}>
          <span>${label}</span></label>`).join('')}
      </div>
      <button class="button cafe-enter" data-action="practice" data-testid="practice"><span>♠</span><span>单人练习，先玩一手</span><span>→</span></button>
      <div class="scene-secondary-actions">
        <button data-action="create" data-testid="create-room">创建好友房 <span>↗</span></button><i></i>
        <button data-action="toggle-join" data-testid="open-join" aria-expanded="${state.joinOpen}" aria-controls="cafe-join">输入房间码 <span>⌄</span></button>
      </div>
      <div class="cafe-join" id="cafe-join" ${state.joinOpen ? '' : 'hidden'}>
        <label for="room-code">朋友已经在等你？输入 6 位房间码。</label>
        <form id="join-form" class="join-form">
          <input id="room-code" name="room" placeholder="6 位房间码" maxlength="6" autocomplete="off" spellcheck="false" value="${escape(initialRoomCode)}">
          <button class="button compact" type="submit" data-testid="join-room">加入 <span>→</span></button>
        </form>
      </div>
      <button class="scene-player" data-action="edit-avatar" aria-label="修改角色外观">
        ${avatarMarkup(state.profile.avatar, 'scene-player-avatar')}
        <span class="scene-player-copy"><span>今晚的我<strong>${escape(state.profile.name)}</strong></span><span>换个喜欢的造型，再入座。</span></span><span class="scene-player-arrow">↗</span>
      </button>
      <div class="scene-fineprint"><span>2–10 人同桌 · 虚拟筹码</span><button class="text-button" data-action="help">第一次来？玩法小抄 ↗</button></div>
    </div>
    <div class="scene-footer">
      <div class="scene-location"><span class="scene-number">01</span><div><strong>雨夜咖啡馆</strong><span>SEATTLE · AFTER MIDNIGHT</span></div></div>
      <div class="scene-controls">
        <button class="scene-control" data-action="toggle-scene-motion" data-testid="scene-motion" aria-pressed="true"><i data-motion-icon>Ⅱ</i><span data-motion-label>暂停动效</span></button>
        <button class="scene-control" data-action="scene-view" data-testid="scene-view"><i>⛶</i><span>${state.sceneOnly ? '返回菜单' : '沉浸欣赏'}</span>${state.sceneOnly ? '<kbd>ESC</kbd>' : ''}</button>
      </div>
    </div>
  </section>`;
}
