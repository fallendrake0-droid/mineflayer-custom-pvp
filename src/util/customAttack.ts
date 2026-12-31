import { Bot } from "mineflayer";
import { Entity } from "prismarine-entity";

/**
 * Attack an entity.
 *
 * Delegates to mineflayer's own `bot.attack`, which already knows the version-specific
 * packet order (1.8 requires the arm swing *before* `use_entity`, 1.9+ requires the
 * opposite) and writes the modern hand field. The previous implementation always sent
 * `use_entity` first, which made attacks silently fail on 1.8 servers, and it duplicated
 * logic that mineflayer maintains.
 *
 * A packet-level fallback is kept for very old mineflayer builds without `bot.attack`.
 */
export function attack(bot: Bot, target: Entity, swing = true): void {
    const withAttack = bot as Bot & { attack?: (entity: Entity, swing?: boolean) => void };
    if (typeof withAttack.attack === "function") {
        withAttack.attack(target, swing);
        return;
    }
    // Fallback: vanilla sends the attack interaction first, then the swing packet.
    useEntity(bot, target, 1);
    if (swing) swingArm(bot);
}

function useEntity(bot: Bot, target: Entity, leftClick: 0 | 1, x?: number, y?: number, z?: number): void {
    const sneaking = bot.getControlState?.("sneak") ?? false;
    if (x !== undefined && y !== undefined && z !== undefined) {
        bot._client.write("use_entity", { target: target.id, mouse: leftClick, x, y, z, hand: 0, sneaking } as never);
    } else {
        bot._client.write("use_entity", { target: target.id, mouse: leftClick, hand: 0, sneaking } as never);
    }
}

function swingArm(bot: Bot, arm: "right" | "left" = "right", showHand = true): void {
    const hand = arm === "right" ? 0 : 1;
    const packet: Record<string, unknown> = {};
    if (showHand) packet.hand = hand;
    bot._client.write("arm_animation", packet as never);
}
