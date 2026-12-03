/** Authoritative fixed-update selection. Unlisted systems and all events stay global. */
export type NativeActivitySource = ({
  version: 'native-activity/1' | 'native-activity/2';
} | {
  version: 'native-activity/3';
  /** Stable prefab instance ID to its home cell. Unlisted actors remain global. */
  residents: Record<string, string>;
}) & {
  focus: string;
  cells: Array<{
    id: string;
    min: [number, number, number];
    max: [number, number, number];
  }>;
  systems: Record<string, string[]>;
};
