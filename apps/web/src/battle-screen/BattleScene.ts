import type { BattleEvent, BattleInput, BattleState, SideId, StatusKind } from "@atlas/battle";
import Phaser from "phaser";
import { animationFrames, type CreatureArt, creatureArt, type SpriteAnimation, spriteAnimations } from "./art";
import {
  applyEvent,
  type BattleView,
  type Cue,
  cueDuration,
  screenSize,
  slotPosition,
  type UnitView,
  viewFromInput,
  viewFromState,
} from "./view";

export interface BattleSceneHooks {
  /** Everything handed to the scene so far has been shown. */
  onIdle: () => void;
  /** The player clicked a stack (only stacks marked as targets react). */
  onTarget: (unitId: string) => void;
  abilityName: (abilityId: string) => string;
}

export const statusLabels: Record<StatusKind, string> = {
  poison: "отрута",
  burn: "горіння",
  stun: "оглушення",
  shield: "щит",
  rage: "лють",
  armor: "броня",
  turret: "турель",
  inspire: "натхнення",
};

const sideColors: Record<SideId, { card: number; edge: number }> = {
  a: { card: 0x2f4a3a, edge: 0x7fb08a },
  b: { card: 0x4a2f33, edge: 0xc07a7a },
};
const card = { width: 150, height: 126 } as const;
const font = "system-ui, -apple-system, 'Segoe UI', sans-serif";

/** One stack on screen: a card with the creature, its name, count, HP bar and statuses. */
interface StackSprite {
  root: Phaser.GameObjects.Container;
  figure: Phaser.GameObjects.Image | Phaser.GameObjects.Sprite;
  atlas?: string;
  count: Phaser.GameObjects.Text;
  hpBar: Phaser.GameObjects.Rectangle;
  statuses: Phaser.GameObjects.Text;
  flash: Phaser.GameObjects.Rectangle;
  ring: Phaser.GameObjects.Graphics;
  home: { x: number; y: number };
}

/**
 * The battle screen. It knows nothing about rules: it is handed engine events, plays them one by
 * one (attack, damage, statuses, death…) and then settles on the engine's real state.
 */
export class BattleScene extends Phaser.Scene {
  private view: BattleView;
  private readonly art = new Map<string, CreatureArt>();
  private readonly stacks = new Map<string, StackSprite>();
  private queue: BattleEvent[] = [];
  private settleTo: BattleState | null = null;
  private playing = false;
  private ready = false;
  private speed = 1;
  private targets = new Set<string>();
  private active: string | null = null;
  private banner?: Phaser.GameObjects.Text;
  private roundText?: Phaser.GameObjects.Text;

  constructor(
    battle: BattleInput,
    private readonly hooks: BattleSceneHooks,
  ) {
    super("battle");
    this.view = viewFromInput(battle);
  }

  preload() {
    for (const unit of Object.values(this.view.units)) {
      if (this.art.has(unit.creatureId)) continue;
      const art = creatureArt(unit.creatureId);
      this.art.set(unit.creatureId, art);
      if (art.portrait.url && !this.textures.exists(art.portrait.key)) {
        if (art.portrait.svg) this.load.svg(art.portrait.key, art.portrait.url, { width: 128, height: 128 });
        else this.load.image(art.portrait.key, art.portrait.url);
      }
      if (art.atlas) this.load.atlas(art.atlas.key, art.atlas.png, art.atlas.json);
    }
  }

  create() {
    this.drawField();
    for (const unit of Object.values(this.view.units)) this.stacks.set(unit.id, this.drawStack(unit));
    this.ready = true;
    this.highlight(this.active, [...this.targets]);
    this.pump();
  }

  /** Queues engine events to show; once they are shown the screen settles on `state`. */
  play(events: readonly BattleEvent[], state: BattleState) {
    this.queue.push(...events);
    this.settleTo = state;
    if (this.ready && !this.playing) this.pump();
  }

  setSpeed(speed: number) {
    this.speed = Math.max(0.25, speed);
  }

