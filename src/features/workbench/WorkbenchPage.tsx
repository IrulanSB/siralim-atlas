import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, ArrowRight, BookOpen, CheckCircle2, FileQuestion, Layers, ListChecks, Pencil, ScrollText, ShieldCheck, XCircle,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuild, useBuilds } from '../../lib/store';
import { propSlotsForTier, summarizeIssues, syncGemSlots, validateBuild } from '../../lib/build';
import { formatNumber } from '../../lib/format';
import type { AppData, Build, DataIndexes, PartySlot, PickerItem } from '../../lib/types';
import { Picker } from '../../components/Picker';
import { EmptyState } from '../../components/ui';
import { TeamPanel } from '../team/TeamPanel';
import { usePickerItemSets } from './pickerItems';
import type { PickerItemSets } from './pickerItems';
import { PartyNav } from './PartyNav';
import { SlotEditor } from './SlotEditor';
import { SourcesAside } from './SourcesAside';
import type { ActiveSlot, AsideTab, PickerRequest, SourceFocus } from './types';
import './workbench.css';

const NO_ITEMS: PickerItem[] = [];

function isNarrowLayout(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(max-width: 1150px)').matches;
}

function scrollToEl(el: HTMLElement | null): void {
  el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

interface PickerView {
  title: string;
  subtitle: string;
  placeholder: string;
  items: PickerItem[];
  selectedId: string | null;
}

/** Maps the open picker request to the shared Picker's props for the current slot state. */
function describePicker(req: PickerRequest, build: Build, data: AppData, index: DataIndexes, sets: PickerItemSets): PickerView | null {
  const slot = build.party[req.slotIndex];
  if (!slot) return null;
  const at = `Slot ${String(req.slotIndex + 1).padStart(2, '0')}`;

  switch (req.kind) {
    case 'creature':
      return {
        title: 'Choose a creature',
        subtitle: `${at} · the primary creature for this slot — ${formatNumber(data.creatures.length)} creatures in this snapshot`,
        placeholder: 'Search by name, class, family, trait, material or source…',
        items: sets.creatures,
        selectedId: slot.creatureId,
      };
    case 'fusion':
      return {
        title: 'Choose a fusion partner',
        subtitle: `${at} · its innate trait becomes this creature’s Fused trait`,
        placeholder: 'Search by name, class, family, trait, material or source…',
        items: sets.creatures,
        selectedId: slot.fusionId,
      };
    case 'artifactTrait': {
      const artType = slot.artifact.typeId ? index.artifactTypeById.get(slot.artifact.typeId) : null;
      return {
        title: 'Artifact Trait Slot — choose a trait',
        subtitle: `${at} · ${artType ? `${artType.name} · ` : ''}tier ${slot.artifact.tier} — unlocks at Artifact tier 15`,
        placeholder: 'Search traits by name, class, creature, material or source…',
        items: sets.traits,
        selectedId: slot.artifactTraitId,
      };
    }
    case 'stat': {
      const rule = data.rules.artifactSlots.filter((r) => r.type === 'stat')[req.index];
      return {
        title: `${rule?.label ?? `Stat Slot ${req.index + 1}`} — choose a stat material`,
        subtitle: `${at} · unlocks at Artifact tier ${rule?.tier ?? 3}`,
        placeholder: 'Search stat materials by name, stat or source…',
        items: sets.statMods,
        selectedId: slot.artifact.statSlots[req.index] ?? null,
      };
    }
    case 'trick': {
      const rule = data.rules.artifactSlots.filter((r) => r.type === 'trick')[req.index];
      return {
        title: `${rule?.label ?? `Trick Slot ${req.index + 1}`} — choose a trick material`,
        subtitle: `${at} · unlocks at Artifact tier ${rule?.tier ?? 5}`,
        placeholder: 'Search trick materials by effect, material or source…',
        items: sets.trickMods,
        selectedId: slot.artifact.trickSlots[req.index] ?? null,
      };
    }
    case 'artifactSpell':
      return {
        title: 'Spell Slot — choose a spell',
        subtitle: `${at} · auto-casts on the Artifact’s trigger; gem tier and properties are ignored here`,
        placeholder: 'Search spells by name, class, effect or source…',
        items: sets.spells,
        selectedId: slot.artifact.spellSlotId,
      };
    case 'gemSpell': {
      const gem = slot.gems[req.gemIndex];
      if (!gem) return null;
      return {
        title: `Gem ${req.gemIndex + 1} — choose a spell`,
        subtitle: `${at} · off-class spells and duplicates are allowed; Checks flags them`,
        placeholder: 'Search spells by name, class, effect or source…',
        items: sets.spells,
        selectedId: gem.spellId,
      };
    }
    case 'gemProp': {
      const gem = slot.gems[req.gemIndex];
      if (!gem) return null;
      const tier = gem.tier;
      return {
        title: `Gem ${req.gemIndex + 1} · Property ${req.propIndex + 1}`,
        subtitle: `${at} · ${propSlotsForTier(tier)} of 3 property slots open at gem tier ${tier}`,
        placeholder: 'Search properties by name, material, god or source…',
        items: sets.gemProps,
        selectedId: gem.propertyIds[req.propIndex] ?? null,
      };
    }
    case 'netherTrait':
      return {
        title: `Nether Stone · Trait ${req.index + 1} (random roll)`,
        subtitle: `${at} · records a target for a random Nether Stone roll — not a guaranteed pick`,
        placeholder: 'Search traits by name, class, creature, material or source…',
        items: sets.traits,
        selectedId: slot.nether.traitIds[req.index] ?? null,
      };
    case 'netherSpell':
      return {
        title: `Nether Stone · Spell ${req.index + 1} (random trigger)`,
        subtitle: `${at} · the trigger is rolled randomly; the bearer is treated as the caster`,
        placeholder: 'Search spells by name, class, effect or source…',
        items: sets.spells,
        selectedId: slot.nether.spellIds[req.index] ?? null,
      };
    default:
      return null;
  }
}

export function WorkbenchPage() {
  const { id } = useParams<{ id: string }>();
  const { data, index } = useAppData();
  const { updateBuild, patchBuild } = useBuilds();
  const build = useBuild(id);

  const [activeSlot, setActiveSlot] = useState<ActiveSlot>(0);
  const [asideTab, setAsideTab] = useState<AsideTab>('sources');
  const [sourceFocus, setSourceFocus] = useState<SourceFocus | null>(null);
  const [picker, setPicker] = useState<PickerRequest | null>(null);

  const lastSlotRef = useRef(0);
  /** True while the Checks tab was chosen automatically because Team & rules was opened. */
  const autoTeamTabRef = useRef(false);
  const prevTabRef = useRef<AsideTab>('sources');

  const rootRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const asideRef = useRef<HTMLElement>(null);

  const buildId = build?.id;
  const pickerSets = usePickerItemSets(data, index);

  const issues = useMemo(() => (build ? validateBuild(build, data, index) : []), [build, data, index]);
  const sum = useMemo(() => summarizeIssues(issues), [issues]);

  // Keep the sticky rail/aside offset in sync with the real header height.
  useEffect(() => {
    const head = headRef.current;
    const root = rootRef.current;
    if (!head || !root) return;
    const apply = () => {
      const h = Math.round(head.getBoundingClientRect().height);
      if (h > 0) root.style.setProperty('--wb-head', `${h}px`);
    };
    apply();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(apply);
      ro.observe(head);
    }
    window.addEventListener('resize', apply);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', apply);
    };
  }, [buildId]);

  // Opening a different build starts fresh at slot 01 with the Sources tab.
  useEffect(() => {
    lastSlotRef.current = 0;
    autoTeamTabRef.current = false;
    setActiveSlot(0);
    setAsideTab('sources');
    setSourceFocus(null);
    setPicker(null);
  }, [id]);

  const selectSlot = useCallback((slotIndex: number) => {
    lastSlotRef.current = slotIndex;
    setActiveSlot(slotIndex);
    setSourceFocus(null);
    setPicker(null);
    if (autoTeamTabRef.current) {
      autoTeamTabRef.current = false;
      setAsideTab(prevTabRef.current);
    }
  }, []);

  const selectTeam = useCallback(() => {
    if (typeof activeSlot === 'number') lastSlotRef.current = activeSlot;
    setActiveSlot('team');
    setSourceFocus(null);
    setPicker(null);
    if (asideTab !== 'checks') {
      prevTabRef.current = asideTab;
      autoTeamTabRef.current = true;
      setAsideTab('checks');
    }
  }, [activeSlot, asideTab]);

  const handleTabChange = useCallback((next: AsideTab) => {
    autoTeamTabRef.current = false;
    setAsideTab(next);
  }, []);

  const openChecks = useCallback(() => {
    autoTeamTabRef.current = false;
    setAsideTab('checks');
    if (isNarrowLayout()) window.setTimeout(() => scrollToEl(asideRef.current), 30);
  }, []);

  const openSources = useCallback((focus: SourceFocus) => {
    autoTeamTabRef.current = false;
    setAsideTab('sources');
    setSourceFocus(focus);
    if (isNarrowLayout()) window.setTimeout(() => scrollToEl(asideRef.current), 40);
  }, []);

  const clearFocus = useCallback(() => setSourceFocus(null), []);

  const goToSlot = useCallback((slotIndex: number) => {
    selectSlot(slotIndex);
    if (isNarrowLayout()) window.setTimeout(() => scrollToEl(workspaceRef.current), 30);
  }, [selectSlot]);

  const goToTeam = useCallback(() => {
    selectTeam();
    if (isNarrowLayout()) window.setTimeout(() => scrollToEl(workspaceRef.current), 30);
  }, [selectTeam]);

  const handleOpenPicker = useCallback((req: PickerRequest) => setPicker(req), []);

  const patchSlot = useCallback((slotIndex: number, updater: (slot: PartySlot) => PartySlot) => {
    if (!buildId) return;
    updateBuild(buildId, (b) => ({
      ...b,
      // preserveOverflow: never silently discard planned gems when a slot bonus is lowered; Checks flags the overflow.
      party: b.party.map((s, i) => (i === slotIndex ? syncGemSlots(updater(s), data, index, true) : s)),
    }));
  }, [buildId, updateBuild, data, index]);

  const applyPickerValue = (req: PickerRequest, value: string | null) => {
    patchSlot(req.slotIndex, (slot) => {
      switch (req.kind) {
        case 'creature':
          return { ...slot, creatureId: value };
        case 'fusion':
          return { ...slot, fusionId: value };
        case 'artifactTrait':
          return { ...slot, artifactTraitId: value };
        case 'stat': {
          const i = req.index;
          return { ...slot, artifact: { ...slot.artifact, statSlots: slot.artifact.statSlots.map((v, k) => (k === i ? value : v)) } };
        }
        case 'trick': {
          const i = req.index;
          return { ...slot, artifact: { ...slot.artifact, trickSlots: slot.artifact.trickSlots.map((v, k) => (k === i ? value : v)) } };
        }
        case 'artifactSpell':
          return { ...slot, artifact: { ...slot.artifact, spellSlotId: value } };
        case 'gemSpell': {
          const g = req.gemIndex;
          return { ...slot, gems: slot.gems.map((gem, k) => (k === g ? { ...gem, spellId: value } : gem)) };
        }
        case 'gemProp': {
          const g = req.gemIndex;
          const p = req.propIndex;
          return {
            ...slot,
            gems: slot.gems.map((gem, k) => (k === g
              ? { ...gem, propertyIds: [0, 1, 2].map((pi) => (pi === p ? value : (gem.propertyIds[pi] ?? null))) }
              : gem)),
          };
        }
        case 'netherTrait': {
          const i = req.index;
          return { ...slot, nether: { ...slot.nether, traitIds: slot.nether.traitIds.map((v, k) => (k === i ? value : v)) } };
        }
        case 'netherSpell': {
          const i = req.index;
          return { ...slot, nether: { ...slot.nether, spellIds: slot.nether.spellIds.map((v, k) => (k === i ? value : v)) } };
        }
        default:
          return slot;
      }
    });
  };

  const handlePickerSelect = (value: string) => {
    const req = picker;
    if (!req) return;
    setPicker(null);
    setSourceFocus(null);
    applyPickerValue(req, value);
  };

  const handlePickerClear = () => {
    const req = picker;
    if (!req) return;
    setPicker(null);
    setSourceFocus(null);
    applyPickerValue(req, null);
  };

  const closePicker = useCallback(() => setPicker(null), []);

  // --- Mobile action bar (refs + scrollIntoView) ---
  const barSlots = () => {
    if (activeSlot === 'team') selectSlot(lastSlotRef.current);
    window.setTimeout(() => scrollToEl(workspaceRef.current), 30);
  };
  const barTeam = () => {
    selectTeam();
    window.setTimeout(() => scrollToEl(workspaceRef.current), 30);
  };
  const barSources = () => {
    autoTeamTabRef.current = false;
    setAsideTab('sources');
    window.setTimeout(() => scrollToEl(asideRef.current), 30);
  };
  const barChecks = () => {
    autoTeamTabRef.current = false;
    setAsideTab('checks');
    window.setTimeout(() => scrollToEl(asideRef.current), 30);
  };

  // --- Not found ---
  if (!build) {
    return (
      <div className="wb wb-missing">
        <div className="wb-missing-panel">
          <EmptyState
            icon={<FileQuestion size={20} />}
            title="Build not found"
            action={(
              <Link to="/" className="btn btn-primary">
                <ArrowLeft size={15} aria-hidden="true" /> Back to builds
              </Link>
            )}
          >
            This build isn’t in this browser’s library. It may have been deleted, or the link was opened on another
            device — builds are saved locally and never synced.
          </EmptyState>
        </div>
      </div>
    );
  }

  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  const activeIsTeam = activeSlot === 'team';
  const safeSlotIndex = typeof activeSlot === 'number'
    ? Math.max(0, Math.min(Math.max(0, build.party.length - 1), activeSlot))
    : null;
  const activeSlotData = safeSlotIndex != null ? build.party[safeSlotIndex] ?? null : null;
  const slotIssues = safeSlotIndex != null
    ? issues.filter((i) => i.scope === 'slot' && i.slotIndex === safeSlotIndex)
    : [];
  const showTeam = activeIsTeam || !activeSlotData;
  const pickerView = picker ? describePicker(picker, build, data, index, pickerSets) : null;
  const barBadgeClass = sum.error > 0 ? '' : sum.warning > 0 ? ' is-warn' : ' is-ok';

  return (
    <div className="wb" ref={rootRef}>
      <h1 className="sr-only">{build.name} — build workbench</h1>
      <header className="wb-head" ref={headRef}>
        <div className="wb-head-inner">
          <Link to="/" className="wb-back" title="Back to all builds">
            <ArrowLeft size={15} aria-hidden="true" /><span>Builds</span>
          </Link>

          <div className="wb-name-field">
            <input
              className="wb-name-input"
              type="text"
              value={build.name}
              onChange={(e) => patchBuild(build.id, { name: e.target.value })}
              onBlur={(e) => { if (!e.currentTarget.value.trim()) patchBuild(build.id, { name: 'Untitled build' }); }}
              placeholder="Untitled build"
              maxLength={80}
              aria-label="Build name"
              spellCheck={false}
            />
            <Pencil size={13} className="wb-name-icon" aria-hidden="true" />
          </div>

          {/* Forces the spec / saved / checks group onto a second line on phones. */}
          <span className="wb-head-break" aria-hidden="true" />

          <button
            type="button"
            className={`wb-spec-chip${spec ? '' : ' is-empty'}${spec?.isChallenge ? ' is-challenge' : ''}`}
            onClick={goToTeam}
            title={spec ? `${spec.name} — edit Team & rules` : 'No specialization yet — choose one in Team & rules'}
          >
            <ScrollText size={13} aria-hidden="true" />
            <span>{spec ? spec.name : 'No specialization yet'}</span>
          </button>

          <span className="wb-saved" title="Every change saves to this browser automatically.">
            <CheckCircle2 size={13} aria-hidden="true" /><span className="wb-saved-text">Saved locally</span>
          </span>

          <div className="wb-head-checks" role="group" aria-label="Legality check summary">
            <button
              type="button"
              className={`wb-count${sum.error > 0 ? ' is-error' : ' is-ok'}`}
              onClick={openChecks}
              aria-label={`${sum.error} error${sum.error === 1 ? '' : 's'} — open Checks`}
              title={`${sum.error} error${sum.error === 1 ? '' : 's'} — open Checks`}
            >
              {sum.error > 0 ? <XCircle size={14} aria-hidden="true" /> : <CheckCircle2 size={14} aria-hidden="true" />}
              <span>
                <strong>{sum.error}</strong>{' '}
                <span className="wb-count-word">error{sum.error === 1 ? '' : 's'}</span>
              </span>
            </button>
            <button
              type="button"
              className={`wb-count${sum.warning > 0 ? ' is-warn' : ' is-muted'}`}
              onClick={openChecks}
              aria-label={`${sum.warning} warning${sum.warning === 1 ? '' : 's'} — open Checks`}
              title={`${sum.warning} warning${sum.warning === 1 ? '' : 's'} — open Checks`}
            >
              <AlertTriangle size={14} aria-hidden="true" />
              <span>
                <strong>{sum.warning}</strong>{' '}
                <span className="wb-count-word">warning{sum.warning === 1 ? '' : 's'}</span>
              </span>
            </button>
          </div>

          <div className="wb-head-actions">
            <Link to={`/build/${build.id}/plan`} className="btn wb-plan-btn" title="Printable plan sheet: full loadout, sources, share and export">
              Plan sheet <ArrowRight size={14} aria-hidden="true" />
            </Link>
            <Link to={`/build/${build.id}/guide`} className="btn btn-gold wb-plan-btn" title="Acquisition guide: what to get, where, what it costs and in what order">
              <ListChecks size={15} aria-hidden="true" /> Acquisition guide
            </Link>
          </div>
        </div>
      </header>

      <div className="wb-main">
        <div className="wb-workspace wb-scroll-anchor" ref={workspaceRef}>
          <PartyNav
            variant="strip"
            build={build}
            activeSlot={activeSlot}
            issues={issues}
            data={data}
            index={index}
            onSelectSlot={selectSlot}
            onSelectTeam={goToTeam}
          />

          <div className="wb-grid">
            <div className="wb-rail-wrap">
              <PartyNav
                variant="rail"
                build={build}
                activeSlot={activeSlot}
                issues={issues}
                data={data}
                index={index}
                onSelectSlot={selectSlot}
                onSelectTeam={goToTeam}
              />
            </div>

            <div className="wb-editor">
              {showTeam ? (
                <TeamPanel build={build} />
              ) : activeSlotData && safeSlotIndex != null ? (
                <SlotEditor
                  key={activeSlotData.id}
                  slot={activeSlotData}
                  slotIndex={safeSlotIndex}
                  data={data}
                  index={index}
                  issues={slotIssues}
                  patchSlot={patchSlot}
                  openPicker={handleOpenPicker}
                  openSources={openSources}
                  onOpenChecks={openChecks}
                  onClearFocus={clearFocus}
                />
              ) : null}
            </div>

            <SourcesAside
              asideRef={asideRef}
              build={build}
              data={data}
              index={index}
              activeSlot={activeSlot}
              tab={asideTab}
              onTabChange={handleTabChange}
              sourceFocus={sourceFocus}
              onClearFocus={clearFocus}
              issues={issues}
              onGoToSlot={goToSlot}
              onGoToTeam={goToTeam}
            />
          </div>
        </div>
      </div>

      {/* Mobile action bar (shown at <= 800px) */}
      <nav className="wb-mobilebar" aria-label="Workbench quick actions">
        <button type="button" className={`wb-mobilebar-btn${!activeIsTeam ? ' is-active' : ''}`} onClick={barSlots}>
          <Layers size={19} aria-hidden="true" /><span>Slots</span>
        </button>
        <button type="button" className={`wb-mobilebar-btn${activeIsTeam ? ' is-active' : ''}`} onClick={barTeam}>
          <ScrollText size={19} aria-hidden="true" /><span>Team</span>
        </button>
        <button type="button" className={`wb-mobilebar-btn${asideTab === 'sources' ? ' is-active' : ''}`} onClick={barSources}>
          <BookOpen size={19} aria-hidden="true" /><span>Sources</span>
        </button>
        <button type="button" className={`wb-mobilebar-btn${asideTab === 'checks' ? ' is-active' : ''}`} onClick={barChecks}>
          <ShieldCheck size={19} aria-hidden="true" /><span>Checks</span>
          <span className={`wb-mobilebar-badge${barBadgeClass}`}>{issues.length}</span>
        </button>
      </nav>

      {/* One shared Picker modal for every field on the page */}
      <Picker
        open={!!picker && !!pickerView}
        onClose={closePicker}
        title={pickerView?.title ?? ''}
        subtitle={pickerView?.subtitle}
        items={pickerView?.items ?? NO_ITEMS}
        onSelect={handlePickerSelect}
        selectedId={pickerView?.selectedId ?? null}
        allowClear={!!pickerView?.selectedId}
        onClear={handlePickerClear}
        placeholder={pickerView?.placeholder}
        groupFilterLabel="All"
      />
    </div>
  );
}
