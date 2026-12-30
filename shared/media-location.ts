export interface MediaLocation {
  kind: 'folder' | 'file' | 'external';
  directory: string;
  path: string | null;
  exists: boolean;
  /** Native reveal is available only on the computer hosting the editor. */
  canReveal: boolean;
}
