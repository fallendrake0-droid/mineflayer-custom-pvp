import type { Bot } from "mineflayer";
import type { Item } from "prismarine-item";
import { WEAPON_STATS, attackCooldownTicks, damageMultiplier, getWeaponStats } from "../combat/weaponStats";

/**
 * Attack speed per item, derived from the verified weapon table in `combat/weaponStats`.
 *
 * The previous hard-coded table disagreed with vanilla on the important cases
 * (swords 1.7 instead of 1.6, golden axe 1.1 instead of 1.0, stone hoe 2.0 while wooden
 * hoes were 1.1, ...), which made the bot attack before its cooldown had recovered and
 * therefore lose damage on every hit.
 */
export const attackSpeeds: Record<string, number> = (() => {
  const speeds: Record<string, number> = { other: 4.0 };
  for (const [name, stats] of Object.entries(WEAPON_STATS)) {
    if (stats.damage > 0) speeds[name] = stats.attackSpeed;
  }
  return speeds;
})();

/** Attack speed for an item name (falls back to the unarmed speed of 4.0). */
export function getAttackSpeed(weaponName?: string | null): number {
  return getWeaponStats(weaponName).attackSpeed;
}

export class Cooldown {
    weaponName: string;
    x: number;
    min: number;
    max: number;
    constructor(weaponName: string, x: number, min: number, max: number) {
        this.weaponName = weaponName;
        this.x = x;
        this.min = min;
        this.max = max;
    }

    getAttackSpeed(weaponName: string) {
        return getAttackSpeed(weaponName);
    }

    clamp(x: number, min: number, max: number) {
        if (x < min) return min;
        if (x > max) return max;
        return x;
    }

    /** Ticks needed for a full-charge hit with this weapon. */
    getCooldown(weaponName: string) {
        return attackCooldownTicks(this.getAttackSpeed(weaponName));
    }

    /**
     * Damage multiplier at `ticks` since the last attack.
     * Vanilla: 0.2 + 0.8 * ((ticks + 0.5) / T)^2, clamped to [0.2, 1].
     */
    getDamageMultiplier(weaponName: string, ticks: number = this.getCooldown(weaponName)) {
        return damageMultiplier(ticks, this.getAttackSpeed(weaponName));
    }
}

export abstract class MaxDamageOffset {
    minDmg: number;
    maxDmg: number;
    bot: Bot;
    constructor(bot: Bot, min = 0, max = 0) {
        this.bot = bot;
        this.minDmg = min;
        this.maxDmg = max;
    }

    abstract getTicks(item: Item): number;
}

/**
 * 1.9+ attack cooldown: wait for the weapon's full-charge window, plus an optional random
 * offset (0 by default) used by some servers/clients to desynchronise clicks.
 */
export class NewPVPTicks extends MaxDamageOffset {
    override getTicks(item: Item) {
        const cooldown = attackCooldownTicks(getAttackSpeed(item?.name));
        const offset =
            this.maxDmg > this.minDmg ? Math.floor(Math.random() * (this.maxDmg - this.minDmg) + this.minDmg) : 0;
        return Math.max(1, cooldown + offset);
    }
}

/**
 * 1.8 combat (no attack cooldown): click at a target CPS.
 * Returns the number of ticks to wait before the next click.
 */
export class OldPVPTicks extends MaxDamageOffset {
    private lastAttackTime: number = 0;

    public constructor(bot: Bot, public cps: number) {
        super(bot, 0, 0); // Min/max damage offset doesn't apply in 1.8 PVP
        this.cps = Math.min(30, Math.max(1, cps || 15));
    }

    override getTicks(_item: Item): number {
        const ticksBetweenAttacks = Math.max(1, 20 / this.cps);
        const currentTime = this.bot.time?.age ?? 0;
        const timeSinceLastAttack = currentTime - this.lastAttackTime;

        if (timeSinceLastAttack >= 1 && Math.random() < this.cps / 20) {
            this.lastAttackTime = currentTime;
            return 0; // attack immediately
        }

        const variance = Math.random() * 0.2 - 0.1; // ±10%
        const nextTickDelay = Math.max(1, Math.floor(ticksBetweenAttacks * (1 + variance)));
        return Math.max(1, nextTickDelay - timeSinceLastAttack);
    }
}
