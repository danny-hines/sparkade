// Shell state machine (no router). Global concerns live here: settings load,
// idle → attract, server version poll (hard reload after `sparkade update`),
// the 5s hold-to-remap trigger, and first-boot mapping.
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import {
  ATTRACT_IDLE_MS,
  REMAP_HOLD_MS,
  DEFAULT_KIOSK_DISPLAY_COPY,
  resolveKioskDisplayCopy,
  type PublicGameLink,
  type KioskRegistrationStatus,
} from '@sparkade/shared';
import { api, type SettingsPayload } from './api';
import { shellInput } from './shell-input';
import { releaseWaitingRooms } from './loading-room/prepare';
import { reportPortalScreen } from './portal-runtime';
import type { RoomKind } from './loading-room/feed';
import { forgetRoomStills } from './menu/art';
import { MenuScreen } from './menu/screen';
import { GenerationScreen } from './screens/generation';
import { PlayScreen } from './screens/play';
import { SettingsScreen } from './screens/settings';
import { RemapScreen } from './screens/remap';
import { AssetsGalleryScreen } from './screens/assets-gallery';
import { LikenessLabScreen } from './screens/likeness-lab';
import { SpriteEditorScreen } from './screens/sprite-editor';
import { PlaytestScreen } from './screens/playtest';
import { LoadingRoomLabScreen } from './screens/loading-room-lab';
import { RacingDevScreen } from './screens/racing-dev';
import { Racing2LabScreen } from './screens/racing2-lab';
import { PresentationLabScreen } from './screens/presentation-lab';
import { PlatformerPosesLabScreen } from './screens/platformer-poses-lab';
import { PlatformerLevelsLabScreen } from './screens/platformer-levels-lab';
import { FighterPosesLabScreen } from './screens/fighter-poses-lab';
import { ShareScreen } from './screens/share';

export type Screen =
  | { name: 'attract' }
  | { name: 'home'; id?: string }
  | { name: 'wizard' }
  | {
      name: 'generation';
      jobId: string;
      gameId: string;
      publicGame?: PublicGameLink;
      /** The player just came out of the menu's machine, into this waiting
       * room or onto the list: the machine's picture stays until it is there. */
      arrival?: RoomKind | 'list';
    }
  | { name: 'play'; id: string }
  | { name: 'share'; id: string; title: string; link: PublicGameLink }
  | { name: 'settings'; tab?: string; returnTo?: Screen }
  | { name: 'remap'; firstBoot: boolean; returnTo: Screen };

/** Shell menus that return to the attract screen when idle. */
const MENU_SCREENS = new Set(['home', 'wizard', 'settings']);
// An unmapped controller must be configurable before it can dismiss Press Start.
const REMAP_SCREENS = new Set([...MENU_SCREENS, 'attract']);

export function App(): ComponentChildren {
  // Dev-only asset gallery (http://localhost:5173/?dev=assets) — a normal
  // mouse-and-scroll page outside the kiosk state machine; the DEV gate makes
  // Vite strip it from production builds entirely.
  if (import.meta.env.DEV) {
    const dev = new URLSearchParams(location.search).get('dev');
    if (dev === 'assets') return <AssetsGalleryScreen />;
    if (dev === 'likeness') return <LikenessLabScreen />;
    if (dev === 'sprite-editor') return <SpriteEditorScreen />;
    if (dev === 'playtest') return <PlaytestScreen />;
    if (dev === 'loading-room') return <LoadingRoomLabScreen />;
    if (dev === 'racing') return <RacingDevScreen />;
    if (dev === 'racing2') return <Racing2LabScreen />;
    if (dev === 'presentation') return <PresentationLabScreen />;
    if (dev === 'platformer-poses') return <PlatformerPosesLabScreen />;
    if (dev === 'fighter-poses') return <FighterPosesLabScreen />;
    if (dev === 'platformer-levels') return <PlatformerLevelsLabScreen />;
  }
  return <KioskApp />;
}

