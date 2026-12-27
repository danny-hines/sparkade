// What can be done with a game of the library, besides playing it.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { ARCHETYPE_IDS, DELETE_HOLD_MS, type GameListItem, type ScoreRow } from '@sparkade/shared';
import { api, type GameDetail } from '../api';
import { HoldRing, Modal, usd } from '../components';
import { Btn } from '../icons';
import { shellInput } from '../shell-input';
import { Key } from './making-words';
import { gameKind } from './types';

export type ActionKey =
  'play' | 'progress' | 'retry' | 'scores' | 'publishing' | 'share' | 'publish' | 'delete';

export interface Action {
  key: ActionKey;
  label: string;
  danger?: boolean;
}

/** The first one is what A does in the row. */
export function actionsFor(game: GameListItem | null, publishingLocally = false): Action[] {
  if (!game) return [];
  const actions: Action[] = [];
  if (game.status === 'ready')
    actions.push({ key: 'play', label: 'PLAY' }, { key: 'scores', label: 'HIGH SCORES' });
  if (game.status === 'generating' || game.status === 'queued')
    actions.push({ key: 'progress', label: 'WATCH IT BEING MADE' });
  if (game.status === 'failed') actions.push({ key: 'retry', label: 'TRY AGAIN' });
  // V2 games play only on this cabinet (the cloud cannot run them).
  if (
    game.status === 'ready' &&
    !game.golden &&
    (ARCHETYPE_IDS as readonly string[]).includes(game.archetype)
  ) {
    const status = game.publication?.status;
    if (publishingLocally || status === 'publishing')
      actions.push({ key: 'publishing', label: 'PUTTING IT ONLINE...' });
    else if (status === 'published') actions.push({ key: 'share', label: 'SHARE' });
    else
      actions.push({
        key: 'publish',
        label: status === 'failed' ? 'TRY ONLINE AGAIN' : 'PUT IT ONLINE',
      });
  }
  if (!game.golden) actions.push({ key: 'delete', label: 'DELETE', danger: true });
  return actions;
}

const STATUS: Record<GameListItem['status'], string> = {
  ready: '',
  queued: 'WAITING ITS TURN',
  generating: 'BEING MADE',
  failed: 'DID NOT WORK OUT',
  'needs-migration': 'FROM AN OLDER SPARKADE',
};

export const statusWords = (game: GameListItem): string => STATUS[game.status];

/** Why a game was not made, for the player. */
export function failureWords(game: GameListItem): string {
  if (game.status !== 'failed') return '';
  if (game.failure?.code === 'image-content-policy')
    return 'The image provider declined an image request under its content policy. It did not give a specific reason.';
  return game.failure?.message ?? 'Generation failed.';
}

