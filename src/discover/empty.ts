export interface EmptyView { platform: string; scope: string; pk: boolean }

export interface EmptyMessage { text: string; command?: string }

/** What to show (and what to run) when the feed has nothing for the current switches. */
export function emptyMessage({ platform, scope, pk }: EmptyView): EmptyMessage {
  if (platform === "tiktok") {
    return { text: "No TikTok videos yet. Get a list of what is viral in Pakistan with one Apify run (needs your Apify token, added in Settings), or paste a TikTok link in My Studio.", command: "npm run tiktok:viral" };
  }
  if (platform === "instagram") {
    return { text: "No Instagram reels yet. Get a list of what is viral in Pakistan with one Apify run (needs your Apify token, added in Settings), or paste a reel link in My Studio.", command: "npm run ig:viral" };
  }
  if (scope === "trending") {
    return { text: "Nothing in country trending yet. Follow trending in \"Channels you follow\" below, then press Sync (or run the command)." , command: "npm run sync:source -- trending:PK" };
  }
  if (pk) return { text: "Nothing Pakistani in this view. Switch to \"Any content\", or sync more sources." };
  return { text: "Nothing here yet. Follow a channel and sync it, or paste a video link in My Studio." };
}
