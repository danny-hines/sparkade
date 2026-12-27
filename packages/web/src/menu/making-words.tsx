// What the machine says while a game is made, and what it was told. The
// player's own words fly through the air in scene.ts.
import { useEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { quoted, wrapWords } from './lines';
import { ROWS, START_ROW, type Draft, type MakingState, type Step } from './making';
import { kindOf } from './types';

export function Key(props: { k: string; children: ComponentChildren }): ComponentChildren {
  return (
    <span class="menu-key">
      <b>{props.k}</b> {props.children}
    </span>
  );
}

/** What A does, large, beside the button. */
export function Prompt(props: {
  k?: string;
  press?: string;
  children: ComponentChildren;
  other?: string;
  late?: boolean;
}): ComponentChildren {
  return (
    <div class={`menu-prompt ${props.late ? 'late' : ''}`}>
      <div class="menu-press">
        {props.press ?? 'PRESS'} {props.k === '' ? null : <b>{props.k ?? 'A'}</b>}
      </div>
      <div class="menu-press-to">{props.children}</div>
      {props.other ? <Key k="X">{props.other}</Key> : null}
    </div>
  );
}

const LIKE = ['A GEOLOGIST IN A VOLCANO', 'A WEIRD FEVER DREAM', 'CLOCKWORK SEABIRDS'];

function Like(): ComponentChildren {
  const [at, setAt] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setAt((now) => (now + 1) % LIKE.length), 2600);
    return () => clearInterval(timer);
  }, []);
  return (
    <p class="menu-like">
      <b>LIKE</b> {LIKE[at]}
    </p>
  );
}

/** What the machine was told before. */
function Now({ words }: { words: string }): ComponentChildren {
  return (
    <p class="menu-like">
      <b>NOW</b> {wrapWords(quoted(words), 24, 1)[0]}
    </p>
  );
}

interface Sorry {
  head: string;
  say: string;
  a: string;
  x: string;
}
/** Going on without a word: with what was said before, if anything was. */
function without({ field, draft }: MakingState): string {
  if (field === 'name') return draft.heroName ? 'KEEP THE NAME' : 'NO NAME';
  return draft.idea ? 'KEEP MY IDEA' : 'SURPRISE ME';
}

const noPhoto = ({ draft }: MakingState): string => (draft.photo ? 'KEEP MY PHOTO' : 'NO PHOTO');

function sorry(state: MakingState): Sorry {
  const name = state.field === 'name';
  const kept = name ? state.draft.heroName : state.draft.idea;
  const x = without(state);
  switch (state.trouble!) {
    case 'mic':
      return {
        head: "I CAN'T HEAR YOU",
        say: kept
          ? "THE MICROPHONE ISN'T ANSWERING. WE STILL KNOW WHAT YOU SAID BEFORE."
          : `THE MICROPHONE ISN'T ANSWERING. WE CAN ${
              name ? 'NAME THE HERO' : 'DREAM UP THE WHOLE GAME'
            } FOR YOU.`,
        a: name || kept ? 'TO GO ON' : 'TO SURPRISE ME',
        x: 'TRY AGAIN',
      };
    case 'quiet':
      return {
        head: "DIDN'T CATCH THAT",
        say: 'COME A LITTLE CLOSER AND SAY IT AGAIN.',
        a: 'TO TRY AGAIN',
        x,
      };
    case 'lost':
      return {
        head: 'LOST THAT ONE',
        say: "YOUR WORDS DIDN'T GET THROUGH. SAY THEM ONCE MORE?",
        a: 'TO TRY AGAIN',
        x,
      };
    case 'camera':
      return {
        head: 'NO CAMERA HERE',
        say: "THAT'S FINE. WE'LL DRAW A HERO TO FIT YOUR IDEA.",
        a: 'TO GO ON',
        x: 'TRY AGAIN',
      };
  }
}

/** Where the player is on the way. */
const STAGES = ['IDEA', 'PHOTO', 'START'];
function stage(state: MakingState): number {
  if (state.step === 'oops') return state.trouble === 'camera' ? 1 : 0;
  return { listen: 0, hear: 0, photo: 1, camera: 1, count: 1, ready: 2, start: 2, dive: 2 }[
    state.step as Exclude<Step, 'oops'>
  ];
}

function Plate(props: { height: number; children?: ComponentChildren }): ComponentChildren {
  return (
    <div class="menu-plate" style={{ height: props.height }}>
      {props.children}
    </div>
  );
}

export interface MakingWordsProps {
  state: MakingState;
  hasCamera: boolean;
  online: boolean;
  /** Words can be typed: this is a computer, or a Portal with its touch
   * keyboard. */
  keyboard: boolean;
  /** There are WiFi settings to go to. */
  wifi: boolean;
  /** What it will cost, and whether another game is being made. */
  estimate: { label: string; busy: boolean } | null;
  onTyping: () => void;
  onTyped: (words: string) => void;
  onNotTyped: () => void;
  onRow: (row: number) => void;
}