export function GamePanel(props: {
  game: GameListItem;
  actions: Action[];
  publishFailed: boolean;
  onAction: (key: ActionKey) => void;
  onClose: () => void;
}): ComponentChildren {
  const { game, actions } = props;
  const [cursor, setCursor] = useState(0);
  const [detail, setDetail] = useState<GameDetail | null>(null);
  const [scores, setScores] = useState<ScoreRow[] | null>(null);
  const latest = useRef({ ...props, cursor });
  latest.current = { ...props, cursor: Math.min(cursor, actions.length - 1) };

  useEffect(() => {
    let live = true;
    void api.getGame(game.id).then(
      (found) => live && setDetail(found),
      () => {},
    );
    void api.getScores(game.id).then(
      (rows) => live && setScores(rows.slice(0, 5)),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [game.id, game.status]);

  useEffect(() => {
    shellInput.swallow();
    return shellInput.pushHandler(
      (button) => {
        const now = latest.current;
        if (button === 'UP' || button === 'DOWN') {
          const count = now.actions.length;
          setCursor((now.cursor + (button === 'UP' ? count - 1 : 1)) % count);
          shellInput.blip('move');
        } else if (button === 'A') {
          const action = now.actions[now.cursor];
          if (action) now.onAction(action.key);
        } else if (button === 'B' || button === 'X') {
          shellInput.blip('back');
          now.onClose();
        }
      },
      { modal: true },
    );
  }, []);

  const failure = failureWords(game);
  const attempts = detail?.job?.attempt ?? 1;
  return (
    <div class="menu-more-back">
      <div class="menu-more" role="dialog" aria-modal="true" aria-label={game.title}>
        <h2>{game.title}</h2>
        <p class="menu-more-kind">
          {[gameKind(game)?.sign, game.golden ? 'BUILT IN' : statusWords(game)]
            .filter(Boolean)
            .join('  ')}
        </p>
        <div class="menu-more-actions">
          {actions.map((action, i) => (
            <div
              key={action.key}
              role="button"
              class={`menu-action ${i === latest.current.cursor ? 'focused' : ''} ${
                action.danger ? 'danger' : ''
              }`}
              onPointerUp={() => {
                setCursor(i);
                props.onAction(action.key);
              }}
            >
              {action.label}
            </div>
          ))}
        </div>
        <div class="menu-more-story">
          {failure ? <p class="bad">{failure}</p> : null}
          {game.idea ? (
            <p>
              <b>IDEA</b> {game.idea}
            </p>
          ) : null}
          {detail?.spec ? <p class="story">{detail.spec.story.intro.join(' ')}</p> : null}
          {props.publishFailed ? <p class="bad">It could not be put online.</p> : null}
        </div>
        {game.status === 'ready' ? (
          <table class="menu-more-scores" aria-label="Best scores">
            <tbody>
              {scores?.length === 0 ? (
                <tr>
                  <td>NO SCORES YET. BE THE FIRST!</td>
                </tr>
              ) : (
                scores?.map((row, i) => (
                  <tr key={i}>
                    <td>{i + 1}</td>
                    <td class="initials">{row.initials}</td>
                    <td>{row.score.toLocaleString('en-US')}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        ) : null}
        <div class="menu-more-foot">
          <Key k="A">CHOOSE</Key>
          <Key k="B">BACK</Key>
          <span>
            {game.golden || game.costUsd === null
              ? ''
              : `COST ${usd(game.costUsd)}${attempts > 1 ? `, ${attempts} TRIES` : ''}`}
          </span>
        </div>
      </div>
    </div>
  );
}

/** Cancel focused by default; deleting = focus Delete then HOLD A for 3s. */
export function DeleteModal(props: {
  title: string;
  published: boolean;
  onCancel: () => void;
  onConfirmed: () => void;
}): ComponentChildren {
  const [cursor, setCursor] = useState(0);
  const [holdT, setHoldT] = useState(0);
  const cursorRef = useRef(cursor);
  cursorRef.current = cursor;
  const fired = useRef(false);
  const callbacksRef = useRef(props);
  callbacksRef.current = props;

  useEffect(
    () =>
      shellInput.pushHandler(
        (btn) => {
          if (btn === 'LEFT' || btn === 'RIGHT') {
            setCursor((c) => 1 - c);
            shellInput.blip('move');
          } else if (btn === 'B') {
            shellInput.blip('back');
            callbacksRef.current.onCancel();
          } else if (btn === 'A' && cursorRef.current === 0) {
            shellInput.blip('back');
            callbacksRef.current.onCancel();
          }
        },
        { modal: true },
      ),
    [],
  );

  useEffect(() => {
    const t = setInterval(() => {
      const held = shellInput.broker.state().A.held;
      if (cursorRef.current === 1 && held) {
        setHoldT((v) => {
          const next = v + 50;
          if (next >= DELETE_HOLD_MS && !fired.current) {
            fired.current = true;
            // A is still physically held as the modal closes — swallow it so the
            // continuing hold can't seed the 5s remap trigger once this modal's
            // input suppression lifts (release + re-press starts a fresh hold).
            shellInput.swallow();
            callbacksRef.current.onConfirmed();
          }
          return next;
        });
      } else {
        setHoldT(0);
      }
    }, 50);
    return () => clearInterval(t);
  }, []);

  return (
    <Modal>
      <h3>Delete “{props.title}”?</h3>
      <p>This removes the game, its artwork, its likeness sprites and its entire leaderboard.</p>
      {props.published ? <p>The published copy will stay online.</p> : null}
      <p style="font-size:17px">This cannot be undone.</p>
      <div class="choices">
        <div class={`focusable ${cursor === 0 ? 'focused' : ''}`}>Cancel</div>
        <div class={`focusable danger ${cursor === 1 ? 'focused' : ''}`}>Delete</div>
      </div>
      {cursor === 1 ? (
        <>
          <HoldRing t={holdT / DELETE_HOLD_MS} />
          <p style="font-size:16px;margin-top:8px">
            Hold <Btn>A</Btn> to delete · release to cancel
          </p>
        </>
      ) : (
        <p style="font-size:16px;margin-top:16px;color:var(--text-dim)">
          <Btn>B</Btn> Cancel
        </p>
      )}
    </Modal>
  );
}
