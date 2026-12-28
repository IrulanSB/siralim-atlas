import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, CheckCircle2, FileUp, Upload } from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuilds } from '../../lib/store';
import {
  appendMacrosToBuild, parseMacroImport, previewMacrosWithNames,
} from '../../lib/macroImport';
import { MacroImportPanel } from './MacroImportBits';
import './macroBuilder.css';
import './macroImport.css';

function safeDecode(value: string | undefined): string {
  const raw = value ?? '';
  if (!raw.includes('%')) return raw;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * Standalone `#/macro/import/SAM1…` route (also `/build/:id/macro/import/SAM1…` or
 * `?build=<id>`). Decodes the share code, previews the macros and adds them to a chosen
 * local build with one Undo step. Invalid codes report the decoder error honestly.
 */
export function MacroImportPage() {
  const { data, index } = useAppData();
  const { builds, updateBuild } = useBuilds();
  const params = useParams<{ code?: string; id?: string }>();
  const [searchParams] = useSearchParams();
  const source = safeDecode(params.code);
  const routeBuildId = safeDecode(params.id) || (searchParams.get('build') ?? '');

  const ctx = useMemo(() => ({ data, index }), [data, index]);
  const preview = useMemo(() => parseMacroImport(source, ctx), [source, ctx]);
  const [nameOverrides, setNameOverrides] = useState<Record<number, string>>({});
  const [targetId, setTargetId] = useState(routeBuildId);
  const [status, setStatus] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);
  const [addedBuildId, setAddedBuildId] = useState<string | null>(null);

  useEffect(() => {
    setNameOverrides({});
    setStatus(null);
    setAddedBuildId(null);
  }, [source]);

  useEffect(() => {
    setTargetId((current) => {
      if (current && builds.some((build) => build.id === current)) return current;
      if (routeBuildId && builds.some((build) => build.id === routeBuildId)) return routeBuildId;
      return builds[0]?.id ?? '';
    });
  }, [builds, routeBuildId]);

  const macros = useMemo(() => previewMacrosWithNames(preview, nameOverrides), [preview, nameOverrides]);
  const targetBuild = builds.find((build) => build.id === targetId) ?? null;
  const backHref = routeBuildId ? `/build/${encodeURIComponent(routeBuildId)}` : '/';

  const handleAdd = () => {
    if (!targetBuild || macros.length === 0) return;
    const result = appendMacrosToBuild(targetBuild, macros);
    if (result.added.length === 0) {
      setStatus({ tone: 'warn', text: result.error ?? 'No macros could be added.' });
      return;
    }
    updateBuild(targetBuild.id, () => result.build);
    setAddedBuildId(targetBuild.id);
    const skipped = result.skipped > 0 ? ` ${result.skipped} skipped (macro cap).` : '';
    setStatus({
      tone: result.skipped > 0 ? 'warn' : 'ok',
      text: `Added ${result.added.length} macro${result.added.length === 1 ? '' : 's'} to “${targetBuild.name}”.${skipped} Use Undo in the Workbench to revert.`,
    });
  };

  const addedBuild = addedBuildId ? builds.find((build) => build.id === addedBuildId) ?? null : null;

  return (
    <main className="macro-import-page page-wrap" data-macro-import-page>
      <div className="macro-import-head">
        <Link to={backHref} className="btn btn-ghost btn-sm macro-import-back">
          <ArrowLeft size={13} aria-hidden="true" /> Back
        </Link>
        <div className="macro-import-title-wrap">
          <span className="obs-kicker">Macro import</span>
          <h1 className="macro-import-title">Import a shared macro</h1>
          <p className="macro-import-sub">
            Preview the decoded macro before adding it to a local build. Planning reference only — Atlas does not run macros.
          </p>
        </div>
      </div>

      <section className="macro-import-panel" aria-label="Shared macro preview">
        <MacroImportPanel
          preview={preview}
          nameOverrides={nameOverrides}
          onNameChange={(blockIndex, name) => {
            setNameOverrides((prev) => ({ ...prev, [blockIndex]: name }));
            setStatus(null);
          }}
        />

        {preview.error ? (
          <div className="macro-import-guidance" role="note">
            <AlertTriangle size={13} aria-hidden="true" />
            <span>
              This share link could not be decoded. Ask for a fresh SAM1 code or Copy-Macro text, or paste the text in a build's Macro builder.
            </span>
          </div>
        ) : macros.length > 0 ? (
          builds.length === 0 ? (
            <div className="macro-import-guidance" role="note">
              <FileUp size={13} aria-hidden="true" />
              <span>
                No local builds yet. <Link to="/">Create or import a build</Link> first, then reopen this link or paste the code in the build's Macro builder.
              </span>
            </div>
          ) : (
            <div className="macro-import-target">
              <label className="wbm-field-label" htmlFor="macro-import-build">Add to local build</label>
              <div className="macro-import-target-row">
                <select
                  id="macro-import-build"
                  className="select"
                  value={targetId}
                  onChange={(event) => { setTargetId(event.target.value); setStatus(null); setAddedBuildId(null); }}
                  aria-label="Target build for the imported macro"
                >
                  {builds.map((build) => (
                    <option key={build.id} value={build.id}>{build.name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-primary btn-sm macro-import-add"
                  onClick={handleAdd}
                  disabled={!targetBuild || macros.length === 0}
                >
                  <Upload size={13} aria-hidden="true" /> Add {macros.length} macro{macros.length === 1 ? '' : 's'} to build
                </button>
              </div>
            </div>
          )
        ) : null}

        {status ? (
          <p className={`macro-import-status${status.tone === 'warn' ? ' is-warn' : ''}`} role="status">
            {status.tone === 'ok' ? <CheckCircle2 size={13} aria-hidden="true" /> : <AlertTriangle size={13} aria-hidden="true" />}
            <span>{status.text}</span>
          </p>
        ) : null}
        {addedBuild ? (
          <div className="macro-import-open">
            <Link to={`/build/${encodeURIComponent(addedBuild.id)}`} className="btn btn-secondary btn-sm">
              Open “{addedBuild.name}” <span aria-hidden="true">&rarr;</span>
            </Link>
          </div>
        ) : null}
      </section>
    </main>
  );
}

export default MacroImportPage;