  /** Marks whose turn it is and which stacks the player may click. */
  highlight(active: string | null, targets: readonly string[]) {
    this.targets = new Set(targets);
    this.active = active;
    if (!this.ready) return;
    for (const [id, stack] of this.stacks) {
      stack.ring.clear();
      const color = id === this.active ? 0xf2c14e : this.targets.has(id) ? 0xff6b5b : null;
      if (color === null) continue;
      stack.ring.lineStyle(3, color, 1);
      stack.ring.strokeRoundedRect(-card.width / 2 - 3, -card.height / 2 - 3, card.width + 6, card.height + 6, 12);
    }
  }

  private ms(duration: number) {
    return duration / this.speed;
  }

  private pump() {
    for (;;) {
      const event = this.queue.shift();
      if (!event) {
        this.playing = false;
        if (this.settleTo) this.settle(viewFromState(this.settleTo));
        this.hooks.onIdle();
        return;
      }
      this.playing = true;
      const step = applyEvent(this.view, event);
      this.view = step.view;
      if (!step.cue) continue;
      this.animate(step.cue);
      this.time.delayedCall(this.ms(cueDuration(step.cue)), () => this.pump());
      return;
    }
  }

  private drawField() {
    const { width, height } = screenSize;
    const ground = this.add.graphics();
    ground.fillStyle(0x3a4150, 1);
    ground.fillRoundedRect(20, 70, width / 2 - 40, height - 90, 16);
    ground.fillRoundedRect(width / 2 + 20, 70, width / 2 - 40, height - 90, 16);
    ground.lineStyle(2, 0x5a6275, 1);
    ground.lineBetween(width / 2, 80, width / 2, height - 30);
    const title = { fontFamily: font, fontSize: "20px", color: "#f4efe3", fontStyle: "bold" };
    this.add.text(30, 24, this.view.sideNames.a, title);
    this.add.text(width - 30, 24, this.view.sideNames.b, title).setOrigin(1, 0);
    const heroStyle = { fontFamily: font, fontSize: "13px", color: "#f2c14e" };
    if (this.view.heroes.a) this.add.text(30, 50, `★ герой: ${this.view.heroes.a}`, heroStyle);
    if (this.view.heroes.b) this.add.text(width - 30, 50, `★ герой: ${this.view.heroes.b}`, heroStyle).setOrigin(1, 0);
    this.roundText = this.add
      .text(width / 2, 24, "", { fontFamily: font, fontSize: "16px", color: "#c9bc9c" })
      .setOrigin(0.5, 0);
  }

  private drawStack(unit: UnitView): StackSprite {
    const home = slotPosition(unit.side, unit.row, unit.slot);
    const colors = sideColors[unit.side];
    const back = this.add.graphics();
    back.fillStyle(colors.card, 1);
    back.fillRoundedRect(-card.width / 2, -card.height / 2, card.width, card.height, 10);
    back.lineStyle(2, colors.edge, 1);
    back.strokeRoundedRect(-card.width / 2, -card.height / 2, card.width, card.height, 10);

    const art = this.art.get(unit.creatureId);
    const atlas = art?.atlas && this.textures.exists(art.atlas.key) ? art.atlas.key : undefined;
    if (atlas) this.makeAnimations(atlas);
    const figure = atlas
      ? this.add.sprite(-36, 2, atlas)
      : this.add.image(-38, -4, art && this.textures.exists(art.portrait.key) ? art.portrait.key : "__WHITE");
    figure.setDisplaySize(52, 52);
    if (unit.side === "b") figure.setFlipX(true);
    if (atlas && figure instanceof Phaser.GameObjects.Sprite) this.playAnimation(figure, atlas, "idle", true);

    const name = this.add
      .text(0, -card.height / 2 + 5, unit.temporary ? `${unit.name} (тимч.)` : unit.name, {
        fontFamily: font,
        fontSize: "12px",
        color: "#f4efe3",
        fontStyle: "bold",
        align: "center",
        wordWrap: { width: card.width - 12 },
      })
      .setOrigin(0.5, 0);
    const count = this.add
      .text(32, 2, `×${unit.count}`, { fontFamily: font, fontSize: "24px", color: "#f4efe3", fontStyle: "bold" })
      .setOrigin(0.5);
    const hpBack = this.add.rectangle(0, 38, card.width - 20, 8, 0x1b1e26).setOrigin(0.5);
    const hpBar = this.add.rectangle(-(card.width - 20) / 2, 38, card.width - 20, 8, 0x6fcf6f).setOrigin(0, 0.5);
    const statuses = this.add
      .text(0, 45, "", { fontFamily: font, fontSize: "11px", color: "#f2c14e", align: "center" })
      .setOrigin(0.5, 0);
    const flash = this.add.rectangle(0, 0, card.width, card.height, 0xff3b30).setAlpha(0);
    const ring = this.add.graphics();

    const root = this.add.container(home.x, home.y, [back, figure, name, count, hpBack, hpBar, statuses, flash, ring]);
    root.setSize(card.width, card.height);
    root.setInteractive({ useHandCursor: true });
    root.on("pointerdown", () => {
      if (this.targets.has(unit.id)) this.hooks.onTarget(unit.id);
    });
    const stack: StackSprite = { root, figure, atlas, count, hpBar, statuses, flash, ring, home };
    this.drawStats(stack, unit);
    return stack;
  }

