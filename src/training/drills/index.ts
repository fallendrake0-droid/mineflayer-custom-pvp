import { Drill } from '../drill';
import { DrillCategory, DrillMetadata, SkillTag } from '../types';
import { AimDrill } from './aim';
import { SpacingDrill } from './spacing';
import { ShieldBreakDrill, ShieldDrill } from './defense';
import { ComboDrill, CritDrill } from './offense';
import { MovementDrill, ReactionDrill } from './movement';
import { HotbarDrill } from './hotbar';
import { CartDrill, ClutchDrill, ProjectileDrill } from './environment';
import { DecisionDrill } from './decision';

export { AimDrill } from './aim';
export { SpacingDrill } from './spacing';
export { ShieldBreakDrill, ShieldDrill } from './defense';
export { ComboDrill, CritDrill } from './offense';
export { MovementDrill, ReactionDrill } from './movement';
export { HotbarDrill } from './hotbar';
export { CartDrill, ClutchDrill, ProjectileDrill } from './environment';
export { DecisionDrill } from './decision';

/** Every built-in drill, in dashboard order. */
export const DRILL_FACTORIES: ReadonlyArray<() => Drill> = Object.freeze([
  () => new AimDrill(),
  () => new ShieldDrill(),
  () => new ShieldBreakDrill(),
  () => new ComboDrill(),
  () => new SpacingDrill(),
  () => new MovementDrill(),
  () => new ProjectileDrill(),
  () => new CartDrill(),
  () => new ReactionDrill(),
  () => new ClutchDrill(),
  () => new HotbarDrill(),
  () => new DecisionDrill(),
  () => new CritDrill(),
]);

const METADATA: readonly DrillMetadata[] = Object.freeze(
  DRILL_FACTORIES.map((factory) => factory().metadata)
);

/** Metadata for all built-in drills (no instances kept, so this can be called freely). */
export function listDrills(): readonly DrillMetadata[] {
  return METADATA;
}

export function findDrillMetadata(id: string): DrillMetadata | undefined {
  return METADATA.find((metadata) => metadata.id === id);
}

/** Create a fresh drill instance by id. */
export function createDrill(id: string): Drill {
  for (const factory of DRILL_FACTORIES) {
    const drill = factory();
    if (drill.metadata.id === id) return drill;
  }
  throw new Error(`Unknown drill "${id}". Known drills: ${METADATA.map((m) => m.id).join(', ')}`);
}

/** Drills grouped by the dashboard section they belong to. */
export function drillsByCategory(): Record<DrillCategory, DrillMetadata[]> {
  const grouped = {
    aim: [],
    spacing: [],
    defense: [],
    offense: [],
    movement: [],
    projectile: [],
    reaction: [],
    environment: [],
    decision: [],
    custom: [],
  } as Record<DrillCategory, DrillMetadata[]>;
  for (const metadata of METADATA) grouped[metadata.category].push(metadata);
  return grouped;
}

/** Skills covered by at least one built-in drill. */
export function coveredSkills(): SkillTag[] {
  const skills = new Set<SkillTag>();
  for (const metadata of METADATA) for (const skill of metadata.focus) skills.add(skill);
  return [...skills];
}