export function MakingWords(props: MakingWordsProps): ComponentChildren {
  const { state } = props;
  if (state.step === 'dive') return null;
  const now = stage(state);
  return (
    <div class={`menu-words step-${state.step}`}>
      {state.step === 'start' ? null : (
        <div class="menu-stages" aria-label={`Step ${now + 1} of 3`}>
          {STAGES.map((name, i) => (
            <span key={name} class={i === now ? 'now' : i < now ? 'done' : ''}>
              {name}
            </span>
          ))}
        </div>
      )}
      <StepWords {...props} />
    </div>
  );
}

function StepWords(props: MakingWordsProps): ComponentChildren {
  const { state, keyboard } = props;
  const name = state.field === 'name';
  switch (state.step) {
    case 'listen':
      return (
        <>
          <h1>{name ? 'NAME YOUR HERO' : 'TELL ME YOUR IDEA'}</h1>
          <Plate height={keyboard ? 196 : 146}>
            {name ? (
              <p>SAY JUST THE NAME.</p>
            ) : (
              <>
                <p>SAY ANYTHING. A PLACE, A HERO, A JOKE. WE FILL IN THE REST.</p>
                {state.draft.idea ? <Now words={state.draft.idea} /> : <Like />}
              </>
            )}
            {keyboard ? <TypeIt key={state.field} {...props} /> : null}
          </Plate>
          {state.typing ? (
            <TypingPrompt />
          ) : state.openAt === null ? null : (
            <Prompt late other={without(state)}>
              WHEN YOU'RE DONE
            </Prompt>
          )}
          <Foot />
        </>
      );
    case 'hear':
      return (
        <>
          <h1>{state.shown ? "HERE'S WHAT I HEARD" : 'LET ME THINK...'}</h1>
          <Plate height={190}>
            {state.shown ? (
              // Drawn over this, a letter at a time (scene.ts).
              <p class="menu-unseen" role="status">
                {state.heard}
              </p>
            ) : null}
          </Plate>
          <div class="menu-prompt">
            <Key k="X">SAY IT AGAIN</Key>
          </div>
        </>
      );
    case 'photo':
      return (
        <>
          <h1>WANT TO BE IN IT?</h1>
          <Plate height={190}>
            <p class="strong">YOUR FACE BECOMES THE HERO.</p>
            <p class="dim">THE PHOTO IS DELETED AFTER YOUR GAME PUBLISHES.</p>
          </Plate>
          <Prompt other={noPhoto(state)}>
            {state.draft.photo ? 'FOR A NEW PHOTO' : 'FOR THE CAMERA'}
          </Prompt>
          <Foot />
        </>
      );
    case 'camera':
    case 'count':
      return (
        <>
          <h1>{state.step === 'count' ? 'HOLD STILL...' : 'STRIKE A POSE'}</h1>
          <Plate height={190}>
            <p class="strong">LINE YOUR FACE UP WITH THE OVAL.</p>
          </Plate>
          {state.step === 'camera' ? (
            <>
              {state.openAt === null ? null : (
                <Prompt other={noPhoto(state)}>FOR 3, 2, 1...</Prompt>
              )}
              <Foot />
            </>
          ) : null}
        </>
      );
    case 'oops': {
      const { head, say, a, x } = sorry(state);
      return (
        <>
          <h1>{head}</h1>
          <Plate height={190}>
            <p class="strong" role="alert">
              {say}
            </p>
            {keyboard && state.trouble !== 'camera' ? <TypeIt {...props} /> : null}
          </Plate>
          {state.typing ? <TypingPrompt /> : <Prompt other={x}>{a}</Prompt>}
          <Foot />
        </>
      );
    }
    case 'ready':
      return <Ready {...props} />;
    case 'start':
      return (
        <>
          <h1>HERE WE GO!</h1>
          <Ticket draft={state.draft} row={-1} posted />
        </>
      );
    default:
      return null;
  }
}

/** The server counts in tenths of a cent. */
const inCents = (label: string): string =>
  label.replace(/\$\d+\.\d{3,}/g, (sum) => `$${Number(sum.slice(1)).toFixed(2)}`);

