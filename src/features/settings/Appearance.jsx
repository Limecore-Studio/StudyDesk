// Appearance — the two axes, in one section, in the order they matter.
//
//   LIGHTING (free, v1.13):  Light · Dark · Black
//   CHARACTER (free, v2):    Studio · Stacks · Slate
//
// Why lighting comes first: it is the choice every user has and the one they
// came here for. Since v2 (StudyDesk#418) every theme is free for everyone, so
// nothing here is locked and nothing reads an entitlement.
// `appearance.characterNote` says what a character theme does to lighting.
//
// Selecting a character theme deliberately does NOT clear the mode preference —
// see activeMode() in lib/theme.js. Turning the theme back off restores the
// dark mode the user was in, rather than dropping them onto a cream page.

import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Capacitor } from '@capacitor/core';
import {
  MODES,
  THEMES,
  WIDGET_PALETTES,
  WIDGET_PALETTE_AUTO,
  activeTheme,
  isCharacterTheme,
  preferredMode,
  preferredWidgetPalette,
  setPreferredMode,
  setPreferredTheme,
  setPreferredWidgetPalette,
} from '../../lib/theme.js';
import { UI_SCALES, preferredUiScale, setUiScale } from '../../lib/uiPrefs.js';

// v1.20 (StudyDesk#159) — size and font. Same option tiles as the rows above,
// with an "Aa" in place of the colour swatch: drawn at each size, or in each
// font, so the choice is made by looking, as it is for the themes.
const SCALE_LABEL = { 0.9: 'smaller', 1: 'default', 1.1: 'larger', 1.25: 'largest' };

function TextOption({ id, label, active, onSelect, sampleStyle }) {
  return (
    <button type="button" className={`theme-option${active ? ' active' : ''}`} onClick={() => onSelect(id)} aria-pressed={active}>
      {/* i18n-ok: a type specimen, the same glyphs in every language */}
      <span className="theme-swatch theme-sample" aria-hidden="true"><span style={sampleStyle}>Aa</span></span>
      <span className="theme-option-name">{label}</span>
    </button>
  );
}

// Swatch class per option. Kept as a lookup rather than a template string so
// a typo is a missing swatch at build time rather than a silently unstyled
// block at runtime.
const SWATCH = {
  light: 'is-free',
  dark: 'is-dark',
  black: 'is-black',
  free: 'is-free',
  stacks: 'is-stacks',
  slate: 'is-slate',
  auto: 'is-auto',
};

// v1.15 — the home-screen widgets exist only on Android, so the row that
// colours them is not offered anywhere they cannot be placed.
const HAS_WIDGETS = Capacitor.getPlatform() === 'android';

// v1.15 (Item 14) — swatch and name only. Every option used to carry its own
// descriptive line as well, up to ten of them stacked on one screen; the
// swatch already says what "Dark" or "Black" looks like. What still needs
// words is said once, under its group (the character note).
function Option({ id, label, active, onSelect }) {
  return (
    <button
      type="button"
      className={`theme-option${active ? ' active' : ''}`}
      onClick={() => onSelect(id)}
      aria-pressed={active}
    >
      <span className={`theme-swatch ${SWATCH[id]}`} aria-hidden="true">
        <span /><span /><span /><span />
      </span>
      <span className="theme-option-name">{label}</span>
    </button>
  );
}

export default function Appearance() {
  const { t } = useTranslation();

  //   `mode`  — what the user PREFERS (survives a character theme being on)
  //   `theme` — what is actually RESOLVED
  const [mode, setMode] = useState(() => preferredMode());
  const [theme, setTheme] = useState(() => activeTheme());

  const chooseMode = useCallback((next) => {
    setPreferredMode(next);
    setMode(next);
  }, []);

  const chooseTheme = useCallback((next) => {
    setPreferredTheme(next);
    setTheme(activeTheme());
    // The mode preference is untouched by the write above, but the RESOLVED
    // mode changes when a character theme goes on or off, so re-read it for the
    // active-state highlight in the lighting row.
    setMode(preferredMode());
  }, []);

  // v1.15 — home-screen widget palette. "Match app" is the default and
  // follows whatever is chosen above; the other three pin the widgets.
  const [widgetPalette, setWidgetPalette] = useState(() => preferredWidgetPalette());
  const chooseWidgetPalette = useCallback((next) => {
    setWidgetPalette(setPreferredWidgetPalette(next));
  }, []);

  const characterActive = isCharacterTheme(theme);

  const [uiScale, setUiScaleState] = useState(() => preferredUiScale());
  const chooseScale = useCallback((next) => { setUiScale(next); setUiScaleState(next); }, []);

  return (
    <div className="sv2-section">
      <div className="sv2-section-title">{t('appearance.title')}</div>

      {/* ── Lighting ── */}
      <div className="theme-group">
        <div className="theme-group-label">{t('appearance.lighting')}</div>
        <div className="theme-options">
          {MODES.map((id) => (
            <Option
              key={id}
              id={id}
              label={t(`appearance.mode.${id}`)}
              // Highlight the PREFERENCE, not the resolved value. While Slate
              // is on, the resolved mode is 'light' for everything, and
              // showing Light as selected would misreport what turning Slate
              // off is about to give back.
              active={mode === id}
              onSelect={chooseMode}
            />
          ))}
        </div>
        {characterActive && (
          <div className="theme-locked-note">{t('appearance.lightingInThemeNote')}</div>
        )}
      </div>

      {/* ── Character ── */}
      <div className="theme-group">
        <div className="theme-group-label">{t('appearance.character')}</div>
        <div className="theme-options">
          {THEMES.map((id) => (
            <Option
              key={id}
              id={id}
              label={t(`appearance.theme.${id}`)}
              active={theme === id}
              onSelect={chooseTheme}
            />
          ))}
        </div>
        <div className="theme-character-note">{t('appearance.characterNote')}</div>
      </div>

      {/* ── Size (v1.20, #159) ── */}
      <div className="theme-group">
        <div className="theme-group-label">{t('appearance.size')}</div>
        <div className="theme-options">
          {UI_SCALES.map((s) => (
            <TextOption key={s} id={s} label={t(`appearance.size_${SCALE_LABEL[s]}`)} active={uiScale === s}
              onSelect={chooseScale} sampleStyle={{ fontSize: `${Math.round(15 * s)}px` }} />
          ))}
        </div>
        <div className="theme-character-note">{t('appearance.sizeNote')}</div>
      </div>

      {/* ── Home-screen widgets (v1.15) ── */}
      {HAS_WIDGETS && (
        <div className="theme-group">
          <div className="theme-group-label">{t('appearance.widget')}</div>
          <div className="theme-options">
            {WIDGET_PALETTES.map((id) => (
              <Option
                key={id}
                id={id}
                label={t(id === WIDGET_PALETTE_AUTO ? 'appearance.widgetMatch' : `appearance.mode.${id}`)}
                active={widgetPalette === id}
                onSelect={chooseWidgetPalette}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