  private makeAnimations(atlas: string) {
    const frames = this.textures.get(atlas).getFrameNames();
    for (const animation of spriteAnimations) {
      const key = `${atlas}:${animation}`;
      const names = animationFrames(frames, animation);
      if (names.length === 0 || this.anims.exists(key)) continue;
      this.anims.create({
        key,
        frames: names.map((frame) => ({ key: atlas, frame })),
        frameRate: 10,
        repeat: animation === "idle" ? -1 : 0,
      });
    }
  }

  /** Plays an atlas animation if the creature has it; returns false so the caller can tween instead. */
  private playAnimation(
    figure: Phaser.GameObjects.Image | Phaser.GameObjects.Sprite,
    atlas: string | undefined,
    animation: SpriteAnimation,
    loop = false,
  ): boolean {
    if (!atlas || !(figure instanceof Phaser.GameObjects.Sprite)) return false;
    const key = `${atlas}:${animation}`;
    if (!this.anims.exists(key)) return false;
    figure.play(key);
    if (!loop && this.anims.exists(`${atlas}:idle`)) figure.chain(`${atlas}:idle`);
    return true;
  }

  private drawStats(stack: StackSprite, unit: UnitView, animate = false) {
    stack.count.setText(unit.count > 0 ? `×${unit.count}` : "✕");
    const share = unit.hpMax > 0 ? Math.max(0, unit.hpLeft / unit.hpMax) : 0;
    const width = (card.width - 20) * share;
    stack.hpBar.setFillStyle(share > 0.5 ? 0x6fcf6f : share > 0.25 ? 0xf2c14e : 0xe5534b);
    if (animate) this.tweens.add({ targets: stack.hpBar, width, duration: this.ms(250) });
    else stack.hpBar.width = width;
    stack.statuses.setText(unit.statuses.map((status) => statusLabels[status]).join(" · "));
    const dead = unit.count === 0;
    stack.root.setAlpha(dead ? 0.35 : 1);
    stack.root.setAngle(dead ? (unit.side === "a" ? -6 : 6) : 0);
    if (dead) stack.figure.setTint(0x777777);
    else stack.figure.clearTint();
  }

  private settle(view: BattleView) {
    this.view = view;
    for (const unit of Object.values(view.units)) {
      const stack = this.stacks.get(unit.id);
      if (stack) this.drawStats(stack, unit);
    }
    this.roundText?.setText(view.winner ? "" : `Раунд ${view.round}`);
    if (view.winner) this.showResult(view.winner);
  }

