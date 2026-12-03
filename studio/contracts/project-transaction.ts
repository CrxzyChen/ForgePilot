/** File snapshot carried by a reviewed authoring transaction. */
export type FileState = {
  path: string;
  content: string | null;
  encoding?: 'utf8' | 'base64';
};
