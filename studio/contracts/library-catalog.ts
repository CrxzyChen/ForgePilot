import type { SharedAssetSummary } from './shared-assets.ts';
export type LibraryConnection = {
  libraryId: string;
  root: string;
  name: string;
};
export type LibraryConnections = {
  version: 'shared-asset-connections/1';
  connections: LibraryConnection[];
};
export type LibraryCatalog = {
  version: 'shared-asset-catalog/1';
  libraryId: string;
  revision: number;
  previousHash: string | null;
  name: string;
  description: string;
  assets: Record<string, { name: string; tags: string[]; archived: boolean }>;
  event: {
    operation:
      | 'library.edit'
      | 'asset.edit'
      | 'asset.archive'
      | 'asset.restore';
    assetId?: string;
    at: string;
  } | null;
};
export type LibraryCatalogEdit = { expectedHash: string | null } & (
  | { operation: 'library.edit'; name: string; description: string }
  | { operation: 'asset.edit'; assetId: string; name: string; tags: string[] }
  | { operation: 'asset.archive' | 'asset.restore'; assetId: string }
);
export type LibraryStatus = {
  root: string;
  libraryId: string;
  catalog: { hash: string | null; value: LibraryCatalog };
  assets: (SharedAssetSummary & { archived: boolean; searchText?: string })[];
};
export type LibraryDeletionInventory = {
  libraryId: string;
  root: string;
  name: string;
  files: number;
  bytes: number;
  inventoryHash: string;
};