function KioskApp(): ComponentChildren {
  const [screen, setScreenRaw] = useState<Screen>({ name: 'attract' });
  const [settings, setSettings] = useState<SettingsPayload | null>(null);
  const [displayCopy, setDisplayCopy] = useState(DEFAULT_KIOSK_DISPLAY_COPY);
  const [holdMs, setHoldMs] = useState<number | null>(null);
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const firstBootChecked = useRef(false);

  const go = useCallback((next: Screen) => {
    // The opening screen is the menu already: a button held from there on still
    // counts as held, for the controls' setup.
    if (screenRef.current.name !== 'attract' || next.name !== 'home') shellInput.swallow();
    setScreenRaw(next);
  }, []);

  // Registration (name, screen copy, revocation) is checked at boot, when a visitor
  // returns after the idle timeout, and when Settings opens. It is never polled:
  // each check wakes Sparkade's database, which would otherwise suspend overnight.
  const lastRegistrationCheck = useRef(0);
  const applyRegistration = useCallback((status: KioskRegistrationStatus) => {
    setDisplayCopy((previous) => {
      const next =
        status.state === 'registered' || status.state === 'error'
          ? resolveKioskDisplayCopy(status.displayCopy, previous)
          : DEFAULT_KIOSK_DISPLAY_COPY;
      return next.title === previous.title && next.tagline === previous.tagline ? previous : next;
    });
  }, []);
  const checkRegistration = useCallback(() => {
    lastRegistrationCheck.current = Date.now();
    void api
      .cloudRegistration()
      .then(applyRegistration)
      .catch(() => {
        // Leave the last good copy on screen if the local runtime is unavailable.
      });
  }, [applyRegistration]);

  // Read durable device copy first so an offline boot never waits for the cloud.
  useEffect(() => {
    void api
      .cloudRegistration(true)
      .then(applyRegistration)
      .catch(() => {})
      .then(() => checkRegistration());
  }, [applyRegistration, checkRegistration]);

  const previousScreen = useRef(screen.name);
  useEffect(() => {
    const previous = previousScreen.current;
    previousScreen.current = screen.name;
    if (screen.name === previous) return;
    const returningFromIdle =
      previous === 'attract' && Date.now() - lastRegistrationCheck.current >= ATTRACT_IDLE_MS;
    if (screen.name === 'settings' || returningFromIdle) checkRegistration();
  }, [screen.name, checkRegistration]);

  // Native installation is allowed only after a fresh report from an idle shell screen.
  useEffect(() => {
    reportPortalScreen(screen.name);
    const timer = setInterval(() => reportPortalScreen(screen.name), 2_000);
    return () => clearInterval(timer);
  }, [screen.name]);

  // Settings load + input maps + first-boot remap check.
  useEffect(() => {
    void api
      .settings()
      .then((s) => {
        setSettings(s);
        shellInput.setMaps(s.input.keyboard, s.input.gamepad);
        shellInput.setVolumes(s.audio);
        if (!firstBootChecked.current) {
          firstBootChecked.current = true;
          const needsMapping =
            Object.keys(s.input.gamepad).length === 0 && shellInput.broker.hasGamepad();
          if (needsMapping) {
            go({ name: 'remap', firstBoot: true, returnTo: { name: 'attract' } });
          }
        }
      })
      .catch(() => {
        /* server briefly unavailable at boot; defaults keep the shell usable */
      });
  }, [go]);

  // A gamepad plugged in later with no saved profile also triggers first-boot mapping.
  useEffect(() => {
    const onConnect = () => {
      const s = settings;
      if (
        s &&
        Object.keys(s.input.gamepad).length === 0 &&
        screenRef.current.name !== 'remap' &&
        screenRef.current.name !== 'play'
      ) {
        go({ name: 'remap', firstBoot: true, returnTo: screenRef.current });
      }
    };
    window.addEventListener('gamepadconnected', onConnect);
    window.addEventListener('sparkade:gamepadconnected', onConnect);
    return () => {
      window.removeEventListener('gamepadconnected', onConnect);
      window.removeEventListener('sparkade:gamepadconnected', onConnect);
    };
  }, [settings, go]);

  // Idle → attract (menus only; never during generation or gameplay).
  useEffect(() => {
    const t = setInterval(() => {
      if (
        Date.now() - shellInput.lastInputAt > ATTRACT_IDLE_MS &&
        MENU_SCREENS.has(screenRef.current.name)
      ) {
        setScreenRaw({ name: 'attract' });
      }
    }, 10_000);
    return () => clearInterval(t);
  }, []);

  // Instance poll: hard reload when the server restarts underneath us (e.g.
  // after `sparkade update`). Keyed on the per-boot instanceId, since the
  // version string is static across builds and never triggered a reload.
  useEffect(() => {
    let baseline: string | null = null;
    const t = setInterval(() => {
      void api
        .systemInfo()
        .then((info) => {
          if (baseline === null) baseline = info.instanceId;
          else if (info.instanceId !== baseline && screenRef.current.name !== 'play') {
            location.reload();
          }
        })
        .catch(() => {});
    }, 30_000);
    return () => clearInterval(t);
  }, []);

  // 5s single-input hold in shell menus → remap wizard.
  useEffect(() => {
    shellInput.onRemapHoldProgress = (ms) => {
      setHoldMs(ms !== null && REMAP_SCREENS.has(screenRef.current.name) ? ms : null);
    };
    shellInput.onRemapHoldFire = () => {
      if (REMAP_SCREENS.has(screenRef.current.name)) {
        setHoldMs(null);
        go({ name: 'remap', firstBoot: false, returnTo: screenRef.current });
      }
    };
  }, [go]);

  // The wizard readies the loading room for the building screen; no other
  // screen needs its art.
  useEffect(() => {
    if (screen.name === 'wizard' || screen.name === 'generation') return;
    releaseWaitingRooms();
    forgetRoomStills();
  }, [screen.name]);

  // Gameplay + the wizard own raw input; suspend the hold trigger there.
  useEffect(() => {
    shellInput.setRemapHoldEnabled(REMAP_SCREENS.has(screen.name));
  }, [screen.name]);

  const reloadSettings = useCallback(() => {
    void api.settings().then((s) => {
      setSettings(s);
      shellInput.setMaps(s.input.keyboard, s.input.gamepad);
      shellInput.setVolumes(s.audio);
    });
  }, []);

  let body: ComponentChildren;
  switch (screen.name) {
    case 'attract':
    case 'home':
    case 'wizard':
      body = (
        <MenuScreen
          key="menu"
          go={go}
          screen={screen.name}
          gameId={screen.name === 'home' ? screen.id : undefined}
          displayCopy={displayCopy}
          settings={settings}
        />
      );
      break;
    case 'generation':
      body = (
        <GenerationScreen
          go={go}
          jobId={screen.jobId}
          gameId={screen.gameId}
          publicGame={screen.publicGame}
          arrival={screen.arrival}
          settings={settings}
          onSettingsChanged={reloadSettings}
        />
      );
      break;
    case 'play':
      body = (
        <PlayScreen go={go} id={screen.id} settings={settings} onSettingsChanged={reloadSettings} />
      );
      break;
    case 'share':
      body = <ShareScreen go={go} gameId={screen.id} title={screen.title} link={screen.link} />;
      break;
    case 'settings':
      body = (
        <SettingsScreen
          go={go}
          tab={screen.tab}
          returnTo={screen.returnTo}
          settings={settings}
          onSettingsChanged={reloadSettings}
        />
      );
      break;
    case 'remap':
      body = (
        <RemapScreen
          go={go}
          firstBoot={screen.firstBoot}
          returnTo={screen.returnTo}
          onSaved={reloadSettings}
        />
      );
      break;
  }

  return (
    <>
      {body}
      {holdMs !== null && (
        <div class="hold-hint">
          <div>Keep holding to remap controls</div>
          <div class="bar">
            <div
              style={{
                width: `${Math.min(100, ((holdMs - 2000) / (REMAP_HOLD_MS - 2000)) * 100)}%`,
              }}
            />
          </div>
        </div>
      )}
    </>
  );
}
