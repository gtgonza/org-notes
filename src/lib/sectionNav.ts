import type { AppSettings, Note } from '../types';
import { normalizeFolder } from './paths';
import { expandFolderPath } from './sidebarPrefs';

export interface BreadcrumbSectionBrowse {
  note: Note;
  selectedFolder: string;
  collapsedFolders: string[];
  sidebarCollapsed: boolean;
  revealSidebar: boolean;
}

/**
 * Breadcrumb picks browse a section in the sidebar. The open note stays put:
 * its folder is never rewritten here. Moving a note remains a separate action.
 */
export function browseSectionFromBreadcrumb(
  note: Note,
  targetFolder: string,
  settings: Pick<AppSettings, 'collapsedFolders' | 'sidebarCollapsed'>,
): BreadcrumbSectionBrowse {
  return {
    note,
    selectedFolder: normalizeFolder(targetFolder),
    collapsedFolders: expandFolderPath(settings.collapsedFolders, targetFolder),
    sidebarCollapsed: false,
    revealSidebar: true,
  };
}