  private float(unitId: string, text: string, color: string) {
    const stack = this.stacks.get(unitId);
    if (!stack) return;
    const label = this.add
      .text(stack.home.x, stack.home.y - 30, text, {
        fontFamily: font,
        fontSize: "18px",
        color,
        fontStyle: "bold",
        stroke: "#1b1e26",
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(10);
    this.tweens.add({
      targets: label,
      y: label.y - 36,
      alpha: 0,
      duration: this.ms(900),
      ease: "Cubic.easeOut",
      onComplete: () => label.destroy(),
    });
  }

  private hitFlash(stack: StackSprite, color: number) {
    stack.flash.setFillStyle(color).setAlpha(0.55);
    this.tweens.add({ targets: stack.flash, alpha: 0, duration: this.ms(300) });
  }

  private projectile(from: StackSprite, to: StackSprite, color: number, size: number) {
    const shot = this.add.circle(from.home.x, from.home.y, size, color).setDepth(9);
    this.tweens.add({
      targets: shot,
      x: to.home.x,
      y: to.home.y,
      duration: this.ms(260),
      ease: "Quad.easeIn",
      onComplete: () => shot.destroy(),
    });
  }

  private animate(cue: Cue) {
    const stack = "unit" in cue ? this.stacks.get(cue.unit) : undefined;
    const unit = "unit" in cue ? this.view.units[cue.unit] : undefined;
    switch (cue.kind) {
      case "round": {
        this.roundText?.setText(`Раунд ${cue.round}`);
        const label = this.add
          .text(screenSize.width / 2, screenSize.height / 2, `Раунд ${cue.round}`, {
            fontFamily: font,
            fontSize: "40px",
            color: "#f4efe3",
            fontStyle: "bold",
            stroke: "#1b1e26",
            strokeThickness: 6,
          })
          .setOrigin(0.5)
          .setAlpha(0)
          .setDepth(20);
        this.tweens.add({
          targets: label,
          alpha: 1,
          duration: this.ms(250),
          yoyo: true,
          hold: this.ms(100),
          onComplete: () => label.destroy(),
        });
        return;
      }
      case "attack": {
        const target = this.stacks.get(cue.target);
        if (!stack || !target) return;
        const animated = this.playAnimation(stack.figure, stack.atlas, "attack");
        stack.root.setDepth(5);
        if (cue.attack === "melee" || cue.attack === "assassin") {
          const reach = cue.attack === "assassin" ? 0.85 : 0.6;
          this.tweens.add({
            targets: stack.root,
            x: stack.home.x + (target.home.x - stack.home.x) * reach,
            y: stack.home.y + (target.home.y - stack.home.y) * reach,
            duration: this.ms(200),
            ease: "Quad.easeIn",
            yoyo: true,
            onComplete: () => stack.root.setDepth(0),
          });
        } else {
          const style = {
            ranged: { color: 0xf2c14e, size: 6 },
            piercing: { color: 0xe0e6f0, size: 5 },
            "magic-area": { color: 0xb07cff, size: 11 },
          } as const;
          const { color, size } = style[cue.attack];
          this.projectile(stack, target, color, size);
          if (!animated)
            this.tweens.add({
              targets: stack.root,
              scale: 1.06,
              duration: this.ms(120),
              yoyo: true,
              onComplete: () => stack.root.setDepth(0),
            });
        }
        return;
      }
      case "damage": {
        if (!stack || !unit) return;
        this.playAnimation(stack.figure, stack.atlas, "hit");
        this.hitFlash(stack, 0xff3b30);
        this.tweens.add({
          targets: stack.root,
          x: stack.home.x + 6,
          duration: this.ms(50),
          yoyo: true,
          repeat: 2,
          onComplete: () => stack.root.setPosition(stack.home.x, stack.home.y),
        });
        this.float(cue.unit, `−${cue.amount}${cue.killed > 0 ? ` (−${cue.killed})` : ""}`, "#ff8a80");
        this.drawStats(stack, unit, true);
        return;
      }
      case "heal":
        if (!stack || !unit) return;
        this.hitFlash(stack, 0x6fcf6f);
        this.float(cue.unit, `+${cue.amount}`, "#9be89b");
        this.drawStats(stack, unit, true);
        return;
      case "death":
        if (!stack || !unit) return;
        if (!this.playAnimation(stack.figure, stack.atlas, "death")) {
          this.tweens.add({ targets: stack.figure, scaleY: stack.figure.scaleY * 0.6, duration: this.ms(300) });
        }
        this.float(cue.unit, "загинули", "#c9bc9c");
        this.drawStats(stack, unit);
        return;
      case "status":
        if (!stack || !unit) return;
        this.float(cue.unit, cue.on ? statusLabels[cue.status] : `${statusLabels[cue.status]} минає`, "#f2c14e");
        this.drawStats(stack, unit);
        return;
      case "tick":
        this.float(cue.unit, `−${cue.amount} ${statusLabels[cue.status]}`, "#d29bff");
        if (stack) this.hitFlash(stack, 0xb07cff);
        return;
      case "absorb":
        this.float(cue.unit, `щит −${cue.amount}`, "#8fc7ff");
        if (stack) this.hitFlash(stack, 0x4a9eff);
        return;
      case "pass":
        this.float(cue.unit, cue.reason === "stunned" ? "оглушений" : "пропускає хід", "#c9bc9c");
        return;
      case "ability":
        if (!stack) return;
        this.playAnimation(stack.figure, stack.atlas, "ability");
        this.hitFlash(stack, 0xf2c14e);
        this.float(cue.unit, `✦ ${this.hooks.abilityName(cue.ability)}`, "#f2c14e");
        return;
      case "bonus": {
        const pct = (x: number) => `${x > 0 ? "+" : ""}${Math.round(x * 100)}%`;
        const parts = [cue.attack ? `атака ${pct(cue.attack)}` : "", cue.defense ? `захист ${pct(cue.defense)}` : ""];
        const text = parts.filter(Boolean).join(", ");
        if (text) this.float(cue.unit, text, "#8fc7ff");
        return;
      }
      case "hero": {
        const label = this.add
          .text(
            cue.side === "a" ? screenSize.width / 4 : (screenSize.width * 3) / 4,
            90,
            `★ ${cue.hero}: ${this.hooks.abilityName(cue.ability)}`,
            {
              fontFamily: font,
              fontSize: "20px",
              color: "#f2c14e",
              fontStyle: "bold",
              stroke: "#1b1e26",
              strokeThickness: 6,
            },
          )
          .setOrigin(0.5)
          .setAlpha(0)
          .setDepth(20);
        this.tweens.add({
          targets: label,
          alpha: 1,
          y: 80,
          duration: this.ms(300),
          yoyo: true,
          hold: this.ms(300),
          onComplete: () => label.destroy(),
        });
        for (const [id, stack] of this.stacks) {
          if (this.view.units[id]?.side === cue.side) this.hitFlash(stack, 0xf2c14e);
        }
        return;
      }
      case "end":
        this.showResult(cue.winner);
        return;
    }
  }

  private showResult(winner: SideId | "draw") {
    if (this.banner) return;
    this.roundText?.setText("");
    const text = winner === "draw" ? "Нічия" : `Перемога: ${this.view.sideNames[winner]}`;
    this.banner = this.add
      .text(screenSize.width / 2, screenSize.height / 2, text, {
        fontFamily: font,
        fontSize: "38px",
        color: "#f2c14e",
        fontStyle: "bold",
        stroke: "#1b1e26",
        strokeThickness: 8,
      })
      .setOrigin(0.5)
      .setDepth(30)
      .setScale(0.6);
    this.tweens.add({ targets: this.banner, scale: 1, duration: this.ms(400), ease: "Back.easeOut" });
  }
}

/** Starts Phaser in `parent` with the battle scene. Loaded lazily: Phaser is big. */
export function createBattleGame(parent: HTMLElement, input: BattleInput, hooks: BattleSceneHooks) {
  const scene = new BattleScene(input, hooks);
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    width: screenSize.width,
    height: screenSize.height,
    backgroundColor: "#2a2f3a",
    banner: false,
    audio: { noAudio: true },
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_HORIZONTALLY },
    scene,
  });
  return { scene, destroy: () => game.destroy(true) };
}
