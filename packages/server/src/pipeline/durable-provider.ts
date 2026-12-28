import type { PipelineState } from './job-state';
import { defaultConfig } from '../storage/config';
import { costOf } from './cost';
import type { SparkadeConfig } from '@sparkade/shared';
import type { ProviderResult, ProviderTask } from './durable-pass';
import { stageProvider } from '../providers';
import { MetaImageAdapter } from '../providers/meta-image';
import {
  META_SAM_MODEL,
  META_SAM_PRICE_PER_IMAGE_USD,
  MetaSamAdapter,
} from '../providers/meta-sam';
import { mockGeneratedImage } from '../assets/game-art';
import { mockHeadEdit } from '../assets/character-pipelines';
import { editImageWith, parseImageEditModel } from '../providers/image-edit';
import {
  FAL_MUSIC_CLIP_USD,
  FalMusicError,
  generateFalMusic,
  mockMusicWav,
} from '../providers/fal-music';
import { ProviderAuthError } from '../providers/base';
import { isTerrainRole, mockTerrainAnswer } from './platformer2-terrain';
import { mockFighter2Painting } from './fighter2-paint';
import { mockAdventure2Painting } from './adventure2-paint';
import { mockHShooter2Painting } from './hshooter2-paint';
import { mockRacing2Painting } from './racing2-paint';
import { mockShooter2Painting } from './shooter2-paint';

/** One external request, called only inside a durable workflow step. */
export async function executeProviderTask(
  task: ProviderTask,
  config: SparkadeConfig,
  gameId: string,
): Promise<ProviderResult> {
  if (task.kind === 'text') {
    const { provider } = stageProvider(config, task.stage);
    const response = await provider.complete(
      {
        ...task.request,
        image: task.request.image ? Buffer.from(task.request.image, 'base64') : undefined,
      },
      { model: task.model },
    );
    return { kind: 'text', response };
  }
  if (task.kind === 'segment') {
    if (process.env.SPARKADE_PROVIDER === 'mock') return { kind: 'segment', masks: [] };
    const result = await new MetaSamAdapter(config.imageGeneration).segmentImage(
      Buffer.from(task.request.image, 'base64'),
      task.request.concept,
    );
    return { kind: 'segment', masks: [...result.masks] };
  }
  if (task.kind === 'image-edit') {
    const image = task.request.image ? Buffer.from(task.request.image, 'base64') : undefined;
    const { width, height, prompt } = task.request;
    if (process.env.SPARKADE_PROVIDER === 'mock') {
      const painting =
        (await mockShooter2Painting(task.request.role, image)) ??
        (await mockHShooter2Painting(task.request.role, image)) ??
        (await mockFighter2Painting(task.request.role, image)) ??
        (await mockRacing2Painting(task.request.role, image)) ??
        (await mockAdventure2Painting(task.request.role, image));
      if (painting) return { kind: 'image-edit', image: painting.toString('base64'), costUsd: 0 };
      if (!image) throw new Error(`The mock painter has no picture for ${task.request.role}`);
      // A portrait repainted from the player's own (own-portraits.ts).
      if (task.request.role.startsWith('portrait'))
        return { kind: 'image-edit', image: image.toString('base64'), costUsd: 0 };
    }
    // A level's terrain: the mock paints the block picture's own shapes.
    if (process.env.SPARKADE_PROVIDER === 'mock' && isTerrainRole(task.request.role))
      return {
        kind: 'image-edit',
        image: (await mockTerrainAnswer(image!)).toString('base64'),
        costUsd: 0,
      };
    // The mock answer is the hero step's own: every head ball painted in.
    if (process.env.SPARKADE_PROVIDER === 'mock')
      return {
        kind: 'image-edit',
        image: (
          await mockHeadEdit({
            label: task.request.role,
            image: image!,
            prompt,
            width,
            height,
            board: 0,
            attempt: 0,
          })
        ).toString('base64'),
        costUsd: 0,
      };
    const request = {
      prompt,
      ...(image ? { image } : {}),
      width,
      height,
      ...(task.request.imageSize ? { imageSize: task.request.imageSize } : {}),
      ...(task.request.references?.length
        ? {
            references: task.request.references.map((picture) => Buffer.from(picture, 'base64')),
          }
        : {}),
    };
    // Well inside the time a cloud host gives one step, so that a call that
    // hangs is given up here and asked for again by the host.
    const answer = await editImageWith(parseImageEditModel(task.request.model), request, {
      timeoutMs: 120_000,
    });
    return { kind: 'image-edit', image: answer.png.toString('base64'), costUsd: answer.costUsd };
  }
  if (task.kind === 'music') {
    const { prompt, seconds, model } = task.request;
    if (process.env.SPARKADE_PROVIDER === 'mock')
      return { kind: 'music', audio: mockMusicWav(prompt, seconds).toString('base64'), costUsd: 0 };
    const audio = await generateFalMusic({ prompt, seconds, model }).catch((error: unknown) => {
      // A refused key is the same at every retry: an auth error ends the step.
      if (error instanceof FalMusicError && error.auth) throw new ProviderAuthError(error.message);
      throw error;
    });
    return { kind: 'music', audio: audio.toString('base64'), costUsd: FAL_MUSIC_CLIP_USD };
  }
  if (process.env.SPARKADE_PROVIDER === 'mock')
    return {
      kind: 'image',
      image: (await mockGeneratedImage(task.request.prompt)).toString('base64'),
      imageCount: 1,
    };
  const adapter = new MetaImageAdapter(config.imageGeneration);
  const request = {
    prompt: task.request.prompt,
    size: task.request.size,
    outputFormat: 'png' as const,
    user: gameId,
  };
  const result = task.request.reference
    ? await adapter.edit({
        ...request,
        image: Buffer.from(task.request.reference, 'base64'),
        imageMimeType: 'image/png',
      })
    : await adapter.generate(request);
  return { kind: 'image', image: result.image.toString('base64'), imageCount: result.imageCount };
}

