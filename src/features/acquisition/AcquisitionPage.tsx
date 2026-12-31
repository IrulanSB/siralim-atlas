/**
 * Build-scoped Acquisition page (top workspace rail: /build/:id/acquisition).
 * Hosts the existing interactive checklist outside the Sheet categories.
 */
import { useCallback } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ListChecks } from 'lucide-react';
import type { AppData, Build, DataIndexes } from '../../lib/types';
import { useAppData } from '../../lib/data';
import { useBuild, useBuildActions } from '../../lib/store';
import { EmptyState } from '../../components/ui';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';
import { AcquisitionPanel } from './AcquisitionButton';
import './acquisition.css';

export interface AcquisitionWorkspaceProps {
  build: Build;
  data: AppData;
  index: DataIndexes;
  /** Persist ticks onto the build; optional so SSR/tests can render read-only. */
  onUpdate?: (updater: (build: Build) => Build) => void;
}

export function AcquisitionWorkspace({ build, data, index, onUpdate }: AcquisitionWorkspaceProps) {
  return (
    <div className="acq-page">
      <BuildWorkspaceNav build={build} />
      <div className="page-wrap acq-page-wrap">
        <header className="acq-page-head">
          <div className="acq-page-title-wrap">
            <span className="acq-page-icon" aria-hidden="true"><ListChecks size={16} /></span>
            <div>
              <h1 className="acq-page-title">Acquisition</h1>
              <p className="acq-page-sub">
                {build.name || 'Untitled build'} · one unified checklist for everything this build needs
              </p>
            </div>
          </div>
        </header>
        <AcquisitionPanel build={build} data={data} index={index} onUpdate={onUpdate} />
      </div>
    </div>
  );
}

export function AcquisitionPage() {
  const { id } = useParams<{ id: string }>();
  const { data, index } = useAppData();
  const build = useBuild(id);
  const { updateBuild } = useBuildActions();
  const buildId = build?.id ?? '';
  const updateAcquisition = useCallback((updater: (b: Build) => Build) => {
    if (buildId) updateBuild(buildId, updater, { coalesceKey: 'acquisitionDone' });
  }, [buildId, updateBuild]);
  if (!build) {
    return (
      <div className="acq-page">
        <div className="page-wrap acq-page-missing">
          <EmptyState
            icon={<ListChecks size={20} aria-hidden="true" />}
            title="Build not found"
            action={(
              <Link to="/builds" className="btn btn-primary">
                <ArrowLeft size={15} aria-hidden="true" /> Back to builds
              </Link>
            )}
          >
            This build isn’t in Saved builds. It may have been removed, or saved on another device.
          </EmptyState>
        </div>
      </div>
    );
  }
  return <AcquisitionWorkspace key={build.id} build={build} data={data} index={index} onUpdate={updateAcquisition} />;
}
