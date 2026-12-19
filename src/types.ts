export interface ReleaseAsset {
  name: string;
  browser_download_url?: string;
  url?: string;
  size?: number;
}

export interface Release {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  assets: ReleaseAsset[];
}

export interface ReleaseClient {
  listReleases(owner: string, repo: string): Promise<Release[]>;
  downloadAsset(asset: ReleaseAsset): Promise<Buffer>;
}
