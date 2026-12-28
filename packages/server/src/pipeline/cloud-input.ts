import {
  ARCHETYPE_IDS,
  PLAYABLE_ARCHETYPE_ID,
  PLAYABLE_ARCHETYPES_LIMIT,
  type CloudGenerationInput,
} from '@sparkade/shared';

/** A kiosk's `playableArchetypes` or `opensEarly`: a short list of distinct, well-formed ids.
 * The ids themselves are not checked against this build's types, so a newer
 * kiosk naming one this cloud does not know is still accepted. */
export function isPlayableArchetypeList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= PLAYABLE_ARCHETYPES_LIMIT &&
    value.every((id) => typeof id === 'string' && PLAYABLE_ARCHETYPE_ID.test(id)) &&
    new Set(value).size === value.length
  );
}

export function validateCloudInput(value: unknown): CloudGenerationInput {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid creation inputs');
  const v = value as Record<string, unknown>;
  if (
    typeof v.promptText !== 'string' ||
    !v.promptText.trim() ||
    v.promptText.length > 1200 ||
    typeof v.idempotencyKey !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(v.idempotencyKey) ||
    !['voice', 'preset', 'surprise', 'typed'].includes(String(v.sourceKind)) ||
    (v.requestedArchetype !== undefined &&
      !(ARCHETYPE_IDS as readonly unknown[]).includes(v.requestedArchetype)) ||
    (v.presetId !== undefined && (typeof v.presetId !== 'string' || v.presetId.length > 100)) ||
    (v.playableArchetypes !== undefined && !isPlayableArchetypeList(v.playableArchetypes)) ||
    (v.opensEarly !== undefined && !isPlayableArchetypeList(v.opensEarly))
  )
    throw new Error('Invalid creation inputs');
  if (v.creationBrief !== undefined) {
    const b = v.creationBrief as Record<string, unknown>;
    if (
      !b ||
      typeof b !== 'object' ||
      b.version !== 1 ||
      (b.heroName !== undefined && (typeof b.heroName !== 'string' || b.heroName.length > 48)) ||
      (b.details !== undefined && (typeof b.details !== 'string' || b.details.length > 1200)) ||
      (b.archetype !== undefined && b.archetype !== v.requestedArchetype)
    )
      throw new Error('Invalid creation brief');
  }
  return {
    promptText: v.promptText,
    idempotencyKey: v.idempotencyKey,
    sourceKind: v.sourceKind as CloudGenerationInput['sourceKind'],
    ...(v.requestedArchetype
      ? { requestedArchetype: v.requestedArchetype as CloudGenerationInput['requestedArchetype'] }
      : {}),
    ...(v.presetId ? { presetId: v.presetId as string } : {}),
    ...(v.creationBrief
      ? { creationBrief: v.creationBrief as CloudGenerationInput['creationBrief'] }
      : {}),
    // Kept as sent. The cloud host reads it to decide whether a Platformer
    // job may be made as a platformer2 game (apps/site/lib/kiosk-platformer2.ts).
    ...(v.playableArchetypes ? { playableArchetypes: v.playableArchetypes as string[] } : {}),
    ...(v.opensEarly ? { opensEarly: v.opensEarly as string[] } : {}),
  };
}