export function providerUsageEvent(
  task: ProviderTask,
  result: ProviderResult,
  state: PipelineState,
  attempt: number,
) {
  const config = state.config ?? defaultConfig();
  // The platformer2 hero's edits by a named image model, and the music clips:
  // the stage and provider names the local runner writes for the same calls.
  if (task.kind === 'image-edit' || task.kind === 'music') {
    const edit = task.kind === 'image-edit' ? parseImageEditModel(task.request.model) : null;
    return {
      requestId: `${attempt}:${task.id}`,
      jobId: state.job!.id,
      gameId: state.job!.gameId,
      stage: `${edit ? 'image' : 'music-track'}:${task.request.role}`,
      model: edit ? edit.model : task.request.model,
      provider:
        process.env.SPARKADE_PROVIDER === 'mock' ? 'mock' : edit ? `${edit.provider}-image` : 'fal',
      inputTokens: 0,
      outputTokens: 0,
      cachedTokens: 0,
      costUsd:
        result.kind === 'error' || process.env.SPARKADE_PROVIDER === 'mock'
          ? 0
          : result.kind === 'image-edit' || result.kind === 'music'
            ? result.costUsd
            : null,
      failed: result.kind === 'error',
      repair: false,
      at: new Date().toISOString(),
    };
  }
  const model =
    result.kind === 'text'
      ? (result.response.model ?? (task.kind === 'text' ? task.model : ''))
      : task.kind === 'segment'
        ? META_SAM_MODEL
        : config.imageGeneration.model;
  const usage = result.kind === 'text' ? result.response.usage : { input: 0, output: 0 };
  return {
    requestId: `${attempt}:${task.id}`,
    jobId: state.job!.id,
    gameId: state.job!.gameId,
    stage:
      task.kind === 'text'
        ? task.stage
        : task.kind === 'segment'
          ? `segment:${task.request.role}`
          : `image:${task.request.role}`,
    model,
    provider:
      task.kind === 'text'
        ? config.stages[task.stage].provider
        : task.kind === 'segment'
          ? 'meta-sam'
          : 'meta-image',
    inputTokens: usage.input,
    outputTokens: usage.output,
    cachedTokens: usage.cachedInput ?? 0,
    costUsd:
      result.kind === 'error' || process.env.SPARKADE_PROVIDER === 'mock'
        ? 0
        : result.kind === 'text'
          ? costOf(model, usage, state.pricing)
          : result.kind === 'segment'
            ? META_SAM_PRICE_PER_IMAGE_USD
            : result.kind !== 'image' || state.imagePricing?.perImageUsd == null
              ? null
              : result.imageCount * state.imagePricing.perImageUsd,
    failed: result.kind === 'error',
    repair: task.kind === 'text' && task.stage === 'repair',
    at: new Date().toISOString(),
  };
}