function Ready(props: MakingWordsProps): ComponentChildren {
  const { state, online, wifi, estimate, hasCamera } = props;
  const { draft, row } = state;
  const what = ROWS[row]!;
  const start = what === 'start';
  return (
    <>
      <h1>{state.error ? "THAT DIDN'T WORK" : start ? 'READY WHEN YOU ARE' : 'CHANGE ANYTHING'}</h1>
      <Ticket draft={draft} row={row} onRow={props.onRow} />
      {what === 'start' ? (
        online ? (
          <Prompt>
            {state.error ? 'TO TRY AGAIN' : 'TO START IT'}
            <small>▲ CHANGE SOMETHING</small>
          </Prompt>
        ) : wifi ? (
          <Prompt k="X">TO SET UP WIFI</Prompt>
        ) : (
          <Prompt press="OFFLINE" k="">
            YOUR IDEA IS SAFE
          </Prompt>
        )
      ) : what === 'type' ? (
        <Prompt press="◄ ►" k="" other={draft.type ? 'SURPRISE ME' : ''}>
          TO CHOOSE A TYPE
        </Prompt>
      ) : what === 'name' ? (
        <Prompt other={draft.heroName ? 'NO NAME' : ''}>TO SAY A NAME</Prompt>
      ) : what === 'idea' ? (
        <Prompt other={draft.idea ? 'SURPRISE ME' : ''}>
          {draft.idea ? 'TO SAY IT AGAIN' : 'TO SAY AN IDEA'}
        </Prompt>
      ) : hasCamera ? (
        <Prompt other={draft.photo ? 'NO PHOTO' : ''}>FOR A NEW PHOTO</Prompt>
      ) : (
        <Prompt press="NO CAMERA" k="" other={draft.photo ? 'NO PHOTO' : ''}>
          WE'LL DRAW YOUR HERO
        </Prompt>
      )}
      {state.error ? (
        <p class="menu-error" role="alert">
          {state.error}
        </p>
      ) : null}
      <Foot>
        {!online
          ? 'NO INTERNET. NOTHING IS LOST.'
          : estimate?.busy
            ? 'ONE IS BEING MADE. YOURS IS NEXT.'
            : estimate && inCents(estimate.label)}
      </Foot>
    </>
  );
}

/** Everything the machine knows. All of it can be changed, none of it has to
 * be there. */
function Ticket(props: {
  draft: Draft;
  row: number;
  posted?: boolean;
  onRow?: (row: number) => void;
}): ComponentChildren {
  const { draft } = props;
  const values: [string, string, unknown][] = [
    ['HERO', draft.heroName || "WE'LL NAME THEM", draft.heroName],
    ['TYPE', draft.type ? kindOf(draft.type).sign : 'SURPRISE ME', draft.type],
    [
      'IDEA',
      draft.idea ? wrapWords(quoted(draft.idea), 25, 4).join('\n') : "WE'LL DREAM IT UP",
      draft.idea,
    ],
    ['PHOTO', draft.photo ? "THAT'S YOU" : 'NONE', draft.photo],
  ];
  return (
    <div class={`menu-plate menu-ticket ${props.posted ? 'posted' : ''}`}>
      {values.map(([label, value, own], i) => (
        <div
          key={label}
          class={`menu-line ${label.toLowerCase()} ${props.row === i ? 'focused' : ''} ${
            own ? 'own' : ''
          }`}
          onPointerUp={() => props.onRow?.(i)}
        >
          <b>{label}</b>
          <span>{value}</span>
          {label === 'TYPE' ? <i>◄ ►</i> : null}
        </div>
      ))}
    </div>
  );
}

export const isStartRow = (row: number): boolean => row === START_ROW;

function Foot(props: { children?: ComponentChildren }): ComponentChildren {
  return (
    <div class="menu-foot">
      <Key k="B">BACK</Key>
      <span>{props.children}</span>
    </div>
  );
}

const TypingPrompt = (): ComponentChildren => (
  <Prompt press="HIT ENTER" k="">
    WHEN YOU'RE DONE
  </Prompt>
);

function TypeIt(props: MakingWordsProps): ComponentChildren {
  const [words, setWords] = useState('');
  const name = props.state.field === 'name';
  return (
    <input
      class="menu-type-it"
      type="text"
      aria-label={name ? 'Hero name' : 'Game idea'}
      placeholder="OR TYPE IT HERE"
      autocomplete="off"
      maxLength={name ? 48 : 1200}
      value={words}
      onFocus={props.onTyping}
      onBlur={(event) => {
        const typed = event.currentTarget.value;
        if (typed.trim()) props.onTyped(typed);
        else props.onNotTyped();
      }}
      onInput={(event) => setWords(event.currentTarget.value)}
      onKeyDown={(event) => {
        // These are for the field, not for the cabinet's buttons.
        event.stopPropagation();
        if (event.key === 'Enter') {
          event.preventDefault();
          props.onTyped(words);
        } else if (event.key === 'Escape') {
          event.currentTarget.value = '';
          setWords('');
          event.currentTarget.blur();
        }
      }}
    />
  );
}
