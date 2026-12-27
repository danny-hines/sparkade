// Shared shell components: footer legend, hold-to-confirm ring, modal frame,
// on-screen keyboard.
import { useEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { LogicalButton } from '@sparkade/shared';
import { shellInput } from './shell-input';
import { Icon } from './icons';

export function FooterLegend(props: {
  items: [string, string][];
  chips?: ComponentChildren;
}): ComponentChildren {
  return (
    <div class="footer-legend">
      {props.items.map(([btn, label]) => {
        const buttons = btn.split('/');
        return (
          <span key={btn + label}>
            <span class="footer-button-group">
              {buttons.map((button, index) => (
                <span class="footer-button-part" key={`${button}-${index}`}>
                  {index > 0 ? <span class="footer-button-separator">/</span> : null}
                  <b>{button}</b>
                </span>
              ))}
            </span>
            {label}
          </span>
        );
      })}
      {props.chips ? <span class="status-chips">{props.chips}</span> : null}
    </div>
  );
}

export function Modal(props: { children: ComponentChildren }): ComponentChildren {
  return (
    <div class="modal-backdrop">
      <div class="modal">{props.children}</div>
    </div>
  );
}

/** Progress ring for hold-to-confirm (0..1). */
export function HoldRing(props: { t: number }): ComponentChildren {
  const r = 24;
  const c = 2 * Math.PI * r;
  return (
    <div class="hold-ring">
      <svg width="58" height="58">
        <circle class="track" cx="29" cy="29" r={r} />
        <circle
          class="fill"
          cx="29"
          cy="29"
          r={r}
          stroke-dasharray={`${c}`}
          stroke-dashoffset={`${c * (1 - Math.max(0, Math.min(1, props.t)))}`}
        />
      </svg>
    </div>
  );
}

// ---------------------------------------------------------------------------
// On-screen keyboard (d-pad navigable) — used for WiFi passwords.
// ---------------------------------------------------------------------------

const OSK_ROWS_LOWER = ['1234567890', 'qwertyuiop', 'asdfghjkl-', 'zxcvbnm_.@'];
const OSK_ROWS_UPPER = ['!"#$%&\'()*', 'QWERTYUIOP', 'ASDFGHJKL+', 'ZXCVBNM,:;'];

export interface OskState {
  value: string;
  row: number;
  col: number;
  shift: boolean;
  masked: boolean;
}

export function newOskState(options: { value?: string; masked?: boolean } = {}): OskState {
  return {
    value: options.value ?? '',
    row: 1,
    col: 0,
    shift: false,
    masked: options.masked ?? true,
  };
}

/** Bottom action row: every modal action is reachable with only d-pad + A. */
const ACTION_ROW = ['SHIFT', 'SPACE', 'SHOW', 'CANCEL', 'DONE'] as const;

export function oskHandle(
  state: OskState,
  btn: LogicalButton,
  onDone: (value: string) => void,
  onCancel: () => void,
): OskState {
  const rows = state.shift ? OSK_ROWS_UPPER : OSK_ROWS_LOWER;
  const rowLen = (r: number) => (r === 4 ? ACTION_ROW.length : rows[r]!.length);
  const s = { ...state };
  switch (btn) {
    case 'UP':
      s.row = (s.row + 4) % 5;
      s.col = Math.min(s.col, rowLen(s.row) - 1);
      shellInput.blip('move');
      break;
    case 'DOWN':
      s.row = (s.row + 1) % 5;
      s.col = Math.min(s.col, rowLen(s.row) - 1);
      shellInput.blip('move');
      break;
    case 'LEFT':
      s.col = (s.col + rowLen(s.row) - 1) % rowLen(s.row);
      shellInput.blip('move');
      break;
    case 'RIGHT':
      s.col = (s.col + 1) % rowLen(s.row);
      shellInput.blip('move');
      break;
    case 'A': {
      shellInput.blip('select');
      if (s.row === 4) {
        const action = ACTION_ROW[s.col]!;
        if (action === 'SHIFT') s.shift = !s.shift;
        else if (action === 'SPACE' && s.value.length < 64) s.value += ' ';
        else if (action === 'SHOW') s.masked = !s.masked;
        else if (action === 'CANCEL') onCancel();
        else if (action === 'DONE') onDone(s.value);
      } else if (s.value.length < 64) {
        s.value += rows[s.row]![s.col]!;
      }
      break;
    }
    case 'B':
      if (s.value.length > 0) {
        s.value = s.value.slice(0, -1);
        shellInput.blip('back');
      } else {
        shellInput.blip('back');
        onCancel();
      }
      break;
    case 'START':
      onDone(s.value);
      break;
    case 'X':
      shellInput.blip('back');
      onCancel();
      break;
    case 'Y':
      s.shift = !s.shift;
      shellInput.blip('move');
      break;
    default:
      break;
  }
  return s;
}

export function OnScreenKeyboard(props: { state: OskState; label: string }): ComponentChildren {
  const rows = props.state.shift ? OSK_ROWS_UPPER : OSK_ROWS_LOWER;
  const display = props.state.masked ? '•'.repeat(props.state.value.length) : props.state.value;
  return (
    <div class="osk">
      <div class="osk-display">
        {display || <span style="color:var(--text-dim)">{props.label}</span>}
      </div>
      {rows.map((row, r) => (
        <div class="osk-row" key={r}>
          {[...row].map((ch, c) => (
            <div
              key={c}
              class={`osk-key focusable ${props.state.row === r && props.state.col === c ? 'focused' : ''}`}
            >
              {ch}
            </div>
          ))}
        </div>
      ))}
      <div class="osk-row">
        {ACTION_ROW.map((label, c) => (
          <div
            key={label}
            class={`osk-key wide focusable ${props.state.row === 4 && props.state.col === c ? 'focused' : ''}`}
          >
            {label === 'SHOW' ? (props.state.masked ? 'SHOW' : 'HIDE') : label}
            {label === 'SHIFT' && props.state.shift ? <Icon name="dot" /> : null}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Format a nullable USD amount (null = unknown, never $0.00). */
export function usd(v: number | null | undefined): string {
  if (v === null || v === undefined) return 'cost unavailable';
  return `$${v.toFixed(3)}`;
}

export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export function fmtElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
